package auth

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

const (
	maxJWKSBytes    = 64 << 10
	keyLifetime     = 5 * time.Minute
	refreshCooldown = 5 * time.Second
)

var errInvalid = errors.New("invalid authentication credentials")

type Verifier struct {
	endpoint string
	client   *http.Client
	parser   *jwt.Parser

	mu          sync.Mutex
	keys        map[string]crypto.PublicKey
	expires     time.Time
	nextRefresh time.Time
	refreshing  chan struct{}
}

func NewVerifier(jwksURL, issuer, audience string) (*Verifier, error) {
	u, err := url.Parse(jwksURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || u.Fragment != "" ||
		strings.TrimSpace(issuer) == "" || strings.TrimSpace(audience) == "" {
		return nil, errors.New("invalid GoTrue verifier configuration")
	}
	return &Verifier{
		endpoint: jwksURL,
		client: &http.Client{
			Timeout:       5 * time.Second,
			Transport:     &http.Transport{MaxResponseHeaderBytes: 32 << 10, IdleConnTimeout: 90 * time.Second},
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		parser: jwt.NewParser(
			jwt.WithValidMethods([]string{"ES256", "RS256"}), jwt.WithStrictDecoding(),
			jwt.WithIssuer(issuer), jwt.WithAudience(audience), jwt.WithExpirationRequired(), jwt.WithIssuedAt(),
		),
	}, nil
}

func (v *Verifier) Verify(ctx context.Context, token string) (uuid.UUID, error) {
	if ctx.Err() != nil || len(token) > 16<<10 || strings.ContainsAny(token, "\r\n") {
		return uuid.Nil, errInvalid
	}
	parsed, err := v.parser.Parse(token, func(t *jwt.Token) (any, error) {
		kid, ok := t.Header["kid"].(string)
		if !ok || strings.TrimSpace(kid) == "" {
			return nil, errInvalid
		}
		// Only the configured endpoint can supply keys. No JOSE extensions are supported.
		for _, header := range []string{"crit", "jku", "jwk", "x5u"} {
			if _, present := t.Header[header]; present {
				return nil, errInvalid
			}
		}
		return v.signingKey(ctx, kid)
	})
	if err != nil || !parsed.Valid {
		return uuid.Nil, errInvalid
	}
	subject, err := parsed.Claims.GetSubject()
	if err != nil || len(subject) != 36 {
		return uuid.Nil, errInvalid
	}
	owner, err := uuid.Parse(subject)
	if err != nil || owner == uuid.Nil {
		return uuid.Nil, errInvalid
	}
	return owner, nil
}

// Coalesce concurrent misses without blocking valid cached keys on network I/O.
func (v *Verifier) signingKey(ctx context.Context, kid string) (crypto.PublicKey, error) {
	for {
		v.mu.Lock()
		now := time.Now()
		if key := v.keys[kid]; key != nil && now.Before(v.expires) {
			v.mu.Unlock()
			return key, nil
		}
		if done := v.refreshing; done != nil {
			v.mu.Unlock()
			select {
			case <-ctx.Done():
				return nil, errInvalid
			case <-done:
				continue
			}
		}
		if now.Before(v.nextRefresh) {
			v.mu.Unlock()
			return nil, errInvalid
		}
		v.refreshing = make(chan struct{})
		v.mu.Unlock()

		keys, err := v.fetch(ctx)
		v.mu.Lock()
		now = time.Now()
		// Permit one immediate rotation after a successful cold load. Even a
		// failed refresh or unknown kid consumes the shared cooldown.
		if v.keys != nil || err != nil || keys[kid] == nil {
			v.nextRefresh = now.Add(refreshCooldown)
		}
		if err == nil {
			v.keys, v.expires = keys, now.Add(keyLifetime)
		}
		close(v.refreshing)
		v.refreshing = nil
		v.mu.Unlock()
		if err != nil || keys[kid] == nil {
			return nil, errInvalid
		}
		return keys[kid], nil
	}
}

func (v *Verifier) fetch(ctx context.Context) (map[string]crypto.PublicKey, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, v.endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := v.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.ContentLength > maxJWKSBytes {
		return nil, errInvalid
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxJWKSBytes+1))
	if err != nil || len(body) > maxJWKSBytes {
		return nil, errInvalid
	}
	var set struct {
		Keys []jwk `json:"keys"`
	}
	if err := json.Unmarshal(body, &set); err != nil || len(set.Keys) == 0 {
		return nil, errInvalid
	}
	keys := make(map[string]crypto.PublicKey, len(set.Keys))
	for _, record := range set.Keys {
		if strings.TrimSpace(record.Kid) == "" || keys[record.Kid] != nil {
			return nil, errInvalid
		}
		key, err := record.publicKey()
		if err != nil {
			return nil, errInvalid
		}
		keys[record.Kid] = key
	}
	return keys, nil
}

type jwk struct {
	Kid   string          `json:"kid"`
	Kty   string          `json:"kty"`
	Alg   json.RawMessage `json:"alg"`
	Use   json.RawMessage `json:"use"`
	Ops   json.RawMessage `json:"key_ops"`
	D     json.RawMessage `json:"d"`
	Curve string          `json:"crv"`
	X     string          `json:"x"`
	Y     string          `json:"y"`
	N     string          `json:"n"`
	E     string          `json:"e"`
}

// Optional JWK metadata may be absent, but never null, empty, or contradictory.
func matches(raw json.RawMessage, want string) bool {
	var value string
	return raw == nil || (json.Unmarshal(raw, &value) == nil && value == want)
}

func (k jwk) publicKey() (crypto.PublicKey, error) {
	if k.D != nil || !matches(k.Use, "sig") {
		return nil, errInvalid
	}
	if k.Ops != nil {
		var ops []string
		if json.Unmarshal(k.Ops, &ops) != nil || len(ops) != 1 || ops[0] != "verify" {
			return nil, errInvalid
		}
	}
	switch k.Kty {
	case "EC":
		if !matches(k.Alg, "ES256") || k.Curve != "P-256" {
			return nil, errInvalid
		}
		x, y := decodeKeyPart(k.X), decodeKeyPart(k.Y)
		if len(x) != 32 || len(y) != 32 {
			return nil, errInvalid
		}
		var point [65]byte
		point[0] = 4 // SEC 1 uncompressed form
		copy(point[1:33], x)
		copy(point[33:], y)
		return ecdsa.ParseUncompressedPublicKey(elliptic.P256(), point[:])
	case "RSA":
		if !matches(k.Alg, "RS256") {
			return nil, errInvalid
		}
		n, e := decodeKeyPart(k.N), decodeKeyPart(k.E)
		if len(n) < 256 || len(n) > 1024 || n[0] == 0 || len(e) == 0 || len(e) > 4 || e[0] == 0 {
			return nil, errInvalid
		}
		modulus := new(big.Int).SetBytes(n)
		exponent := new(big.Int).SetBytes(e).Int64()
		if modulus.BitLen() < 2048 || modulus.Bit(0) == 0 || exponent < 3 || exponent > 1<<31-1 || exponent%2 == 0 {
			return nil, errInvalid
		}
		return &rsa.PublicKey{N: modulus, E: int(exponent)}, nil
	default:
		return nil, errInvalid
	}
}

func decodeKeyPart(encoded string) []byte {
	if strings.ContainsAny(encoded, "\r\n") {
		return nil
	}
	data, err := base64.RawURLEncoding.Strict().DecodeString(encoded)
	if err != nil {
		return nil
	}
	return data
}
