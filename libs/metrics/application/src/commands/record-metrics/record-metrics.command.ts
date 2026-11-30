import { Command } from '@nestjs/cqrs';

import type { MetricRecord } from '../../metric-record.js';

export class RecordMetrics extends Command<void> {
  constructor(
    readonly userId: string,
    readonly records: readonly MetricRecord[],
  ) {
    super();
  }
}
