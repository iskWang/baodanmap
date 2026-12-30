package handler

import (
	"context"
	"net/http"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
)

func (h *Handler) ListClauseVersions(w http.ResponseWriter, r *http.Request) {
	tenantCall(h, w, r, http.StatusOK, h.svc.ListClauseVersions)
}

func (h *Handler) CreateClauseVersion(w http.ResponseWriter, r *http.Request) {
	tenantBody(h, w, r, http.StatusCreated, h.svc.CreateClauseVersion)
}

func (h *Handler) GetClauseVersion(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.ClauseVersionResponse, error) {
		return h.svc.GetClauseVersion(ctx, owner, id)
	})
}

func (h *Handler) UpdateClauseVersion(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantBody(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID, input api.ClauseVersionUpdate) (api.ClauseVersionResponse, error) {
		return h.svc.UpdateClauseVersion(ctx, owner, id, input)
	})
}

func (h *Handler) DeleteClauseVersion(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantDelete(h, w, r, func(ctx context.Context, owner uuid.UUID) error {
		return h.svc.DeleteClauseVersion(ctx, owner, id)
	})
}

func (h *Handler) ListClauseSections(w http.ResponseWriter, r *http.Request, id uuid.UUID, params api.ListClauseSectionsParams) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.ClauseSectionListResponse, error) {
		return h.svc.ListClauseSections(ctx, owner, id, params)
	})
}

func (h *Handler) ListDemoClauseVersions(w http.ResponseWriter, r *http.Request) {
	publicCall(h, w, r, h.svc.ListDemoClauseVersions)
}

func (h *Handler) ListDemoClauseSections(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	publicCall(h, w, r, func(ctx context.Context) (api.ClauseSectionListResponse, error) {
		return h.svc.ListDemoClauseSections(ctx, id)
	})
}
