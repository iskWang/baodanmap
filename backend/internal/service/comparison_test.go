package service

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
	"github.com/iskWang/baodanmap/backend/internal/store/db"
	"github.com/jackc/pgx/v5/pgtype"
)

func TestComparisonUnavailable(t *testing.T) {
	_, err := New(nil).GetSideBySideComparison(context.Background(), uuid.UUID{1}, uuid.UUID{2})
	var p *Problem
	if !errors.As(err, &p) || p.Status != http.StatusServiceUnavailable {
		t.Fatalf("expected service unavailable, got %v", err)
	}
}

func TestComparisonSuspension(t *testing.T) {
	date := func(day int) pgtype.Date {
		return pgtype.Date{Time: time.Date(2026, time.January, day, 0, 0, 0, 0, time.UTC), Valid: true}
	}
	coverage := db.ListComparisonCoveragesRow{EffectiveDate: date(2), Status: string(api.CoverageResponseStatusTerminated), TerminatedDate: date(8)}
	periods := []db.ListComparisonCoveragePeriodsRow{
		{PeriodType: string(api.CoveragePeriodResponsePeriodTypeEffective), PeriodStart: date(2)},
		{PeriodType: string(api.CoveragePeriodResponsePeriodTypeSuspended), PeriodStart: date(4), PeriodEnd: date(6)},
	}
	for _, tc := range []struct {
		day  int
		want string
	}{
		{1, "before_effective_date"},
		{3, "terminated_on_or_after_event"},
		{4, "suspended_at_event"},
		{5, "suspended_at_event"},
		{6, "suspended_at_event"},
		{7, "terminated_on_or_after_event"},
		{8, "terminated_on_or_after_event"},
		{9, "terminated_before_event"},
	} {
		got := comparisonNotice(date(tc.day), coverage, periods)
		want := comparisonData.Notices[tc.want]
		if got == nil || want == nil || *got != *want {
			t.Errorf("day %d: expected %s, got %q", tc.day, tc.want, defaultValue(got, ""))
		}
	}
	periods[1].PeriodEnd = pgtype.Date{}
	if got := comparisonNotice(date(7), coverage, periods); got == nil || *got != *comparisonData.Notices["suspended_at_event"] {
		t.Error("open suspension must include later dates")
	}
	coverage.Status = string(api.CoverageResponseStatusActive)
	if comparisonNotice(pgtype.Date{}, coverage, periods) != nil || comparisonNotice(date(3), coverage, periods) != nil {
		t.Error("active coverage without a matching suspension must have a null notice")
	}
}

func TestComparisonFocus(t *testing.T) {
	all := []api.ClauseSectionResponse{
		{Id: uuid.UUID{1}, BodySystemTags: []string{"A"}},
		{Id: uuid.UUID{2}, BodySystemTags: []string{"B"}},
		{Id: uuid.UUID{3}, SectionType: api.ClauseSectionResponseSectionTypeExclusion},
	}
	if got := comparisonFocus(all[:2], []string{"C"}); len(got) != 2 || got[0].Id != (uuid.UUID{1}) || got[1].Id != (uuid.UUID{2}) {
		t.Fatal("without a match the clause must retain every excerpt")
	}
	if got := comparisonFocus(all, []string{"B"}); len(got) != 2 || got[0].Id != (uuid.UUID{2}) || got[1].Id != (uuid.UUID{3}) {
		t.Error("matching excerpts and exclusions must retain page order")
	}
}
