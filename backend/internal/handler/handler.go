// Package handler adapts the OpenAPI HTTP contract to the service use cases.
package handler

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/getkin/kin-openapi/routers"
	"github.com/getkin/kin-openapi/routers/legacy"
	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
	"github.com/iskWang/baodanmap/backend/internal/service"
)

//go:embed http.json
var httpData []byte

//go:embed scalar.html
var scalarPage []byte

type verifier interface {
	Verify(context.Context, string) (uuid.UUID, error)
}

type Handler struct {
	svc      *service.Service
	verifier verifier
	contract routers.Router
	messages struct {
		Unauthorized   string     `json:"unauthorized"`
		InvalidRequest string     `json:"invalid_request"`
		InternalError  string     `json:"internal_error"`
		Health         api.Health `json:"health"`
	}
}

func New(svc *service.Service, v verifier, frontendOrigin string) (http.Handler, error) {
	spec, err := api.GetSwagger()
	if err != nil {
		return nil, err
	}
	contract, err := legacy.NewRouter(spec)
	if err != nil {
		return nil, err
	}
	h := &Handler{svc: svc, verifier: v, contract: contract}
	if err := json.Unmarshal(httpData, &h.messages); err != nil {
		return nil, err
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /openapi.json", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, spec)
	})
	mux.HandleFunc("GET /docs", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(scalarPage)
	})
	routes := api.HandlerWithOptions(h, api.StdHTTPServerOptions{
		BaseRouter: mux,
		ErrorHandlerFunc: func(w http.ResponseWriter, _ *http.Request, _ error) {
			h.invalid(w)
		},
	})
	return cors(routes, frontendOrigin), nil
}

func (h *Handler) GetHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, h.messages.Health)
}

func (h *Handler) GetMe(w http.ResponseWriter, r *http.Request) {
	tenantCall(h, w, r, http.StatusOK, func(_ context.Context, owner uuid.UUID) (api.Identity, error) {
		return api.Identity{OwnerId: owner}, nil
	})
}

func (h *Handler) owner(w http.ResponseWriter, r *http.Request) (uuid.UUID, bool) {
	values := r.Header.Values("Authorization")
	if len(values) == 1 && h.verifier != nil {
		scheme, token, ok := strings.Cut(values[0], " ")
		if ok && strings.EqualFold(scheme, "Bearer") && token != "" {
			id, err := h.verifier.Verify(r.Context(), token)
			if err == nil && id != uuid.Nil {
				return id, true
			}
		}
	}
	w.Header().Set("WWW-Authenticate", "Bearer")
	writeJSON(w, http.StatusUnauthorized, detail{h.messages.Unauthorized})
	return uuid.Nil, false
}

func (h *Handler) valid(w http.ResponseWriter, r *http.Request) bool {
	// ServeMux also sends HEAD to a GET handler. Validate the represented method
	// without changing the incoming request or reading a body for HEAD.
	request := r
	if r.Method == http.MethodHead {
		copy := *r
		copy.Method = http.MethodGet
		request = &copy
	}
	route, pathValues, err := h.contract.FindRoute(request)
	if err != nil {
		h.invalid(w)
		return false
	}
	// Authenticate separately before validation on all tenant routes. The
	// schema validator only checks HTTP shapes; it never verifies a token.
	request.Body = http.MaxBytesReader(w, request.Body, 1<<20)
	err = openapi3filter.ValidateRequest(request.Context(), &openapi3filter.RequestValidationInput{
		Request: request, PathParams: pathValues, Route: route,
		Options: &openapi3filter.Options{
			AuthenticationFunc:  openapi3filter.NoopAuthenticationFunc,
			SkipSettingDefaults: true,
		},
	})
	if err != nil {
		h.invalid(w)
		return false
	}
	return true
}

type detail struct {
	Detail any `json:"detail"`
}

func (h *Handler) invalid(w http.ResponseWriter) {
	// Do not echo validator messages: some include request values.
	validationError(w, h.messages.InvalidRequest)
}

func validationError(w http.ResponseWriter, message any) {
	writeJSON(w, http.StatusUnprocessableEntity, detail{[]map[string]any{{
		"loc": []string{"request"}, "msg": message, "type": "value_error",
	}}})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func send[T any](h *Handler, w http.ResponseWriter, status int, value T, err error) {
	if err != nil {
		var p *service.Problem
		if errors.As(err, &p) {
			if p.Status == http.StatusUnprocessableEntity {
				validationError(w, p.Detail)
				return
			}
			writeJSON(w, p.Status, detail{p.Detail})
		} else {
			writeJSON(w, http.StatusInternalServerError, detail{h.messages.InternalError})
		}
		return
	}
	if status == http.StatusNoContent {
		w.WriteHeader(status)
		return
	}
	writeJSON(w, status, value)
}

func tenantCall[T any](h *Handler, w http.ResponseWriter, r *http.Request, status int, run func(context.Context, uuid.UUID) (T, error)) {
	owner, ok := h.owner(w, r)
	if !ok || !h.valid(w, r) {
		return
	}
	value, err := run(r.Context(), owner)
	send(h, w, status, value, err)
}

func tenantBody[Input, Output any](h *Handler, w http.ResponseWriter, r *http.Request, status int, run func(context.Context, uuid.UUID, Input) (Output, error)) {
	owner, ok := h.owner(w, r)
	if !ok || !h.valid(w, r) {
		return
	}
	var input Input
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		h.invalid(w)
		return
	}
	value, err := run(r.Context(), owner, input)
	send(h, w, status, value, err)
}

func tenantDelete(h *Handler, w http.ResponseWriter, r *http.Request, run func(context.Context, uuid.UUID) error) {
	tenantCall(h, w, r, http.StatusNoContent, func(ctx context.Context, owner uuid.UUID) (struct{}, error) {
		return struct{}{}, run(ctx, owner)
	})
}

func publicCall[T any](h *Handler, w http.ResponseWriter, r *http.Request, run func(context.Context) (T, error)) {
	if !h.valid(w, r) {
		return
	}
	value, err := run(r.Context())
	send(h, w, http.StatusOK, value, err)
}
