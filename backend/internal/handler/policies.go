package handler

import (
	"context"
	"net/http"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
)

func (h *Handler) ListPolicies(w http.ResponseWriter, r *http.Request) {
	tenantCall(h, w, r, http.StatusOK, h.svc.ListPolicies)
}

func (h *Handler) CreatePolicy(w http.ResponseWriter, r *http.Request) {
	tenantBody(h, w, r, http.StatusCreated, h.svc.CreatePolicy)
}

func (h *Handler) GetPolicy(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.PolicyResponse, error) {
		return h.svc.GetPolicy(ctx, owner, id)
	})
}

func (h *Handler) UpdatePolicy(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantBody(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID, input api.PolicyUpdate) (api.PolicyResponse, error) {
		return h.svc.UpdatePolicy(ctx, owner, id, input)
	})
}

func (h *Handler) DeletePolicy(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantDelete(h, w, r, func(ctx context.Context, owner uuid.UUID) error {
		return h.svc.DeletePolicy(ctx, owner, id)
	})
}

func (h *Handler) GetCoverageMap(w http.ResponseWriter, r *http.Request, params api.GetCoverageMapParams) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.CoverageMapResponse, error) {
		return h.svc.GetCoverageMap(ctx, owner, params.Q)
	})
}

func (h *Handler) ListCoverages(w http.ResponseWriter, r *http.Request, params api.ListCoveragesParams) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.CoverageListResponse, error) {
		return h.svc.ListCoverages(ctx, owner, params.PolicyId)
	})
}

func (h *Handler) CreateCoverage(w http.ResponseWriter, r *http.Request) {
	tenantBody(h, w, r, http.StatusCreated, h.svc.CreateCoverage)
}

func (h *Handler) GetCoverage(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.CoverageResponse, error) {
		return h.svc.GetCoverage(ctx, owner, id)
	})
}

func (h *Handler) UpdateCoverage(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantBody(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID, input api.CoverageUpdate) (api.CoverageResponse, error) {
		return h.svc.UpdateCoverage(ctx, owner, id, input)
	})
}

func (h *Handler) DeleteCoverage(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantDelete(h, w, r, func(ctx context.Context, owner uuid.UUID) error {
		return h.svc.DeleteCoverage(ctx, owner, id)
	})
}

func (h *Handler) ListCoveragePeriods(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.CoveragePeriodListResponse, error) {
		return h.svc.ListCoveragePeriods(ctx, owner, id)
	})
}

func (h *Handler) CreateCoveragePeriod(w http.ResponseWriter, r *http.Request, id uuid.UUID) {
	tenantBody(h, w, r, http.StatusCreated, func(ctx context.Context, owner uuid.UUID, input api.CoveragePeriodCreate) (api.CoveragePeriodResponse, error) {
		return h.svc.CreateCoveragePeriod(ctx, owner, id, input)
	})
}

func (h *Handler) DeleteCoveragePeriod(w http.ResponseWriter, r *http.Request, coverageID, periodID uuid.UUID) {
	tenantDelete(h, w, r, func(ctx context.Context, owner uuid.UUID) error {
		return h.svc.DeleteCoveragePeriod(ctx, owner, coverageID, periodID)
	})
}
