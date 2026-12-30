package service

import (
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/oapi-codegen/nullable"
	"github.com/oapi-codegen/runtime/types"
)

func nullableValue[T any](in nullable.Nullable[T]) *T {
	if value, ok := in[true]; ok {
		return &value
	}
	return nil
}

func wireNullable[T any](in *T) nullable.Nullable[T] {
	if in == nil {
		return nullable.NewNullNullable[T]()
	}
	return nullable.NewNullableWithValue(*in)
}

func defaultValue[T any](in *T, fallback T) T {
	if in != nil {
		return *in
	}
	return fallback
}

func dbDate(in *types.Date) pgtype.Date {
	if in == nil {
		return pgtype.Date{}
	}
	return pgtype.Date{Time: in.Time, Valid: true}
}

func wireDate(in pgtype.Date) *types.Date {
	if !in.Valid {
		return nil
	}
	return &types.Date{Time: in.Time}
}

func dbUUID(in *uuid.UUID) pgtype.UUID {
	if in == nil {
		return pgtype.UUID{}
	}
	return pgtype.UUID{Bytes: *in, Valid: true}
}

func wireUUID(in pgtype.UUID) *uuid.UUID {
	if !in.Valid {
		return nil
	}
	value := uuid.UUID(in.Bytes)
	return &value
}

func stringValue[T ~string](value *T) *string {
	if value == nil {
		return nil
	}
	result := string(*value)
	return &result
}
