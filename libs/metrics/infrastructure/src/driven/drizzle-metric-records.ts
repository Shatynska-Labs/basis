import {
  type MetricRecord,
  MetricRecordReader,
  MetricRecordRepository,
  type StoredMetricRecord,
} from '@basis/metrics-application';
import { DATABASE, type Database } from '@basis/shared-infrastructure';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';

import { metricRecords } from './schema.js';

/**
 * Storing a request's records failed. Thrown in place of the query's own
 * error, whose message holds the query's parameters, health data among them,
 * and would reach the log (ingest-health-connect-metrics design decision 8).
 */
export class MetricRecordsNotStored extends Error {
  constructor() {
    super('The metric records could not be stored.');
    this.name = 'MetricRecordsNotStored';
  }
}

// 13 parameters a row keeps a chunk well under PostgreSQL's 65,535
// (design decision 5).
const CHUNK = 1000;

const excluded = (column: string) => sql.raw(`excluded."${column}"`);

@Injectable()
export class DrizzleMetricRecordRepository implements MetricRecordRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async upsert(
    userId: string,
    records: readonly MetricRecord[],
  ): Promise<void> {
    if (records.length === 0) return;
    try {
      await this.db.transaction(async (tx) => {
        for (let at = 0; at < records.length; at += CHUNK) {
          await tx
            .insert(metricRecords)
            .values(
              records
                .slice(at, at + CHUNK)
                .map((record) => ({ userId, ...record })),
            )
            .onConflictDoUpdate({
              target: [
                metricRecords.userId,
                metricRecords.source,
                metricRecords.sourceRecordId,
              ],
              set: {
                metric: excluded('metric'),
                start: excluded('start'),
                end: excluded('end'),
                startOffsetSeconds: excluded('start_offset_seconds'),
                endOffsetSeconds: excluded('end_offset_seconds'),
                value: excluded('value'),
                payload: excluded('payload'),
                sourceModifiedAt: excluded('source_modified_at'),
              },
              // A resend older than what is stored changes nothing; a record
              // without a modification time is always replaced.
              setWhere: sql`${excluded('source_modified_at')} is null
                or ${metricRecords.sourceModifiedAt} is null
                or ${excluded('source_modified_at')} >= ${metricRecords.sourceModifiedAt}`,
            });
        }
      });
    } catch {
      throw new MetricRecordsNotStored();
    }
  }
}

@Injectable()
export class DrizzleMetricRecordReader implements MetricRecordReader {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async recordsOf(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<StoredMetricRecord[]> {
    return this.db
      .select({
        metric: metricRecords.metric,
        start: metricRecords.start,
        end: metricRecords.end,
        value: metricRecords.value,
        payload: metricRecords.payload,
        source: metricRecords.source,
      })
      .from(metricRecords)
      .where(
        and(
          eq(metricRecords.userId, userId),
          gte(metricRecords.start, from),
          lt(metricRecords.start, to),
        ),
      )
      .orderBy(asc(metricRecords.start), asc(metricRecords.metric));
  }
}
