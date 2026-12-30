package handler

import (
	"context"
	"net/http"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
)

func (h *Handler) GetSideBySideComparison(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.SideBySideComparisonResponse, error) {
		return h.svc.GetSideBySideComparison(ctx, owner, eventID)
	})
}
