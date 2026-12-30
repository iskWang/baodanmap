package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestGenerateES256JWK(t *testing.T) {
	jwk, err := generateES256JWK()
	if err != nil {
		t.Fatalf("generateES256JWK: %v", err)
	}
	if jwk.Kty != "EC" || jwk.Crv != "P-256" || jwk.Alg != "ES256" || jwk.Use != "sig" || !jwk.Ext {
		t.Fatalf("unexpected JWK metadata: %+v", jwk)
	}
	if _, err := uuid.Parse(jwk.Kid); err != nil {
		t.Fatalf("invalid kid UUID %q: %v", jwk.Kid, err)
	}
	xBytes, err := base64.RawURLEncoding.DecodeString(jwk.X)
	if err != nil || len(xBytes) != 32 {
		t.Fatalf("unexpected X length/decode: len=%d err=%v", len(xBytes), err)
	}
	yBytes, err := base64.RawURLEncoding.DecodeString(jwk.Y)
	if err != nil || len(yBytes) != 32 {
		t.Fatalf("unexpected Y length/decode: len=%d err=%v", len(yBytes), err)
	}
	dBytes, err := base64.RawURLEncoding.DecodeString(jwk.D)
	if err != nil || len(dBytes) != 32 {
		t.Fatalf("unexpected D length/decode: len=%d err=%v", len(dBytes), err)
	}
	curve := elliptic.P256()
	x := new(big.Int).SetBytes(xBytes)
	y := new(big.Int).SetBytes(yBytes)
	if !curve.IsOnCurve(x, y) {
		t.Fatal("generated public key point is not on P-256 curve")
	}
	priv := &ecdsa.PrivateKey{
		PublicKey: ecdsa.PublicKey{Curve: curve, X: x, Y: y},
		D:         new(big.Int).SetBytes(dBytes),
	}
	if priv.D.Sign() <= 0 || priv.D.Cmp(curve.Params().N) >= 0 {
		t.Fatal("private scalar D out of range")
	}
}

func TestWriteEnvFile(t *testing.T) {
	dir := t.TempDir()
	envPath := filepath.Join(dir, ".env")
	kid, err := writeEnvFile(envPath)
	if err != nil {
		t.Fatalf("writeEnvFile: %v", err)
	}
	info, err := os.Stat(envPath)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("expected 0600 permissions, got %#o", perm)
	}
	raw, err := os.ReadFile(envPath)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	var foundJWKS bool
	for _, line := range strings.Split(strings.TrimSpace(string(raw)), "\n") {
		if after, ok := strings.CutPrefix(line, "GOTRUE_JWT_KEYS="); ok {
			var keys []es256JWK
			if err := json.Unmarshal([]byte(after), &keys); err != nil {
				t.Fatalf("unmarshal GOTRUE_JWT_KEYS: %v", err)
			}
			if len(keys) != 1 || keys[0].Kid != kid {
				t.Fatalf("unexpected keys: %+v", keys)
			}
			foundJWKS = true
		}
	}
	if !foundJWKS {
		t.Fatal("GOTRUE_JWT_KEYS line not found")
	}
	if _, err := writeEnvFile(envPath); err == nil {
		t.Fatal("expected error when .env already exists")
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("readdir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != ".env" {
		t.Fatalf("unexpected leftover files in dir: %v", entries)
	}
}
