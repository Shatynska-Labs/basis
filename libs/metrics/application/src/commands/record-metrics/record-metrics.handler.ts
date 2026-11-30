import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';

import type { MetricRecord } from '../../metric-record.js';
import { MetricRecordRepository } from '../../ports.js';
import { RecordMetrics } from './record-metrics.command.js';

// Of the records sharing a source record identifier, the one modified last is
// kept, else the last; PostgreSQL refuses an upsert touching one row twice
// (ingest-health-connect-metrics design decision 5).
const collapse = (records: readonly MetricRecord[]): MetricRecord[] => {
  const kept = new Map<string, MetricRecord>();
  for (const record of records) {
    const key = `${record.source}\u0000${record.sourceRecordId}`;
    const held = kept.get(key);
    if (
      held?.sourceModifiedAt &&
      record.sourceModifiedAt &&
      record.sourceModifiedAt < held.sourceModifiedAt
    ) {
      continue;
    }
    kept.delete(key);
    kept.set(key, record);
  }
  return [...kept.values()];
};

@CommandHandler(RecordMetrics)
export class RecordMetricsHandler implements ICommandHandler<RecordMetrics> {
  constructor(private readonly records: MetricRecordRepository) {}

  async execute({ userId, records }: RecordMetrics): Promise<void> {
    await this.records.upsert(userId, collapse(records));
  }
}
