package service

import (
	"context"
	"encoding/json"
	"errors"
	"slices"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
	"github.com/iskWang/baodanmap/backend/internal/store/db"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

var comparisonData = readData[struct {
	BoundaryNotice string             `json:"boundary_notice"`
	EventNotFound  string             `json:"event_not_found"`
	AlwaysInclude  []string           `json:"always_include_section_types"`
	Notices        map[string]*string `json:"effective_at_event_notices"`
}]("comparison.json")

func (s *Service) GetSideBySideComparison(ctx context.Context, owner, eventID uuid.UUID) (api.SideBySideComparisonResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.SideBySideComparisonResponse, error) {
		var result api.SideBySideComparisonResponse
		event, err := q.GetMedicalEvent(ctx, eventID)
		if err != nil {
			return result, notFound(err, comparisonData.EventNotFound)
		}
		guided, err := comparisonGuided(ctx, q, eventID)
		if err != nil {
			return result, err
		}
		facts, err := q.ListClinicalFacts(ctx, eventID)
		if err != nil {
			return result, err
		}
		var systems []string
		if guided != nil {
			systems = guided.BodySystems
		}
		items, err := comparisonCoverages(ctx, q, event, systems)
		if err != nil {
			return result, err
		}
		return api.SideBySideComparisonResponse{
			BoundaryNotice: &comparisonData.BoundaryNotice,
			Event: api.MedicalEventResponse{
				Id: event.ID, Title: event.Title, KeywordQuery: wireNullable(event.KeywordQuery),
				EventDateStart: wireNullable(wireDate(event.EventDateStart)),
				EventDateEnd:   wireNullable(wireDate(event.EventDateEnd)),
				FollowupDate:   wireNullable(wireDate(event.FollowupDate)),
				Stage:          api.MedicalEventResponseStage(event.Stage), CreatedAt: event.CreatedAt.Time,
			},
			GuidedContext: wireNullable(guided), ClinicalFacts: mapRows(facts, comparisonFact), Coverages: items,
		}, nil
	})
}

func comparisonGuided(ctx context.Context, q *db.Queries, eventID uuid.UUID) (*api.GuidedContextResponse, error) {
	r, err := q.GetEventGuidedContext(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var requirements map[string]any
	if err := json.Unmarshal(r.DomainRequirementsJson, &requirements); err != nil {
		return nil, err
	}
	if requirements == nil {
		requirements = map[string]any{}
	}
	if r.BodySystems == nil {
		r.BodySystems = []string{}
	}
	return &api.GuidedContextResponse{
		Id: r.ID, MedicalEventId: r.MedicalEventID, BodySystems: r.BodySystems,
		CauseType: api.GuidedContextResponseCauseType(r.CauseType), CareSetting: api.GuidedContextResponseCareSetting(r.CareSetting),
		LocationType: api.GuidedContextResponseLocationType(r.LocationType), NhiStatus: api.GuidedContextResponseNhiStatus(r.NhiStatus),
		DomainRequirementsJson: requirements, UpdatedAt: r.UpdatedAt.Time,
	}, nil
}

func comparisonFact(r db.ListClinicalFactsRow) api.ClinicalFactResponse {
	return api.ClinicalFactResponse{
		Id: r.ID, MedicalEventId: r.MedicalEventID, Description: r.Description,
		FactStage: api.ClinicalFactResponseFactStage(r.FactStage), FactType: api.ClinicalFactResponseFactType(r.FactType),
		CareSetting: api.ClinicalFactResponseCareSetting(r.CareSetting), SourceType: api.ClinicalFactResponseSourceType(r.SourceType),
		EventStartDate: wireNullable(wireDate(r.EventStartDate)), EventEndDate: wireNullable(wireDate(r.EventEndDate)),
		RawDateText: wireNullable(r.RawDateText), DateAmbiguous: r.DateAmbiguous,
		StandardCodeOptional: wireNullable(r.StandardCodeOptional), CreatedAt: r.CreatedAt.Time,
	}
}

func comparisonCoverages(ctx context.Context, q *db.Queries, event db.GetMedicalEventRow, systems []string) ([]api.ComparisonCoverageItem, error) {
	rows, err := q.ListComparisonCoverages(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]api.ComparisonCoverageItem, len(rows))
	if len(rows) == 0 {
		return items, nil
	}
	notes, err := q.ListEventClauseNotes(ctx, event.ID)
	if err != nil {
		return nil, err
	}
	byCoverage := make(map[uuid.UUID]*api.EventClauseNoteResponse, len(notes))
	for _, n := range notes {
		byCoverage[n.CoverageID] = &api.EventClauseNoteResponse{
			Id: n.ID, MedicalEventId: n.MedicalEventID, CoverageId: n.CoverageID,
			Reviewed: n.Reviewed, PersonalMemo: n.PersonalMemo, Version: int(n.Version), UpdatedAt: n.UpdatedAt.Time,
		}
	}
	periods := make(map[uuid.UUID][]db.ListComparisonCoveragePeriodsRow)
	if event.EventDateStart.Valid {
		ids := mapRows(rows, func(r db.ListComparisonCoveragesRow) uuid.UUID { return r.ID })
		all, err := q.ListComparisonCoveragePeriods(ctx, ids)
		if err != nil {
			return nil, err
		}
		for _, p := range all {
			periods[p.CoverageID] = append(periods[p.CoverageID], p)
		}
	}
	clauses, err := comparisonClauses(ctx, q, rows, systems)
	if err != nil {
		return nil, err
	}
	for i, r := range rows {
		clause := clauses[r.ClauseVersionID]
		if clause.excerpts == nil {
			clause.excerpts = []api.ClauseSectionResponse{}
		}
		items[i] = api.ComparisonCoverageItem{
			Coverage: comparisonCoverage(r), InsurerName: r.InsurerName, PolicyNumberMasked: wireNullable(r.PolicyNumberMasked),
			ClauseVersion: wireNullable(clause.version), Excerpts: clause.excerpts, Note: wireNullable(byCoverage[r.ID]),
			EffectiveAtEventNotice: wireNullable(comparisonNotice(event.EventDateStart, r, periods[r.ID])),
		}
	}
	return items, nil
}

func comparisonCoverage(r db.ListComparisonCoveragesRow) api.CoverageResponse {
	return api.CoverageResponse{
		Id: r.ID, PolicyId: r.PolicyID, ClauseVersionId: wireNullable(wireUUID(r.ClauseVersionID)),
		CoverageRole: api.CoverageResponseCoverageRole(r.CoverageRole), DisplayName: r.DisplayName,
		TerritoryCategories: mapRows(r.TerritoryCategories, func(s string) api.CoverageResponseTerritoryCategories {
			return api.CoverageResponseTerritoryCategories(s)
		}),
		EffectiveDate: *wireDate(r.EffectiveDate), TerminatedDate: wireNullable(wireDate(r.TerminatedDate)),
		SumInsuredNote: wireNullable(r.SumInsuredNote), EndorsementNote: wireNullable(r.EndorsementNote),
		Status: api.CoverageResponseStatus(r.Status), ClauseReadiness: api.CoverageResponseClauseReadiness(r.ClauseReadiness),
		CreatedAt: r.CreatedAt.Time,
	}
}

type comparisonClause struct {
	version  *api.ClauseVersionResponse
	excerpts []api.ClauseSectionResponse
}

func comparisonClauses(ctx context.Context, q *db.Queries, rows []db.ListComparisonCoveragesRow, systems []string) (map[pgtype.UUID]comparisonClause, error) {
	clauses := make(map[pgtype.UUID]comparisonClause)
	var ids []uuid.UUID
	for _, row := range rows {
		id := row.ClauseVersionID
		if _, seen := clauses[id]; id.Valid && !seen {
			clauses[id] = comparisonClause{}
			ids = append(ids, id.Bytes)
		}
	}
	if len(ids) == 0 {
		return clauses, nil
	}
	versions, err := q.ListComparisonClauseVersions(ctx, ids)
	if err != nil || len(versions) == 0 {
		return clauses, err
	}
	ids = ids[:0]
	for _, r := range versions {
		var warnings []any
		if err := json.Unmarshal(r.ParseWarningsJson, &warnings); err != nil {
			return nil, err
		}
		if warnings == nil {
			warnings = []any{}
		}
		clauses[dbUUID(&r.ID)] = comparisonClause{version: &api.ClauseVersionResponse{
			Id: r.ID, Visibility: api.ClauseVersionResponseVisibility(r.Visibility), InsurerName: r.InsurerName,
			ProductName: r.ProductName, ProductCode: wireNullable(r.ProductCode), ApprovalDocNo: wireNullable(r.ApprovalDocNo),
			SourceType: api.ClauseVersionResponseSourceType(r.SourceType), SourceUrl: wireNullable(r.SourceUrl),
			SourceUrlIsOfficial: r.SourceUrlIsOfficial, FileSha256: wireNullable(r.FileSha256),
			TotalPages: wireNullable(comparisonInt(r.TotalPages)), CurrentRevision: int(r.CurrentRevision),
			ReadinessStatus: api.ClauseVersionResponseReadinessStatus(r.ReadinessStatus), ParseWarningsJson: warnings, CreatedAt: r.CreatedAt.Time,
		}}
		ids = append(ids, r.ID)
	}
	sections, err := q.ListComparisonClauseSections(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, r := range sections {
		id := dbUUID(&r.ClauseVersionID)
		clause := clauses[id]
		if r.BodySystemTags == nil {
			r.BodySystemTags = []string{}
		}
		clause.excerpts = append(clause.excerpts, api.ClauseSectionResponse{
			Id: r.ID, ClauseVersionId: r.ClauseVersionID, Revision: int(r.Revision), Visibility: api.ClauseSectionResponseVisibility(r.Visibility),
			SectionNo: wireNullable(r.SectionNo), SectionType: api.ClauseSectionResponseSectionType(r.SectionType), BodySystemTags: r.BodySystemTags,
			PageStart: wireNullable(comparisonInt(r.PageStart)), PageEnd: wireNullable(comparisonInt(r.PageEnd)), VerbatimText: r.VerbatimText,
		})
		clauses[id] = clause
	}
	if len(systems) > 0 {
		for id, clause := range clauses {
			clause.excerpts = comparisonFocus(clause.excerpts, systems)
			clauses[id] = clause
		}
	}
	return clauses, nil
}

func comparisonInt(value *int32) *int {
	if value == nil {
		return nil
	}
	n := int(*value)
	return &n
}

// Compact each clause once, retaining the original order and all sections if none match.
func comparisonFocus(all []api.ClauseSectionResponse, systems []string) []api.ClauseSectionResponse {
	focused := all[:0]
	for _, section := range all {
		if slices.Contains(comparisonData.AlwaysInclude, string(section.SectionType)) || slices.ContainsFunc(section.BodySystemTags, func(tag string) bool {
			return slices.Contains(systems, tag)
		}) {
			focused = append(focused, section)
		}
	}
	if len(focused) == 0 {
		return all
	}
	return focused
}

func comparisonNotice(event pgtype.Date, r db.ListComparisonCoveragesRow, periods []db.ListComparisonCoveragePeriodsRow) *string {
	notices := comparisonData.Notices
	status := api.CoverageResponseStatus(r.Status)
	if event.Valid {
		if event.Time.Before(r.EffectiveDate.Time) {
			return notices["before_effective_date"]
		}
		for _, p := range periods {
			if api.CoveragePeriodResponsePeriodType(p.PeriodType) == api.CoveragePeriodResponsePeriodTypeSuspended &&
				!event.Time.Before(p.PeriodStart.Time) && (!p.PeriodEnd.Valid || !event.Time.After(p.PeriodEnd.Time)) {
				return notices["suspended_at_event"]
			}
		}
	}
	switch status {
	case api.CoverageResponseStatusLapsed:
		return notices["lapsed"]
	case api.CoverageResponseStatusTerminated:
		switch {
		case !event.Valid:
			return notices["terminated_without_event_date"]
		case !r.TerminatedDate.Valid:
			return notices["terminated_without_termination_date"]
		case !r.TerminatedDate.Time.Before(event.Time):
			return notices["terminated_on_or_after_event"]
		default:
			return notices["terminated_before_event"]
		}
	}
	return nil
}
