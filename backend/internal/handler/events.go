package handler

import (
	"context"
	"net/http"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
)

func (h *Handler) ListMedicalEvents(w http.ResponseWriter, r *http.Request) {
	tenantCall(h, w, r, http.StatusOK, h.svc.ListMedicalEvents)
}

func (h *Handler) CreateMedicalEvent(w http.ResponseWriter, r *http.Request) {
	tenantBody(h, w, r, http.StatusCreated, h.svc.CreateMedicalEvent)
}

func (h *Handler) GetMedicalEvent(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.MedicalEventResponse, error) {
		return h.svc.GetMedicalEvent(ctx, owner, eventID)
	})
}

func (h *Handler) UpdateMedicalEvent(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantBody(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID, in api.MedicalEventUpdate) (api.MedicalEventResponse, error) {
		return h.svc.UpdateMedicalEvent(ctx, owner, eventID, in)
	})
}

func (h *Handler) DeleteMedicalEvent(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantDelete(h, w, r, func(ctx context.Context, owner uuid.UUID) error {
		return h.svc.DeleteMedicalEvent(ctx, owner, eventID)
	})
}

func (h *Handler) GetGuidedContext(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) (api.GuidedContextResponse, error) {
		return h.svc.GetGuidedContext(ctx, owner, eventID)
	})
}

func (h *Handler) UpsertGuidedContext(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantBody(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID, in api.GuidedContextUpsert) (api.GuidedContextResponse, error) {
		return h.svc.UpsertGuidedContext(ctx, owner, eventID, in)
	})
}

func (h *Handler) ListClinicalFacts(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) ([]api.ClinicalFactResponse, error) {
		return h.svc.ListClinicalFacts(ctx, owner, eventID)
	})
}

func (h *Handler) CreateClinicalFact(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantBody(h, w, r, http.StatusCreated, func(ctx context.Context, owner uuid.UUID, in api.ClinicalFactCreate) (api.ClinicalFactResponse, error) {
		return h.svc.CreateClinicalFact(ctx, owner, eventID, in)
	})
}

func (h *Handler) DeleteClinicalFact(w http.ResponseWriter, r *http.Request, eventID, factID uuid.UUID) {
	tenantDelete(h, w, r, func(ctx context.Context, owner uuid.UUID) error {
		return h.svc.DeleteClinicalFact(ctx, owner, eventID, factID)
	})
}

func (h *Handler) ListEventClauseNotes(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantCall(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID) ([]api.EventClauseNoteResponse, error) {
		return h.svc.ListEventClauseNotes(ctx, owner, eventID)
	})
}

func (h *Handler) CreateEventClauseNote(w http.ResponseWriter, r *http.Request, eventID uuid.UUID) {
	tenantBody(h, w, r, http.StatusCreated, func(ctx context.Context, owner uuid.UUID, in api.EventClauseNoteCreate) (api.EventClauseNoteResponse, error) {
		return h.svc.CreateEventClauseNote(ctx, owner, eventID, in)
	})
}

func (h *Handler) UpdateEventClauseNote(w http.ResponseWriter, r *http.Request, eventID, coverageID uuid.UUID) {
	tenantBody(h, w, r, http.StatusOK, func(ctx context.Context, owner uuid.UUID, in api.EventClauseNoteUpdate) (api.EventClauseNoteResponse, error) {
		return h.svc.UpdateEventClauseNote(ctx, owner, eventID, coverageID, in)
	})
}
