package auth

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/handler"
	"github.com/iskWang/baodanmap/backend/internal/service"
)

func TestGoTrueHTTP(t *testing.T) {
	key, jwk := ecKey(t, "current")
	other, _ := ecKey(t, "current")
	body := keySet(t, jwk)
	v := testVerifier(t, func(w http.ResponseWriter, _ *http.Request) { fmt.Fprint(w, body) })
	routes, err := handler.New(service.New(nil), v, "")
	if err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	for _, name := range []string{"valid", "signature", "exp", "iss", "aud"} {
		t.Run(name, func(t *testing.T) {
			claims := validClaims(owner)
			signer := key
			want := http.StatusUnauthorized
			switch name {
			case "valid":
				want = http.StatusOK
			case "signature":
				signer = other
			case "exp":
				claims[name] = time.Now().Add(-time.Hour).Unix()
			default:
				claims[name] = "wrong"
			}
			r := httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
			r.Header.Set("Authorization", "Bearer "+sign(t, jwt.SigningMethodES256, signer, "current", claims))
			w := httptest.NewRecorder()
			routes.ServeHTTP(w, r)
			if w.Code != want || (want == 401 && w.Header().Get("WWW-Authenticate") != "Bearer") {
				t.Fatalf("got %d, want %d with matching auth challenge", w.Code, want)
			}
		})
	}
}
