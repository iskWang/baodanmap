package auth

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"maps"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

const (
	testIssuer   = "http://localhost:9999"
	testAudience = "authenticated"
)

func testVerifier(t *testing.T, handler http.HandlerFunc) *Verifier {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	v, err := NewVerifier(server.URL+"/.well-known/jwks.json", testIssuer, testAudience)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func ecKey(t *testing.T, kid string) (*ecdsa.PrivateKey, map[string]any) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	point, err := key.PublicKey.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	return key, map[string]any{
		"kid": kid, "kty": "EC", "crv": "P-256", "alg": "ES256", "use": "sig", "key_ops": []string{"verify"},
		"x": base64.RawURLEncoding.EncodeToString(point[1:33]), "y": base64.RawURLEncoding.EncodeToString(point[33:]),
	}
}

func keySet(t *testing.T, keys ...map[string]any) string {
	t.Helper()
	body, err := json.Marshal(map[string]any{"keys": keys})
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

func validClaims(owner uuid.UUID) jwt.MapClaims {
	return jwt.MapClaims{"sub": owner.String(), "iss": testIssuer, "aud": testAudience, "exp": time.Now().Add(time.Hour).Unix()}
}

func sign(t *testing.T, method jwt.SigningMethod, key any, kid any, claims jwt.MapClaims) string {
	t.Helper()
	token := jwt.NewWithClaims(method, claims)
	if kid != nil {
		token.Header["kid"] = kid
	}
	signed, err := token.SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	return signed
}

func reject(t *testing.T, v *Verifier, token string) {
	t.Helper()
	owner, err := v.Verify(t.Context(), token)
	if err == nil || owner != uuid.Nil || strings.Contains(err.Error(), token) {
		t.Fatal("invalid token must return no owner and a sanitized error")
	}
}

func TestVerifierGoTrue(t *testing.T) {
	owner := uuid.New()
	ec, ecJWK := ecKey(t, "ec")
	rsaKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	rsaJWK := map[string]any{
		"kid": "rsa", "kty": "RSA", "alg": "RS256", "use": "sig",
		"n": base64.RawURLEncoding.EncodeToString(rsaKey.N.Bytes()),
		"e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(rsaKey.E)).Bytes()),
	}
	body := keySet(t, ecJWK, rsaJWK)
	var requests atomic.Int32
	v := testVerifier(t, func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if r.Method != http.MethodGet || r.URL.RequestURI() != "/.well-known/jwks.json" || r.Header.Get("Authorization") != "" {
			t.Error("unexpected JWKS request")
		}
		fmt.Fprint(w, body)
	})
	claims := validClaims(owner)
	reject(t, v, "malformed")
	reject(t, v, sign(t, jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, "ec", claims))
	reject(t, v, sign(t, jwt.SigningMethodHS256, []byte("not-an-asymmetric-key"), "ec", claims))
	for _, kid := range []any{nil, "", " ", 123} {
		reject(t, v, sign(t, jwt.SigningMethodES256, ec, kid, claims))
	}
	injected := jwt.NewWithClaims(jwt.SigningMethodES256, claims)
	injected.Header["kid"] = "ec"
	injected.Header["jku"] = v.endpoint + "/untrusted"
	withURL, err := injected.SignedString(ec)
	if err != nil {
		t.Fatal(err)
	}
	reject(t, v, withURL)
	if requests.Load() != 0 {
		t.Fatal("invalid header triggered a key lookup")
	}
	for _, aud := range []any{testAudience, []string{"other", testAudience}} {
		claims["aud"] = aud
		for _, token := range []string{sign(t, jwt.SigningMethodES256, ec, "ec", claims), sign(t, jwt.SigningMethodRS256, rsaKey, "rsa", claims)} {
			if got, err := v.Verify(t.Context(), token); err != nil || got != owner {
				t.Fatalf("verified owner mismatch: %v", err)
			}
		}
	}
	other, _ := ecKey(t, "ec")
	reject(t, v, sign(t, jwt.SigningMethodES256, other, "ec", claims))
	reject(t, v, sign(t, jwt.SigningMethodES256, ec, "rsa", claims))
	for _, tc := range []struct {
		field string
		value any
	}{
		{"exp", nil}, {"iss", nil}, {"aud", nil}, {"sub", nil},
		{"exp", time.Now().Add(-time.Minute).Unix()}, {"exp", "tomorrow"}, {"nbf", time.Now().Add(time.Hour).Unix()},
		{"iss", testIssuer + "/other"}, {"aud", "anon"}, {"aud", []string{"guest", "anon"}}, {"aud", []any{testAudience, 123}},
		{"sub", "not-a-uuid"}, {"sub", uuid.Nil.String()}, {"sub", 123},
	} {
		t.Run(tc.field, func(t *testing.T) {
			bad := validClaims(owner)
			if tc.value == nil {
				delete(bad, tc.field)
			} else {
				bad[tc.field] = tc.value
			}
			reject(t, v, sign(t, jwt.SigningMethodES256, ec, "ec", bad))
		})
	}
	if n := requests.Load(); n != 1 {
		t.Fatalf("expected one fetch for known kids, got %d", n)
	}
}

func TestVerifierRejectsMalformedJWKS(t *testing.T) {
	key, record := ecKey(t, "trusted")
	token := sign(t, jwt.SigningMethodES256, key, "trusted", validClaims(uuid.New()))
	valid := keySet(t, record)
	cases := map[string]string{
		"duplicate kid": keySet(t, record, record), "invalid JSON": valid + "null", "empty": `{"keys":[]}`,
		"oversize":          valid + strings.Repeat(" ", maxJWKSBytes),
		"malformed sibling": keySet(t, record, map[string]any{"kid": "other", "kty": "RSA", "e": "AQAB", "n": "AA"}),
	}
	for field, value := range map[string]any{
		"alg": "RS256", "use": "enc", "key_ops": []string{"sign"}, "crv": "P-384", "d": "invalid", "kty": "oct",
		"x": record["x"].(string) + "!", "y": base64.RawURLEncoding.EncodeToString(make([]byte, 32)),
	} {
		bad := maps.Clone(record)
		bad[field] = value
		cases[field] = keySet(t, bad)
	}
	for name, body := range cases {
		t.Run(name, func(t *testing.T) {
			v := testVerifier(t, func(w http.ResponseWriter, r *http.Request) {
				w.(http.Flusher).Flush() // exercise the cap without a Content-Length
				fmt.Fprint(w, body)
			})
			reject(t, v, token)
		})
	}
	var followed atomic.Bool
	v := testVerifier(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/redirect" {
			followed.Store(true)
			fmt.Fprint(w, valid)
			return
		}
		http.Redirect(w, r, "/redirect", http.StatusFound)
	})
	reject(t, v, token)
	if followed.Load() {
		t.Fatal("followed a redirect from the configured endpoint")
	}
}

func TestVerifierExpiredCacheFailsClosed(t *testing.T) {
	key, record := ecKey(t, "trusted")
	body := keySet(t, record)
	var requests atomic.Int32
	v := testVerifier(t, func(w http.ResponseWriter, _ *http.Request) {
		if requests.Add(1) == 1 {
			fmt.Fprint(w, body)
			return
		}
		w.WriteHeader(http.StatusServiceUnavailable)
	})
	owner := uuid.New()
	token := sign(t, jwt.SigningMethodES256, key, "trusted", validClaims(owner))
	if got, err := v.Verify(t.Context(), token); err != nil || got != owner {
		t.Fatalf("initial verification failed: %v", err)
	}
	v.expires = time.Time{} // Advance past this cache entry without a real-time sleep.
	reject(t, v, token)
	reject(t, v, token)
	if n := requests.Load(); n != 2 {
		t.Fatalf("expected one refresh despite outage, got %d total requests", n)
	}
}

func TestVerifierRotation(t *testing.T) {
	owner := uuid.New()
	claims := validClaims(owner)
	old, first := ecKey(t, "first")
	next, second := ecKey(t, "second")
	var requests atomic.Int32
	var current atomic.Value
	current.Store(keySet(t, first))
	v := testVerifier(t, func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		fmt.Fprint(w, current.Load())
	})
	checkConcurrent := func(token string) {
		var group sync.WaitGroup
		for range 16 {
			group.Go(func() {
				if got, err := v.Verify(t.Context(), token); err != nil || got != owner {
					t.Errorf("concurrent verification failed: %v", err)
				}
			})
		}
		group.Wait()
	}
	original := sign(t, jwt.SigningMethodES256, old, "first", claims)
	checkConcurrent(original)
	current.Store(keySet(t, second))
	checkConcurrent(sign(t, jwt.SigningMethodES256, next, "second", claims))
	reject(t, v, original)
	for i := range 8 {
		reject(t, v, sign(t, jwt.SigningMethodES256, next, fmt.Sprint(i), claims))
	}
	if n := requests.Load(); n != 2 {
		t.Fatalf("expected only cold load and rotation, got %d fetches", n)
	}
}
