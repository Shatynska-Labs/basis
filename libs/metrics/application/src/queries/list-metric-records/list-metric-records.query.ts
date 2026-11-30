import { Query } from '@nestjs/cqrs';

import type { StoredMetricRecord } from '../../metric-record.js';

export class ListMetricRecords extends Query<StoredMetricRecord[]> {
  constructor(
    readonly userId: string,
    readonly from: Date,
    readonly to: Date,
  ) {
    super();
  }
}
