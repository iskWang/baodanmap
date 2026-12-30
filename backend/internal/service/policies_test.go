package service

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
	"github.com/iskWang/baodanmap/backend/internal/store/db"
)

func TestPolicyMapKeywordMatch(t *testing.T) {
	// A text hit marks every category on the row, even without an alias.
	rows := []db.ListCoverageMapRow{{
		InsurerName: "Atlas", TerritoryCategories: []string{"life", "accident"},
	}}
	result := policyCoverageMap(rows, "  ATLas  ")
	if !result.HasKeywordMatch || defaultValue(nullableValue(result.Keyword), "") != "ATLas" || len(result.Territories) != 8 {
		t.Fatal("expected trimmed query and the complete map")
	}
	for _, item := range result.Territories {
		want := item.Code == api.CoverageMapTerritoryItemCodeLife || item.Code == api.CoverageMapTerritoryItemCodeAccident
		if item.Matched != want || (len(item.Coverages) == 1) != want || item.EmptyNotice.IsNull() != want {
			t.Errorf("wrong match, coverage or empty notice for %s", item.Code)
		}
	}
	for _, query := range []string{"青光眼檢查", "SURG"} {
		result = policyCoverageMap(rows, query)
		if !result.HasKeywordMatch || result.Territories[1].Code != api.CoverageMapTerritoryItemCodeSurgery || !result.Territories[1].Matched {
			t.Fatalf("%q should highlight surgery even with no surgery coverage", query)
		}
		if result.Territories[5].Matched || len(result.Territories[5].Coverages) != 1 {
			t.Fatalf("%q should dim accident without filtering its coverage", query)
		}
	}
}

func TestPolicyMapNoMatch(t *testing.T) {
	for _, query := range []string{"unlisted", "  "} {
		result := policyCoverageMap(nil, query)
		if result.HasKeywordMatch || result.Keyword.IsNull() != (query == "  ") || len(result.Territories) != 8 {
			t.Fatalf("unexpected map state for %q", query)
		}
		for _, item := range result.Territories {
			if !item.Matched || item.Coverages == nil || defaultValue(nullableValue(item.EmptyNotice), "") != "尚無此分類建檔紀錄，不代表您無相關保障" {
				t.Errorf("%s should stay lit with an empty list and notice", item.Code)
			}
		}
	}
}

func TestPolicyCoveragePatch(t *testing.T) {
	var input api.CoverageUpdate
	if err := json.Unmarshal([]byte(`{"clause_version_id":null,"clear_terminated_date":true,"sum_insured_note":null,"territory_categories":["life","accident","life"],"status":null}`), &input); err != nil {
		t.Fatal(err)
	}
	patch, err := policyCoveragePatch(uuid.Nil, input)
	if err != nil {
		t.Fatal(err)
	}
	if !patch.ApplyClauseVersionID || patch.ClauseVersionID.Valid || !patch.ApplyTerminatedDate || patch.TerminatedDate.Valid || !patch.ApplySumInsuredNote || patch.SumInsuredNote != nil {
		t.Error("explicit nulls and clear flags should remove nullable values")
	}
	if patch.ApplyEndorsementNote || patch.Status != nil || !slices.Equal(patch.TerritoryCategories, []string{"life", "accident"}) {
		t.Error("omitted fields and null status should be preserved; tags should be unique in input order")
	}
}

func TestPolicyServiceUnavailable(t *testing.T) {
	_, err := New(nil).GetCoverageMap(t.Context(), uuid.Nil, nil)
	var p *Problem
	if !errors.As(err, &p) || p.Status != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 Problem, got %v", err)
	}
}
