// Command genenv generates a local .env file with random secrets and an ES256 JWK for GoTrue.
package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
)

type es256JWK struct {
	Kty    string   `json:"kty"`
	Crv    string   `json:"crv"`
	Alg    string   `json:"alg"`
	Use    string   `json:"use"`
	KeyOps []string `json:"key_ops"`
	Ext    bool     `json:"ext"`
	Kid    string   `json:"kid"`
	X      string   `json:"x"`
	Y      string   `json:"y"`
	D      string   `json:"d"`
}

func b64url(b []byte) string {
	return base64.RawURLEncoding.EncodeToString(b)
}

func tokenURLSafe(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return b64url(b), nil
}

func generateES256JWK() (es256JWK, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return es256JWK{}, err
	}
	x := make([]byte, 32)
	y := make([]byte, 32)
	d := make([]byte, 32)
	key.PublicKey.X.FillBytes(x)
	key.PublicKey.Y.FillBytes(y)
	key.D.FillBytes(d)
	return es256JWK{
		Kty:    "EC",
		Crv:    "P-256",
		Alg:    "ES256",
		Use:    "sig",
		KeyOps: []string{"sign", "verify"},
		Ext:    true,
		Kid:    uuid.NewString(),
		X:      b64url(x),
		Y:      b64url(y),
		D:      b64url(d),
	}, nil
}

func findRepoRoot(start string) (string, error) {
	dir, err := filepath.Abs(start)
	if err != nil {
		return "", err
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "docker-compose.yml")); err == nil {
			return dir, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", errors.New("could not locate repository root (docker-compose.yml not found)")
		}
		dir = parent
	}
}

func writeEnvFile(envPath string) (string, error) {
	jwk, err := generateES256JWK()
	if err != nil {
		return "", err
	}
	jwksJSON, err := json.Marshal([]es256JWK{jwk})
	if err != nil {
		return "", err
	}
	secrets := make([]string, 7)
	sizes := []int{24, 24, 24, 24, 24, 32, 24}
	for i, n := range sizes {
		secrets[i], err = tokenURLSafe(n)
		if err != nil {
			return "", err
		}
	}
	lines := []string{
		"POSTGRES_DB=baodanmap",
		"POSTGRES_USER=postgres",
		"POSTGRES_PASSWORD=" + secrets[0],
		"POSTGRES_PORT=5432",
		"GOTRUE_DB_PASSWORD=" + secrets[1],
		"MIGRATOR_DB_PASSWORD=" + secrets[2],
		"API_DB_PASSWORD=" + secrets[3],
		"WORKER_DB_PASSWORD=" + secrets[4],
		"GOTRUE_PORT=9999",
		"GOTRUE_EXTERNAL_URL=http://localhost:9999",
		"GOTRUE_JWT_AUD=authenticated",
		"GOTRUE_LEGACY_JWT_SECRET=" + secrets[5],
		"GOTRUE_JWT_KEYS=" + string(jwksJSON),
		"MINIO_ROOT_USER=baodanmap_minio",
		"MINIO_ROOT_PASSWORD=" + secrets[6],
		"MINIO_PORT=9000",
		"MINIO_CONSOLE_PORT=9001",
		"API_PORT=8000",
		"FRONTEND_URL=http://localhost:5173",
		"VITE_API_BASE_URL=http://localhost:8000",
	}
	content := strings.Join(lines, "\n") + "\n"
	tmp, err := os.CreateTemp(filepath.Dir(envPath), ".env.tmp-*")
	if err != nil {
		return "", err
	}
	tmpPath := tmp.Name()
	defer func() {
		_ = os.Remove(tmpPath)
	}()
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return "", err
	}
	if _, err := tmp.WriteString(content); err != nil {
		_ = tmp.Close()
		return "", err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return "", err
	}
	if err := tmp.Close(); err != nil {
		return "", err
	}
	if err := os.Link(tmpPath, envPath); err != nil {
		if errors.Is(err, os.ErrExist) {
			return "", fmt.Errorf("%s already exists; move it aside before regenerating", envPath)
		}
		return "", err
	}
	return jwk.Kid, nil
}

func main() {
	cwd, err := os.Getwd()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	root, err := findRepoRoot(cwd)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	envPath := filepath.Join(root, ".env")
	kid, err := writeEnvFile(envPath)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("Generated %s with fresh ES256 JWK (kid=%s).\n", envPath, kid)
}
