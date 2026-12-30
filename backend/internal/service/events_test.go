package service

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
	"github.com/oapi-codegen/runtime/types"
)

func TestEventDateRange(t *testing.T) {
	first := types.Date{Time: time.Date(2026, 1, 31, 0, 0, 0, 0, time.UTC)}
	next := types.Date{Time: first.AddDate(0, 0, 1)}
	for _, test := range []struct {
		name       string
		start, end *types.Date
		invalid    bool
	}{
		{"chronological", &first, &next, false},
		{"same day", &first, &first, false},
		{"open start", nil, &next, false},
		{"open end", &first, nil, false},
		{"reversed", &next, &first, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			if eventDatesInvalid(dbDate(test.start), dbDate(test.end)) != test.invalid {
				t.Fatalf("expected invalid=%t", test.invalid)
			}
		})
	}
}

func TestEventCreateWithoutDatabase(t *testing.T) {
	s := New(nil)
	owner := uuid.UUID{1}
	in := api.MedicalEventCreate{Title: t.Name()}
	_, err := s.CreateMedicalEvent(context.Background(), owner, in)
	var p *Problem
	if !errors.As(err, &p) || p.Status != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 without a store, got %v", err)
	}
	if err := json.Unmarshal([]byte(`{"event_date_start":"2026-02-01","event_date_end":"2026-01-31"}`), &in); err != nil {
		t.Fatal(err)
	}
	_, err = s.CreateMedicalEvent(context.Background(), owner, in)
	if !errors.As(err, &p) || p.Status != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 before accessing the store, got %v", err)
	}
}

func TestEventPatchNullableFields(t *testing.T) {
	var in api.MedicalEventUpdate
	if err := json.Unmarshal([]byte(`{"title":null,"stage":null,"keyword_query":null,"event_date_start":null,"followup_date":"2026-02-01"}`), &in); err != nil {
		t.Fatal(err)
	}
	patch := eventPatch(uuid.UUID{1}, in)
	if patch.Title != nil || patch.Stage != nil || patch.ApplyEventDateEnd {
		t.Fatal("null title/stage and omitted end date must be preserved")
	}
	if !patch.ApplyKeywordQuery || patch.KeywordQuery != nil || !patch.ApplyEventDateStart || patch.EventDateStart.Valid {
		t.Fatal("explicit null must clear the query and start date")
	}
	if !patch.ApplyFollowupDate || !patch.FollowupDate.Valid || patch.FollowupDate.Time.Format(time.DateOnly) != "2026-02-01" {
		t.Fatal("specified follow-up date must replace the old value")
	}
}
