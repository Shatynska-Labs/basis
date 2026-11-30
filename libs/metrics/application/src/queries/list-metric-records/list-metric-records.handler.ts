import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import type { StoredMetricRecord } from '../../metric-record.js';
import { MetricRecordReader } from '../../ports.js';
import { ListMetricRecords } from './list-metric-records.query.js';

@QueryHandler(ListMetricRecords)
export class ListMetricRecordsHandler implements IQueryHandler<ListMetricRecords> {
  constructor(private readonly records: MetricRecordReader) {}

  execute({
    userId,
    from,
    to,
  }: ListMetricRecords): Promise<StoredMetricRecord[]> {
    return this.records.recordsOf(userId, from, to);
  }
}
