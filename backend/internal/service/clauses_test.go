package service

import (
	"errors"
	"math"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
	"github.com/oapi-codegen/nullable"
)

func clauseRequireStatus(t *testing.T, err error, want int) {
	t.Helper()
	var p *Problem
	if !errors.As(err, &p) || p.Status != want {
		t.Fatalf("expected Problem %d, got %v", want, err)
	}
}

func TestClauseSourceMetadata(t *testing.T) {
	s := New(nil)
	ready := api.ClauseVersionCreateReadinessStatusReady
	official := true
	in := api.ClauseVersionCreate{InsurerName: "A", ProductName: "B", ReadinessStatus: &ready}
	create := func(want int) {
		t.Helper()
		_, err := s.CreateClauseVersion(t.Context(), uuid.Nil, in)
		clauseRequireStatus(t, err, want)
	}
	// Without a store, only valid metadata should reach the transaction boundary.
	create(http.StatusUnprocessableEntity)
	in.SourceUrl = nullable.NewNullableWithValue(" \t")
	create(http.StatusUnprocessableEntity)
	in.FileSha256 = nullable.NewNullableWithValue("abc")
	create(http.StatusServiceUnavailable)
	in.SourceUrlIsOfficial = &official
	create(http.StatusUnprocessableEntity)
	in.FileSha256 = nullable.NewNullNullable[string]()
	in.SourceUrl = nullable.NewNullableWithValue("https://example.org")
	create(http.StatusServiceUnavailable)
	in.TotalPages = nullable.NewNullableWithValue(math.MaxInt32 + 1)
	create(http.StatusUnprocessableEntity)
}

func TestClausePatchClearsOnlySpecifiedFields(t *testing.T) {
	null := nullable.NewNullNullable[string]()
	in := api.ClauseVersionUpdate{
		SourceUrl: null, ProductCode: null, InsurerName: null,
		SourceUrlIsOfficial: nullable.NewNullableWithValue(false),
		TotalPages:          nullable.NewNullNullable[int](),
		ParseWarningsJson:   nullable.NewNullNullable[[]map[string]any](),
	}
	params, err := clauseUpdateParams(uuid.Nil, in)
	if err != nil {
		t.Fatal(err)
	}
	if !params.ApplySourceUrl || params.SourceUrl != nil || !params.ApplyProductCode || params.ProductCode != nil || !params.ApplyTotalPages || params.TotalPages != nil {
		t.Fatal("explicit null must clear nullable metadata")
	}
	if params.ApplyFileSha256 || params.ApplyApprovalDocNo || params.InsurerName != nil || params.ParseWarningsJson != nil {
		t.Fatal("omissions and null non-clearable fields must preserve stored values")
	}
	if params.SourceUrlIsOfficial == nil || *params.SourceUrlIsOfficial {
		t.Fatal("explicit false must revoke the official flag")
	}
}

func TestClauseSectionLiteralSearch(t *testing.T) {
	keyword, body := `  %_\  `, " \t"
	params := clauseFilters(uuid.Nil, api.ListClauseSectionsParams{Q: &keyword, BodySystem: &body})
	if params.KeywordPattern == nil || *params.KeywordPattern != `%\%\_\\%` || params.BodySystem != nil {
		t.Fatal("search must escape SQL pattern characters and ignore blank filters")
	}
}

func TestClauseDemoWithoutStore(t *testing.T) {
	rows, err := New(nil).ListDemoClauseVersions(t.Context())
	clauseRequireStatus(t, err, http.StatusServiceUnavailable)
	if rows != nil {
		t.Fatal("unconfigured demo returned data")
	}
}
