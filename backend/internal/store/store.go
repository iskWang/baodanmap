package store

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	pgxvec "github.com/pgvector/pgvector-go/pgx"

	"github.com/iskWang/baodanmap/backend/internal/store/db"
)

// RegisterTypes is the pool's AfterConnect hook, run once per physical connection.
func RegisterTypes(ctx context.Context, conn *pgx.Conn) error {
	return pgxvec.RegisterTypes(ctx, conn)
}

type Store struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

// Tenant accepts only the verified subject. A missing owner must never select Demo.
func (s *Store) Tenant(ctx context.Context, owner uuid.UUID, do func(*db.Queries) error) error {
	if owner == uuid.Nil {
		return errors.New("missing tenant owner")
	}
	return s.transact(ctx, pgx.ReadWrite, owner, do)
}

func (s *Store) Demo(ctx context.Context, do func(*db.Queries) error) error {
	return s.transact(ctx, pgx.ReadOnly, uuid.Nil, do)
}

func (s *Store) transact(ctx context.Context, mode pgx.TxAccessMode, owner uuid.UUID, do func(*db.Queries) error) error {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{AccessMode: mode})
	if err != nil {
		return err
	}
	defer func() {
		if tx == nil {
			return
		}
		// Cancellation and panics must still end the transaction. pgxpool discards
		// the connection if rollback fails to restore the idle state.
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(cleanup)
	}()

	q := db.New(tx)
	if mode == pgx.ReadOnly {
		err = q.SetDemoSession(ctx)
	} else {
		err = q.SetTenantSession(ctx, owner.String())
	}
	if err != nil {
		return err
	}
	if err := do(q); err != nil {
		return err
	}
	err = tx.Commit(ctx)
	tx = nil // pgxpool releases the connection on both success and commit failure.
	return err
}

// OwnerWriteLock serializes cross-table deletes and note writes until transaction end.
func OwnerWriteLock(ctx context.Context, q *db.Queries, owner uuid.UUID) error {
	return q.AcquireOwnerWriteLock(ctx, owner.String())
}
