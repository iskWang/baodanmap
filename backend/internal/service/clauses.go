package service

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
	"github.com/iskWang/baodanmap/backend/internal/store/db"
	"github.com/oapi-codegen/nullable"
)

var clauseMessages = readData[map[string]string]("clauses.json")

func clausePageNumber(n *int32) nullable.Nullable[int] {
	if n == nil {
		return nullable.NewNullNullable[int]()
	}
	return nullable.NewNullableWithValue(int(*n))
}

func clauseTotalPages(n nullable.Nullable[int]) (*int32, error) {
	pages, ok := n[true]
	if !ok {
		return nil, nil
	}
	if pages <= 0 || pages > math.MaxInt32 {
		return nil, problem(http.StatusUnprocessableEntity, clauseMessages["invalidPages"])
	}
	value := int32(pages)
	return &value, nil
}

func clauseVersion(row db.GetClauseVersionRow) (api.ClauseVersionResponse, error) {
	var warnings []any
	if len(row.ParseWarningsJson) != 0 {
		if err := json.Unmarshal(row.ParseWarningsJson, &warnings); err != nil {
			return api.ClauseVersionResponse{}, err
		}
	}
	if warnings == nil {
		warnings = []any{}
	}
	return api.ClauseVersionResponse{
		Id: row.ID, Visibility: api.ClauseVersionResponseVisibility(row.Visibility),
		InsurerName: row.InsurerName, ProductName: row.ProductName,
		ProductCode: wireNullable(row.ProductCode), ApprovalDocNo: wireNullable(row.ApprovalDocNo),
		SourceType: api.ClauseVersionResponseSourceType(row.SourceType),
		SourceUrl:  wireNullable(row.SourceUrl), SourceUrlIsOfficial: row.SourceUrlIsOfficial,
		FileSha256: wireNullable(row.FileSha256), TotalPages: clausePageNumber(row.TotalPages),
		CurrentRevision: int(row.CurrentRevision), ReadinessStatus: api.ClauseVersionResponseReadinessStatus(row.ReadinessStatus),
		ParseWarningsJson: warnings, CreatedAt: row.CreatedAt.Time,
	}, nil
}

func clauseVersions[T db.ListClauseVersionsRow | db.ListDemoClauseVersionsRow](rows []T, err error) (api.ClauseVersionListResponse, error) {
	if err != nil {
		return nil, err
	}
	out := make(api.ClauseVersionListResponse, len(rows))
	for i, row := range rows {
		out[i], err = clauseVersion(db.GetClauseVersionRow(row))
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}

func (s *Service) ListClauseVersions(ctx context.Context, owner uuid.UUID) (api.ClauseVersionListResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.ClauseVersionListResponse, error) {
		return clauseVersions(q.ListClauseVersions(ctx))
	})
}

func (s *Service) ListDemoClauseVersions(ctx context.Context) (api.ClauseVersionListResponse, error) {
	return demo(ctx, s, func(q *db.Queries) (api.ClauseVersionListResponse, error) {
		return clauseVersions(q.ListDemoClauseVersions(ctx))
	})
}

func (s *Service) GetClauseVersion(ctx context.Context, owner, id uuid.UUID) (api.ClauseVersionResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.ClauseVersionResponse, error) {
		row, err := q.GetClauseVersion(ctx, id)
		if err != nil {
			return api.ClauseVersionResponse{}, notFound(err, clauseMessages["notFound"])
		}
		return clauseVersion(row)
	})
}

func clauseCreateParams(owner uuid.UUID, in api.ClauseVersionCreate) (db.CreateClauseVersionParams, error) {
	var params db.CreateClauseVersionParams
	url, hash := nullableValue(in.SourceUrl), nullableValue(in.FileSha256)
	official := defaultValue(in.SourceUrlIsOfficial, false)
	status := defaultValue(in.ReadinessStatus, api.ClauseVersionCreateReadinessStatusDraftPendingCheck)
	if strings.TrimSpace(defaultValue(url, "")) == "" {
		if official {
			return params, problem(http.StatusUnprocessableEntity, clauseMessages["officialRequiresURL"])
		}
		if status == api.ClauseVersionCreateReadinessStatusReady && defaultValue(hash, "") == "" {
			return params, problem(http.StatusUnprocessableEntity, clauseMessages["readyRequiresSource"])
		}
	}
	pages, err := clauseTotalPages(in.TotalPages)
	if err != nil {
		return params, err
	}
	warnings, err := json.Marshal(defaultValue(in.ParseWarningsJson, []map[string]any{}))
	if err != nil {
		return params, err
	}
	return db.CreateClauseVersionParams{
		OwnerID: dbUUID(&owner), InsurerName: strings.TrimSpace(in.InsurerName), ProductName: strings.TrimSpace(in.ProductName),
		ProductCode: nullableValue(in.ProductCode), ApprovalDocNo: nullableValue(in.ApprovalDocNo),
		SourceType: string(defaultValue(in.SourceType, api.ClauseVersionCreateSourceTypeUploadedPdf)),
		SourceUrl:  url, SourceUrlIsOfficial: official, FileSha256: hash, TotalPages: pages,
		ReadinessStatus: string(status), ParseWarningsJson: warnings,
	}, nil
}

func (s *Service) CreateClauseVersion(ctx context.Context, owner uuid.UUID, in api.ClauseVersionCreate) (api.ClauseVersionResponse, error) {
	params, err := clauseCreateParams(owner, in)
	if err != nil {
		return api.ClauseVersionResponse{}, err
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.ClauseVersionResponse, error) {
		row, err := q.CreateClauseVersion(ctx, params)
		if err != nil {
			return api.ClauseVersionResponse{}, integrity(err, clauseMessages["conflict"], clauseMessages["invalidCreate"])
		}
		return clauseVersion(db.GetClauseVersionRow(row))
	})
}

func clauseName(in nullable.Nullable[string]) *string {
	name := nullableValue(in)
	if name != nil {
		*name = strings.TrimSpace(*name)
	}
	return name
}

func clauseUpdateParams(id uuid.UUID, in api.ClauseVersionUpdate) (db.UpdateClauseVersionParams, error) {
	pages, err := clauseTotalPages(in.TotalPages)
	if err != nil {
		return db.UpdateClauseVersionParams{}, err
	}
	var warnings []byte
	if values, ok := in.ParseWarningsJson[true]; ok {
		warnings, err = json.Marshal(values)
		if err != nil {
			return db.UpdateClauseVersionParams{}, err
		}
	}
	// The database validates source constraints against the merged row. Only
	// fields with an Apply flag distinguish clearing a value from omitting it.
	return db.UpdateClauseVersionParams{
		ClauseVersionID: id, InsurerName: clauseName(in.InsurerName), ProductName: clauseName(in.ProductName),
		ApplyProductCode: in.ProductCode.IsSpecified(), ProductCode: nullableValue(in.ProductCode),
		ApplyApprovalDocNo: in.ApprovalDocNo.IsSpecified(), ApprovalDocNo: nullableValue(in.ApprovalDocNo),
		SourceType: stringValue(nullableValue(in.SourceType)), SourceUrlIsOfficial: nullableValue(in.SourceUrlIsOfficial),
		ApplySourceUrl: in.SourceUrl.IsSpecified(), SourceUrl: nullableValue(in.SourceUrl),
		ApplyFileSha256: in.FileSha256.IsSpecified(), FileSha256: nullableValue(in.FileSha256),
		ApplyTotalPages: in.TotalPages.IsSpecified(), TotalPages: pages,
		ReadinessStatus: stringValue(nullableValue(in.ReadinessStatus)), ParseWarningsJson: warnings,
	}, nil
}

func (s *Service) UpdateClauseVersion(ctx context.Context, owner, id uuid.UUID, in api.ClauseVersionUpdate) (api.ClauseVersionResponse, error) {
	params, err := clauseUpdateParams(id, in)
	if err != nil {
		return api.ClauseVersionResponse{}, err
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.ClauseVersionResponse, error) {
		row, err := q.UpdateClauseVersion(ctx, params)
		if err != nil {
			err = notFound(err, clauseMessages["notFound"])
			return api.ClauseVersionResponse{}, integrity(err, clauseMessages["conflict"], clauseMessages["invalidUpdate"])
		}
		return clauseVersion(db.GetClauseVersionRow(row))
	})
}

func (s *Service) DeleteClauseVersion(ctx context.Context, owner, id uuid.UUID) error {
	_, err := tenant(ctx, s, owner, func(q *db.Queries) (uuid.UUID, error) {
		return q.SoftDeleteClauseVersion(ctx, id)
	})
	return notFound(err, clauseMessages["notFound"])
}

func clauseSection[T db.ListClauseSectionsRow | db.ListDemoClauseSectionsRow](in T) api.ClauseSectionResponse {
	row := db.ListClauseSectionsRow(in)
	if row.BodySystemTags == nil {
		row.BodySystemTags = []string{}
	}
	return api.ClauseSectionResponse{
		Id: row.ID, ClauseVersionId: row.ClauseVersionID, Revision: int(row.Revision),
		Visibility: api.ClauseSectionResponseVisibility(row.Visibility), SectionNo: wireNullable(row.SectionNo),
		SectionType: api.ClauseSectionResponseSectionType(row.SectionType), BodySystemTags: row.BodySystemTags,
		PageStart: clausePageNumber(row.PageStart), PageEnd: clausePageNumber(row.PageEnd), VerbatimText: row.VerbatimText,
	}
}

var clauseLikeEscape = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func clauseFilters(id uuid.UUID, in api.ListClauseSectionsParams) db.ListClauseSectionsParams {
	params := db.ListClauseSectionsParams{ClauseVersionID: id, SectionType: stringValue(in.SectionType)}
	if body := strings.TrimSpace(defaultValue(in.BodySystem, "")); body != "" {
		params.BodySystem = &body
	}
	if keyword := strings.TrimSpace(defaultValue(in.Q, "")); keyword != "" {
		pattern := "%" + clauseLikeEscape.Replace(keyword) + "%"
		params.KeywordPattern = &pattern
	}
	return params
}

func (s *Service) ListClauseSections(ctx context.Context, owner, id uuid.UUID, in api.ListClauseSectionsParams) (api.ClauseSectionListResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.ClauseSectionListResponse, error) {
		if _, err := q.GetLiveClauseVersionID(ctx, id); err != nil {
			return nil, notFound(err, clauseMessages["notFound"])
		}
		rows, err := q.ListClauseSections(ctx, clauseFilters(id, in))
		if err != nil {
			return nil, err
		}
		return mapRows(rows, clauseSection[db.ListClauseSectionsRow]), nil
	})
}

func (s *Service) ListDemoClauseSections(ctx context.Context, id uuid.UUID) (api.ClauseSectionListResponse, error) {
	return demo(ctx, s, func(q *db.Queries) (api.ClauseSectionListResponse, error) {
		if _, err := q.GetLiveDemoClauseVersionID(ctx, id); err != nil {
			return nil, notFound(err, clauseMessages["demoNotFound"])
		}
		rows, err := q.ListDemoClauseSections(ctx, id)
		if err != nil {
			return nil, err
		}
		return mapRows(rows, clauseSection[db.ListDemoClauseSectionsRow]), nil
	})
}
