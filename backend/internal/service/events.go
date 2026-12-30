package service

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"github.com/iskWang/baodanmap/backend/internal/api"
	"github.com/iskWang/baodanmap/backend/internal/store"
	"github.com/iskWang/baodanmap/backend/internal/store/db"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

var eventMessages = readData[map[string]string]("events.json")

func eventResponse(row db.GetMedicalEventRow) api.MedicalEventResponse {
	return api.MedicalEventResponse{
		Id: row.ID, Title: row.Title, KeywordQuery: wireNullable(row.KeywordQuery),
		EventDateStart: wireNullable(wireDate(row.EventDateStart)),
		EventDateEnd:   wireNullable(wireDate(row.EventDateEnd)),
		FollowupDate:   wireNullable(wireDate(row.FollowupDate)),
		Stage:          api.MedicalEventResponseStage(row.Stage), CreatedAt: row.CreatedAt.Time,
	}
}

func eventLive(ctx context.Context, q *db.Queries, id uuid.UUID) (db.GetMedicalEventRow, error) {
	row, err := q.GetMedicalEvent(ctx, id)
	return row, notFound(err, eventMessages["eventMissing"])
}

func eventDatesInvalid(start, end pgtype.Date) bool {
	return start.Valid && end.Valid && end.Time.Before(start.Time)
}

func (s *Service) ListMedicalEvents(ctx context.Context, owner uuid.UUID) ([]api.MedicalEventResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) ([]api.MedicalEventResponse, error) {
		rows, err := q.ListMedicalEvents(ctx)
		if err != nil {
			return nil, err
		}
		return mapRows(rows, func(row db.ListMedicalEventsRow) api.MedicalEventResponse {
			return eventResponse(db.GetMedicalEventRow(row))
		}), nil
	})
}

func (s *Service) GetMedicalEvent(ctx context.Context, owner, id uuid.UUID) (api.MedicalEventResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.MedicalEventResponse, error) {
		row, err := eventLive(ctx, q, id)
		if err != nil {
			return api.MedicalEventResponse{}, err
		}
		return eventResponse(row), nil
	})
}

func (s *Service) CreateMedicalEvent(ctx context.Context, owner uuid.UUID, in api.MedicalEventCreate) (api.MedicalEventResponse, error) {
	start, end := dbDate(nullableValue(in.EventDateStart)), dbDate(nullableValue(in.EventDateEnd))
	if eventDatesInvalid(start, end) {
		return api.MedicalEventResponse{}, problem(http.StatusUnprocessableEntity, eventMessages["eventDates"])
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.MedicalEventResponse, error) {
		row, err := q.CreateMedicalEvent(ctx, db.CreateMedicalEventParams{
			OwnerID: owner, Title: strings.TrimSpace(in.Title), KeywordQuery: nullableValue(in.KeywordQuery),
			EventDateStart: start, EventDateEnd: end, FollowupDate: dbDate(nullableValue(in.FollowupDate)),
			Stage: string(defaultValue(in.Stage, api.MedicalEventCreateStagePostTreatment)),
		})
		if err != nil {
			return api.MedicalEventResponse{}, err
		}
		return eventResponse(db.GetMedicalEventRow(row)), nil
	})
}

func eventPatch(id uuid.UUID, in api.MedicalEventUpdate) db.UpdateMedicalEventParams {
	title := nullableValue(in.Title)
	if title != nil {
		*title = strings.TrimSpace(*title)
	}
	return db.UpdateMedicalEventParams{
		EventID: id, Title: title, Stage: stringValue(nullableValue(in.Stage)),
		ApplyKeywordQuery: in.KeywordQuery.IsSpecified(), KeywordQuery: nullableValue(in.KeywordQuery),
		ApplyEventDateStart: in.EventDateStart.IsSpecified(), EventDateStart: dbDate(nullableValue(in.EventDateStart)),
		ApplyEventDateEnd: in.EventDateEnd.IsSpecified(), EventDateEnd: dbDate(nullableValue(in.EventDateEnd)),
		ApplyFollowupDate: in.FollowupDate.IsSpecified(), FollowupDate: dbDate(nullableValue(in.FollowupDate)),
	}
}

func (s *Service) UpdateMedicalEvent(ctx context.Context, owner, id uuid.UUID, in api.MedicalEventUpdate) (api.MedicalEventResponse, error) {
	patch := eventPatch(id, in)
	if eventDatesInvalid(patch.EventDateStart, patch.EventDateEnd) {
		return api.MedicalEventResponse{}, problem(http.StatusUnprocessableEntity, eventMessages["eventDates"])
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.MedicalEventResponse, error) {
		current, err := eventLive(ctx, q, id)
		if err != nil {
			return api.MedicalEventResponse{}, err
		}
		start, end := current.EventDateStart, current.EventDateEnd
		if patch.ApplyEventDateStart {
			start = patch.EventDateStart
		}
		if patch.ApplyEventDateEnd {
			end = patch.EventDateEnd
		}
		if eventDatesInvalid(start, end) {
			return api.MedicalEventResponse{}, problem(http.StatusUnprocessableEntity, eventMessages["eventDates"])
		}
		row, err := q.UpdateMedicalEvent(ctx, patch)
		if err != nil {
			return api.MedicalEventResponse{}, notFound(err, eventMessages["eventMissing"])
		}
		return eventResponse(db.GetMedicalEventRow(row)), nil
	})
}

func (s *Service) DeleteMedicalEvent(ctx context.Context, owner, id uuid.UUID) error {
	_, err := tenant(ctx, s, owner, func(q *db.Queries) (struct{}, error) {
		if err := store.OwnerWriteLock(ctx, q, owner); err != nil {
			return struct{}{}, err
		}
		// Keep the parent locked and live until the child guards have accepted all scrubs.
		if _, err := q.LockMedicalEventForDeletion(ctx, id); err != nil {
			return struct{}{}, notFound(err, eventMessages["eventMissing"])
		}
		if err := q.ScrubEventGuidedContext(ctx, id); err != nil {
			return struct{}{}, err
		}
		notes, err := q.ListEventNotesForScrub(ctx, id)
		if err != nil {
			return struct{}{}, err
		}
		for _, note := range notes {
			_, err := q.UpdateEventClauseNote(ctx, db.UpdateEventClauseNoteParams{
				OwnerID: owner, EventID: id, CoverageID: note.CoverageID, ExpectedVersion: note.Version,
				Reviewed: false, PersonalMemo: "",
			})
			if errors.Is(err, pgx.ErrNoRows) {
				return struct{}{}, problem(http.StatusConflict, eventMessages["deleteConflict"])
			}
			if err != nil {
				return struct{}{}, err
			}
		}
		if err := q.SoftDeleteEventClinicalFacts(ctx, id); err != nil {
			return struct{}{}, err
		}
		return struct{}{}, q.SoftDeleteMedicalEvent(ctx, id)
	})
	return err
}

func eventContextResponse(row db.GetEventGuidedContextRow) (api.GuidedContextResponse, error) {
	var requirements map[string]any
	if err := json.Unmarshal(row.DomainRequirementsJson, &requirements); err != nil {
		return api.GuidedContextResponse{}, err
	}
	return api.GuidedContextResponse{
		Id: row.ID, MedicalEventId: row.MedicalEventID, BodySystems: row.BodySystems,
		CauseType:              api.GuidedContextResponseCauseType(row.CauseType),
		CareSetting:            api.GuidedContextResponseCareSetting(row.CareSetting),
		LocationType:           api.GuidedContextResponseLocationType(row.LocationType),
		NhiStatus:              api.GuidedContextResponseNhiStatus(row.NhiStatus),
		DomainRequirementsJson: requirements, UpdatedAt: row.UpdatedAt.Time,
	}, nil
}

func (s *Service) GetGuidedContext(ctx context.Context, owner, id uuid.UUID) (api.GuidedContextResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.GuidedContextResponse, error) {
		if _, err := eventLive(ctx, q, id); err != nil {
			return api.GuidedContextResponse{}, err
		}
		row, err := q.GetEventGuidedContext(ctx, id)
		if err != nil {
			return api.GuidedContextResponse{}, notFound(err, eventMessages["contextMissing"])
		}
		return eventContextResponse(row)
	})
}

func eventBodySystems(input []string) []string {
	out := make([]string, 0, len(input))
	seen := make(map[string]bool, len(input))
	for _, system := range input {
		system = strings.TrimSpace(system)
		if system != "" && !seen[system] {
			seen[system] = true
			out = append(out, system)
		}
	}
	return out
}

func (s *Service) UpsertGuidedContext(ctx context.Context, owner, id uuid.UUID, in api.GuidedContextUpsert) (api.GuidedContextResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.GuidedContextResponse, error) {
		if _, err := eventLive(ctx, q, id); err != nil {
			return api.GuidedContextResponse{}, err
		}
		requirements, err := json.Marshal(defaultValue(in.DomainRequirementsJson, map[string]any{}))
		if err != nil {
			return api.GuidedContextResponse{}, err
		}
		row, err := q.UpsertEventGuidedContext(ctx, db.UpsertEventGuidedContextParams{
			OwnerID: owner, EventID: id, DomainRequirementsJson: requirements,
			BodySystems:  eventBodySystems(defaultValue(in.BodySystems, nil)),
			CauseType:    string(defaultValue(in.CauseType, api.GuidedContextUpsertCauseTypeUnknown)),
			CareSetting:  string(defaultValue(in.CareSetting, api.GuidedContextUpsertCareSettingUnknown)),
			LocationType: string(defaultValue(in.LocationType, api.GuidedContextUpsertLocationTypeUnknown)),
			NhiStatus:    string(defaultValue(in.NhiStatus, api.Unknown)),
		})
		if err != nil {
			return api.GuidedContextResponse{}, integrity(err, eventMessages["contextConflict"], eventMessages["contextInvalid"])
		}
		return eventContextResponse(db.GetEventGuidedContextRow(row))
	})
}

func eventFactResponse(row db.ListClinicalFactsRow) api.ClinicalFactResponse {
	return api.ClinicalFactResponse{
		Id: row.ID, MedicalEventId: row.MedicalEventID, CreatedAt: row.CreatedAt.Time,
		FactStage: api.ClinicalFactResponseFactStage(row.FactStage), FactType: api.ClinicalFactResponseFactType(row.FactType),
		CareSetting: api.ClinicalFactResponseCareSetting(row.CareSetting), SourceType: api.ClinicalFactResponseSourceType(row.SourceType),
		EventStartDate: wireNullable(wireDate(row.EventStartDate)), EventEndDate: wireNullable(wireDate(row.EventEndDate)),
		RawDateText: wireNullable(row.RawDateText), DateAmbiguous: row.DateAmbiguous,
		Description: row.Description, StandardCodeOptional: wireNullable(row.StandardCodeOptional),
	}
}

func (s *Service) ListClinicalFacts(ctx context.Context, owner, id uuid.UUID) ([]api.ClinicalFactResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) ([]api.ClinicalFactResponse, error) {
		if _, err := eventLive(ctx, q, id); err != nil {
			return nil, err
		}
		rows, err := q.ListClinicalFacts(ctx, id)
		if err != nil {
			return nil, err
		}
		return mapRows(rows, eventFactResponse), nil
	})
}

func (s *Service) CreateClinicalFact(ctx context.Context, owner, id uuid.UUID, in api.ClinicalFactCreate) (api.ClinicalFactResponse, error) {
	start, end := dbDate(nullableValue(in.EventStartDate)), dbDate(nullableValue(in.EventEndDate))
	if eventDatesInvalid(start, end) {
		return api.ClinicalFactResponse{}, problem(http.StatusUnprocessableEntity, eventMessages["factDates"])
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.ClinicalFactResponse, error) {
		if _, err := eventLive(ctx, q, id); err != nil {
			return api.ClinicalFactResponse{}, err
		}
		row, err := q.CreateClinicalFact(ctx, db.CreateClinicalFactParams{
			OwnerID: owner, EventID: id, FactType: string(in.FactType),
			FactStage:      string(defaultValue(in.FactStage, api.ClinicalFactCreateFactStageDocumented)),
			CareSetting:    string(defaultValue(in.CareSetting, api.ClinicalFactCreateCareSettingUnknown)),
			SourceType:     string(defaultValue(in.SourceType, api.ClinicalFactCreateSourceTypeManual)),
			EventStartDate: start, EventEndDate: end, RawDateText: nullableValue(in.RawDateText),
			DateAmbiguous: defaultValue(in.DateAmbiguous, false), Description: strings.TrimSpace(in.Description),
			StandardCodeOptional: nullableValue(in.StandardCodeOptional),
		})
		if err != nil {
			return api.ClinicalFactResponse{}, integrity(err, eventMessages["factConflict"], eventMessages["factInvalid"])
		}
		return eventFactResponse(db.ListClinicalFactsRow(row)), nil
	})
}

func (s *Service) DeleteClinicalFact(ctx context.Context, owner, id, factID uuid.UUID) error {
	_, err := tenant(ctx, s, owner, func(q *db.Queries) (uuid.UUID, error) {
		if _, err := eventLive(ctx, q, id); err != nil {
			return uuid.Nil, err
		}
		deleted, err := q.SoftDeleteClinicalFact(ctx, db.SoftDeleteClinicalFactParams{EventID: id, FactID: factID})
		return deleted, notFound(err, eventMessages["factMissing"])
	})
	return err
}

func eventNoteResponse(row db.ListEventClauseNotesRow) api.EventClauseNoteResponse {
	return api.EventClauseNoteResponse{
		Id: row.ID, MedicalEventId: row.MedicalEventID, CoverageId: row.CoverageID,
		Reviewed: row.Reviewed, PersonalMemo: row.PersonalMemo, Version: int(row.Version), UpdatedAt: row.UpdatedAt.Time,
	}
}

func (s *Service) ListEventClauseNotes(ctx context.Context, owner, id uuid.UUID) ([]api.EventClauseNoteResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) ([]api.EventClauseNoteResponse, error) {
		if _, err := eventLive(ctx, q, id); err != nil {
			return nil, err
		}
		rows, err := q.ListEventClauseNotes(ctx, id)
		if err != nil {
			return nil, err
		}
		return mapRows(rows, eventNoteResponse), nil
	})
}

func eventLockNoteWrite(ctx context.Context, q *db.Queries, owner, id uuid.UUID) error {
	if err := store.OwnerWriteLock(ctx, q, owner); err != nil {
		return err
	}
	_, err := eventLive(ctx, q, id)
	return err
}

func (s *Service) CreateEventClauseNote(ctx context.Context, owner, id uuid.UUID, in api.EventClauseNoteCreate) (api.EventClauseNoteResponse, error) {
	return tenant(ctx, s, owner, func(q *db.Queries) (api.EventClauseNoteResponse, error) {
		if err := eventLockNoteWrite(ctx, q, owner, id); err != nil {
			return api.EventClauseNoteResponse{}, err
		}
		row, err := q.CreateEventClauseNote(ctx, db.CreateEventClauseNoteParams{
			OwnerID: owner, EventID: id, CoverageID: in.CoverageId,
			Reviewed: defaultValue(in.Reviewed, false), PersonalMemo: defaultValue(in.PersonalMemo, ""),
		})
		if err != nil {
			return api.EventClauseNoteResponse{}, integrity(err, eventMessages["noteDuplicate"], eventMessages["noteInvalid"])
		}
		return eventNoteResponse(db.ListEventClauseNotesRow(row)), nil
	})
}

type eventNoteConflict struct {
	Message        string `json:"message"`
	CurrentVersion int32  `json:"current_version"`
}

func (s *Service) UpdateEventClauseNote(ctx context.Context, owner, id, coverageID uuid.UUID, in api.EventClauseNoteUpdate) (api.EventClauseNoteResponse, error) {
	if in.ExpectedVersion < 1 || in.ExpectedVersion > math.MaxInt32 {
		return api.EventClauseNoteResponse{}, problem(http.StatusUnprocessableEntity, eventMessages["noteConflict"])
	}
	return tenant(ctx, s, owner, func(q *db.Queries) (api.EventClauseNoteResponse, error) {
		if err := eventLockNoteWrite(ctx, q, owner, id); err != nil {
			return api.EventClauseNoteResponse{}, err
		}
		_, err := q.UpdateEventClauseNote(ctx, db.UpdateEventClauseNoteParams{
			OwnerID: owner, EventID: id, CoverageID: coverageID, ExpectedVersion: int32(in.ExpectedVersion),
			Reviewed: in.Reviewed, PersonalMemo: defaultValue(in.PersonalMemo, ""),
		})
		if errors.Is(err, pgx.ErrNoRows) {
			version, err := q.GetEventClauseNoteVersion(ctx, db.GetEventClauseNoteVersionParams{EventID: id, CoverageID: coverageID})
			if err != nil {
				return api.EventClauseNoteResponse{}, notFound(err, eventMessages["noteMissing"])
			}
			return api.EventClauseNoteResponse{}, problem(http.StatusConflict, eventNoteConflict{eventMessages["noteStale"], version})
		}
		if err != nil {
			return api.EventClauseNoteResponse{}, integrity(err, eventMessages["noteConflict"], eventMessages["noteDeleted"])
		}
		row, err := q.GetEventClauseNote(ctx, db.GetEventClauseNoteParams{EventID: id, CoverageID: coverageID})
		if err != nil {
			return api.EventClauseNoteResponse{}, notFound(err, eventMessages["noteMissing"])
		}
		return eventNoteResponse(db.ListEventClauseNotesRow(row)), nil
	})
}
