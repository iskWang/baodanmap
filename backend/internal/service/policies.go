package service

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
	"github.com/iskWang/baodanmap/backend/internal/store"
	"github.com/iskWang/baodanmap/backend/internal/store/db"
	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/runtime/types"
)

var policyMessages = readData[map[string]string]("policies.json")
var policyMask = regexp.MustCompile(policyMessages["mask_pattern"])
var policyMapData = readData[struct {
	EmptyNotice string `json:"empty_notice"`
	Territories []struct {
		Code     api.CoverageMapTerritoryItemCode
		Label    string
		Keywords []string
	}
}]("territories.json")

func policyTrim(value *string) *string {
	if value == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*value)
	return &trimmed
}

func policyNumber(value *string) (*string, error) {
	masked := policyTrim(value)
	if masked == nil || *masked == "" {
		return nil, nil
	}
	if !policyMask.MatchString(*masked) {
		return nil, problem(http.StatusUnprocessableEntity, policyMessages["invalid_mask"])
	}
	return masked, nil
}

func policyResponse(row db.GetPolicyRow) api.PolicyResponse {
	return api.PolicyResponse{
		Id: row.ID, InsurerName: row.InsurerName, PolicyNumberMasked: wireNullable(row.PolicyNumberMasked),
		EffectiveDate: types.Date{Time: row.EffectiveDate.Time}, Status: api.PolicyResponseStatus(row.Status), CreatedAt: row.CreatedAt.Time,
	}
}

func (s *Service) ListPolicies(ctx context.Context, owner uuid.UUID) (api.PolicyListResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.PolicyListResponse, error) {
		rows, err := q.ListPolicies(ctx)
		if err != nil {
			return nil, err
		}
		return mapRows(rows, func(row db.ListPoliciesRow) api.PolicyResponse {
			return policyResponse(db.GetPolicyRow(row))
		}), nil
	})
}

func (s *Service) GetPolicy(ctx context.Context, owner, id uuid.UUID) (api.PolicyResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.PolicyResponse, error) {
		row, err := q.GetPolicy(ctx, id)
		if err != nil {
			return api.PolicyResponse{}, notFound(err, policyMessages["policy_missing"])
		}
		return policyResponse(row), nil
	})
}

func (s *Service) CreatePolicy(ctx context.Context, owner uuid.UUID, input api.PolicyCreate) (api.PolicyResponse, error) {
	masked, err := policyNumber(nullableValue(input.PolicyNumberMasked))
	if err != nil {
		return api.PolicyResponse{}, err
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.PolicyResponse, error) {
		row, err := q.CreatePolicy(ctx, db.CreatePolicyParams{
			OwnerID: owner, InsurerName: strings.TrimSpace(input.InsurerName), PolicyNumberMasked: masked,
			EffectiveDate: dbDate(&input.EffectiveDate), Status: string(defaultValue(input.Status, api.PolicyCreateStatusActive)),
		})
		if err != nil {
			return api.PolicyResponse{}, err
		}
		return policyResponse(db.GetPolicyRow(row)), nil
	})
}

func (s *Service) UpdatePolicy(ctx context.Context, owner, id uuid.UUID, input api.PolicyUpdate) (api.PolicyResponse, error) {
	masked, err := policyNumber(nullableValue(input.PolicyNumberMasked))
	if err != nil {
		return api.PolicyResponse{}, err
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.PolicyResponse, error) {
		row, err := q.UpdatePolicy(ctx, db.UpdatePolicyParams{
			PolicyID: id, InsurerName: policyTrim(nullableValue(input.InsurerName)),
			ApplyPolicyNumberMasked: input.PolicyNumberMasked.IsSpecified(), PolicyNumberMasked: masked,
			EffectiveDate: dbDate(nullableValue(input.EffectiveDate)), Status: stringValue(nullableValue(input.Status)),
		})
		if err != nil {
			return api.PolicyResponse{}, notFound(err, policyMessages["policy_missing"])
		}
		return policyResponse(db.GetPolicyRow(row)), nil
	})
}

func (s *Service) DeletePolicy(ctx context.Context, owner, id uuid.UUID) error {
	_, err := tenant(ctx, s, owner, func(q *db.Queries) (struct{}, error) {
		if err := store.OwnerWriteLock(ctx, q, owner); err != nil {
			return struct{}{}, err
		}
		// Match the parent guard's lock order. Never acquire a new child lock after the parent.
		ids, err := q.LockPolicyCoveragesForDeletion(ctx, id)
		if err != nil {
			return struct{}{}, err
		}
		if _, err := q.LockPolicyForDeletion(ctx, id); err != nil {
			return struct{}{}, notFound(err, policyMessages["policy_missing"])
		}
		count, err := q.CountLivePolicyCoverages(ctx, id)
		if err != nil {
			return struct{}{}, err
		}
		if count != int64(len(ids)) {
			return struct{}{}, problem(http.StatusConflict, policyMessages["coverage_changed"])
		}
		if err := policyScrubCoverages(ctx, q, owner, ids); err != nil {
			return struct{}{}, err
		}
		if err := q.SoftDeletePolicyCoverages(ctx, id); err != nil {
			return struct{}{}, err
		}
		return struct{}{}, q.SoftDeletePolicy(ctx, id)
	})
	return err
}

func policyScrubCoverages(ctx context.Context, q *db.Queries, owner uuid.UUID, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	notes, err := q.ListCoverageNotesForScrub(ctx, ids)
	if err != nil {
		return err
	}
	for _, note := range notes {
		_, err := q.ScrubCoverageNote(ctx, db.ScrubCoverageNoteParams{
			OwnerID: owner, EventID: note.MedicalEventID, CoverageID: note.CoverageID, ExpectedVersion: note.Version,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return problem(http.StatusConflict, policyMessages["note_changed"])
		}
		if err != nil {
			return err
		}
	}
	return q.DeleteCoveragePeriodsForCoverages(ctx, ids)
}

func policyCoverageResponse(row db.GetCoverageRow) api.CoverageResponse {
	return api.CoverageResponse{
		Id: row.ID, PolicyId: row.PolicyID, ClauseVersionId: wireNullable(wireUUID(row.ClauseVersionID)),
		CoverageRole: api.CoverageResponseCoverageRole(row.CoverageRole), DisplayName: row.DisplayName,
		TerritoryCategories: mapRows(row.TerritoryCategories, func(code string) api.CoverageResponseTerritoryCategories {
			return api.CoverageResponseTerritoryCategories(code)
		}),
		EffectiveDate: types.Date{Time: row.EffectiveDate.Time}, TerminatedDate: wireNullable(wireDate(row.TerminatedDate)),
		SumInsuredNote: wireNullable(row.SumInsuredNote), EndorsementNote: wireNullable(row.EndorsementNote),
		Status: api.CoverageResponseStatus(row.Status), ClauseReadiness: api.CoverageResponseClauseReadiness(row.ClauseReadiness),
		CreatedAt: row.CreatedAt.Time,
	}
}

func policyCategories[T ~string](codes []T) []string {
	var unique []string
	for _, code := range codes {
		if !slices.Contains(unique, string(code)) {
			unique = append(unique, string(code))
		}
	}
	return unique
}

func (s *Service) ListCoverages(ctx context.Context, owner uuid.UUID, policyID *uuid.UUID) (api.CoverageListResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.CoverageListResponse, error) {
		rows, err := q.ListCoverages(ctx, dbUUID(policyID))
		if err != nil {
			return nil, err
		}
		return mapRows(rows, func(row db.ListCoveragesRow) api.CoverageResponse {
			return policyCoverageResponse(db.GetCoverageRow(row))
		}), nil
	})
}

func policyGetCoverage(ctx context.Context, q *db.Queries, id uuid.UUID) (api.CoverageResponse, error) {
	row, err := q.GetCoverage(ctx, id)
	if err != nil {
		return api.CoverageResponse{}, notFound(err, policyMessages["coverage_missing"])
	}
	return policyCoverageResponse(row), nil
}

func (s *Service) GetCoverage(ctx context.Context, owner, id uuid.UUID) (api.CoverageResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.CoverageResponse, error) {
		return policyGetCoverage(ctx, q, id)
	})
}

func (s *Service) CreateCoverage(ctx context.Context, owner uuid.UUID, input api.CoverageCreate) (api.CoverageResponse, error) {
	end := nullableValue(input.TerminatedDate)
	if end != nil && end.Before(input.EffectiveDate.Time) {
		return api.CoverageResponse{}, problem(http.StatusUnprocessableEntity, policyMessages["invalid_dates"])
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.CoverageResponse, error) {
		id, err := q.CreateCoverage(ctx, db.CreateCoverageParams{
			OwnerID: owner, PolicyID: input.PolicyId, ClauseVersionID: dbUUID(nullableValue(input.ClauseVersionId)),
			CoverageRole: string(input.CoverageRole), TerritoryCategories: policyCategories(input.TerritoryCategories),
			DisplayName: strings.TrimSpace(input.DisplayName), EffectiveDate: dbDate(&input.EffectiveDate), TerminatedDate: dbDate(end),
			SumInsuredNote: nullableValue(input.SumInsuredNote), EndorsementNote: nullableValue(input.EndorsementNote),
			Status: string(defaultValue(input.Status, api.CoverageCreateStatusActive)),
		})
		if err != nil {
			return api.CoverageResponse{}, integrity(err, policyMessages["coverage_exists"], policyMessages["invalid_binding"])
		}
		return policyGetCoverage(ctx, q, id)
	})
}

func policyCoveragePatch(id uuid.UUID, input api.CoverageUpdate) (db.UpdateCoverageParams, error) {
	clearClause := defaultValue(input.ClearClauseVersion, false)
	clearDate := defaultValue(input.ClearTerminatedDate, false)
	clause := nullableValue(input.ClauseVersionId)
	start, end := nullableValue(input.EffectiveDate), nullableValue(input.TerminatedDate)
	if clearClause && clause != nil {
		return db.UpdateCoverageParams{}, problem(http.StatusUnprocessableEntity, policyMessages["clear_clause"])
	}
	if clearDate && end != nil {
		return db.UpdateCoverageParams{}, problem(http.StatusUnprocessableEntity, policyMessages["clear_date"])
	}
	if start != nil && end != nil && end.Before(start.Time) {
		return db.UpdateCoverageParams{}, problem(http.StatusUnprocessableEntity, policyMessages["invalid_dates"])
	}
	return db.UpdateCoverageParams{
		CoverageID: id, ApplyClauseVersionID: clearClause || input.ClauseVersionId.IsSpecified(), ClauseVersionID: dbUUID(clause),
		CoverageRole: stringValue(nullableValue(input.CoverageRole)), TerritoryCategories: policyCategories(input.TerritoryCategories[true]),
		DisplayName: policyTrim(nullableValue(input.DisplayName)), EffectiveDate: dbDate(start),
		ApplyTerminatedDate: clearDate || input.TerminatedDate.IsSpecified(), TerminatedDate: dbDate(end),
		ApplySumInsuredNote: input.SumInsuredNote.IsSpecified(), SumInsuredNote: nullableValue(input.SumInsuredNote),
		ApplyEndorsementNote: input.EndorsementNote.IsSpecified(), EndorsementNote: nullableValue(input.EndorsementNote),
		Status: stringValue(nullableValue(input.Status)),
	}, nil
}

func (s *Service) UpdateCoverage(ctx context.Context, owner, id uuid.UUID, input api.CoverageUpdate) (api.CoverageResponse, error) {
	patch, err := policyCoveragePatch(id, input)
	if err != nil {
		return api.CoverageResponse{}, err
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.CoverageResponse, error) {
		if patch.EffectiveDate.Valid || patch.TerminatedDate.Valid {
			row, err := q.GetCoverage(ctx, id)
			if err != nil {
				return api.CoverageResponse{}, notFound(err, policyMessages["coverage_missing"])
			}
			start, end := row.EffectiveDate, row.TerminatedDate
			if patch.EffectiveDate.Valid {
				start = patch.EffectiveDate
			}
			if patch.ApplyTerminatedDate {
				end = patch.TerminatedDate
			}
			if end.Valid && end.Time.Before(start.Time) {
				return api.CoverageResponse{}, problem(http.StatusUnprocessableEntity, policyMessages["invalid_dates"])
			}
		}
		count, err := q.UpdateCoverage(ctx, patch)
		if err != nil {
			return api.CoverageResponse{}, integrity(err, policyMessages["coverage_conflict"], policyMessages["invalid_coverage"])
		}
		if count == 0 {
			return api.CoverageResponse{}, problem(http.StatusNotFound, policyMessages["coverage_missing"])
		}
		return policyGetCoverage(ctx, q, id)
	})
}

func (s *Service) DeleteCoverage(ctx context.Context, owner, id uuid.UUID) error {
	_, err := tenant(ctx, s, owner, func(q *db.Queries) (struct{}, error) {
		if err := store.OwnerWriteLock(ctx, q, owner); err != nil {
			return struct{}{}, err
		}
		if _, err := q.LockCoverageForDeletion(ctx, id); err != nil {
			return struct{}{}, notFound(err, policyMessages["coverage_missing"])
		}
		if err := policyScrubCoverages(ctx, q, owner, []uuid.UUID{id}); err != nil {
			return struct{}{}, err
		}
		return struct{}{}, q.SoftDeleteCoverage(ctx, id)
	})
	return err
}

func policyPeriodResponse(row db.ListCoveragePeriodsRow) api.CoveragePeriodResponse {
	return api.CoveragePeriodResponse{
		Id: row.ID, CoverageId: row.CoverageID, PeriodType: api.CoveragePeriodResponsePeriodType(row.PeriodType),
		PeriodStart: types.Date{Time: row.PeriodStart.Time}, PeriodEnd: wireNullable(wireDate(row.PeriodEnd)), CreatedAt: row.CreatedAt.Time,
	}
}

func (s *Service) ListCoveragePeriods(ctx context.Context, owner, id uuid.UUID) (api.CoveragePeriodListResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.CoveragePeriodListResponse, error) {
		if _, err := q.GetLiveCoverageID(ctx, id); err != nil {
			return nil, notFound(err, policyMessages["coverage_missing"])
		}
		rows, err := q.ListCoveragePeriods(ctx, id)
		if err != nil {
			return nil, err
		}
		return mapRows(rows, policyPeriodResponse), nil
	})
}

func (s *Service) CreateCoveragePeriod(ctx context.Context, owner, id uuid.UUID, input api.CoveragePeriodCreate) (api.CoveragePeriodResponse, error) {
	end := nullableValue(input.PeriodEnd)
	if end != nil && end.Before(input.PeriodStart.Time) {
		return api.CoveragePeriodResponse{}, problem(http.StatusUnprocessableEntity, policyMessages["period_dates"])
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.CoveragePeriodResponse, error) {
		if _, err := q.GetLiveCoverageID(ctx, id); err != nil {
			return api.CoveragePeriodResponse{}, notFound(err, policyMessages["coverage_missing"])
		}
		row, err := q.CreateCoveragePeriod(ctx, db.CreateCoveragePeriodParams{
			OwnerID: owner, CoverageID: id, PeriodStart: dbDate(&input.PeriodStart), PeriodEnd: dbDate(end), PeriodType: string(input.PeriodType),
		})
		if err != nil {
			return api.CoveragePeriodResponse{}, integrity(err, policyMessages["period_conflict"], policyMessages["invalid_period"])
		}
		return policyPeriodResponse(db.ListCoveragePeriodsRow(row)), nil
	})
}

func (s *Service) DeleteCoveragePeriod(ctx context.Context, owner, coverageID, periodID uuid.UUID) error {
	_, err := tenant(ctx, s, owner, func(q *db.Queries) (uuid.UUID, error) {
		id, err := q.DeleteCoveragePeriod(ctx, db.DeleteCoveragePeriodParams{CoverageID: coverageID, PeriodID: periodID})
		return id, notFound(err, policyMessages["period_missing"])
	})
	return err
}

func (s *Service) GetCoverageMap(ctx context.Context, owner uuid.UUID, query *string) (api.CoverageMapResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.CoverageMapResponse, error) {
		rows, err := q.ListCoverageMap(ctx)
		if err != nil {
			return api.CoverageMapResponse{}, err
		}
		return policyCoverageMap(rows, defaultValue(query, "")), nil
	})
}

func policyMatchesText(row db.ListCoverageMapRow, keyword string) bool {
	parts := []string{row.DisplayName, row.InsurerName, defaultValue(row.EndorsementNote, ""), defaultValue(row.SumInsuredNote, "")}
	parts = slices.DeleteFunc(parts, func(part string) bool { return part == "" })
	return strings.Contains(strings.ToLower(strings.Join(parts, " ")), keyword)
}

func policyCoverageMap(rows []db.ListCoverageMapRow, query string) api.CoverageMapResponse {
	query = strings.TrimSpace(query)
	keyword := strings.ToLower(query)
	result := api.CoverageMapResponse{
		Keyword: wireNullable[string](nil), Territories: make([]api.CoverageMapTerritoryItem, len(policyMapData.Territories)),
	}
	if query != "" {
		result.Keyword = wireNullable(&query)
	}
	byCode := make(map[string]*api.CoverageMapTerritoryItem, len(result.Territories))
	for i, territory := range policyMapData.Territories {
		item := &result.Territories[i]
		item.Code, item.Label = territory.Code, territory.Label
		item.Coverages = []api.CoverageResponse{}
		byCode[string(item.Code)] = item
		if keyword != "" {
			for _, alias := range territory.Keywords {
				if strings.Contains(alias, keyword) || strings.Contains(keyword, alias) {
					item.Matched, result.HasKeywordMatch = true, true
					break
				}
			}
		}
	}
	for _, row := range rows {
		coverage := policyCoverageResponse(db.GetCoverageRow{
			ID: row.ID, PolicyID: row.PolicyID, ClauseVersionID: row.ClauseVersionID, CoverageRole: row.CoverageRole,
			TerritoryCategories: row.TerritoryCategories, DisplayName: row.DisplayName, EffectiveDate: row.EffectiveDate,
			TerminatedDate: row.TerminatedDate, SumInsuredNote: row.SumInsuredNote, EndorsementNote: row.EndorsementNote,
			Status: row.Status, CreatedAt: row.CreatedAt, ClauseReadiness: row.ClauseReadiness,
		})
		matches := keyword != "" && policyMatchesText(row, keyword)
		for _, code := range row.TerritoryCategories {
			item := byCode[code]
			item.Coverages = append(item.Coverages, coverage)
			if matches {
				item.Matched, result.HasKeywordMatch = true, true
			}
		}
	}
	for i := range result.Territories {
		item := &result.Territories[i]
		// No hits means no dimming; a search never filters or reorders tiles.
		item.Matched = item.Matched || !result.HasKeywordMatch
		if len(item.Coverages) == 0 {
			item.EmptyNotice = wireNullable(&policyMapData.EmptyNotice)
		} else {
			item.EmptyNotice = wireNullable[string](nil)
		}
	}
	return result
}
