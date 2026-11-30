import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

// metrics' tables, in its own schema (ADR-0011; validate-health-connect-data
// design decision 7). The API's migration history collects them through
// apps/api/src/database/schema.ts. `user_id` references identity's user by
// identifier only, without reaching into identity's schema.

export const metrics = pgSchema('metrics');

/** Temporary: Phase 1's ingestion replaces it (retire-the-health-connect-intake). */
export const healthConnectDeliveries = metrics.table(
  'health_connect_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    payload: jsonb('payload').notNull(),
  },
  (table) => [index().on(table.userId, table.receivedAt)],
);

/**
 * Normalized metric records (docs/product/04-domain-model.md §1;
 * ingest-health-connect-metrics design decision 4), one per user, source and
 * source record.
 */
export const metricRecords = metrics.table(
  'metric_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    metric: text('metric').notNull(),
    start: timestamp('start', { withTimezone: true }).notNull(),
    end: timestamp('end', { withTimezone: true }),
    startOffsetSeconds: integer('start_offset_seconds'),
    endOffsetSeconds: integer('end_offset_seconds'),
    value: doublePrecision('value'),
    payload: jsonb('payload'),
    source: text('source').notNull(),
    sourceRecordId: text('source_record_id').notNull(),
    sourceModifiedAt: timestamp('source_modified_at', { withTimezone: true }),
    recordedAt: timestamp('recorded_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique().on(table.userId, table.source, table.sourceRecordId),
    index().on(table.userId, table.metric, table.start),
  ],
);
