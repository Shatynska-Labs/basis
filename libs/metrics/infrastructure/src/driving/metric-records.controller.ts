import { ListMetricRecords } from '@basis/metrics-application';
import {
  MetricRecordsQuery,
  type MetricRecordsResponse,
} from '@basis/metrics-contracts';
import {
  type AuthenticatedUser,
  CurrentUser,
} from '@basis/shared-infrastructure';
import { Controller, Get, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';

// The caller's metric records over a bounded interval
// (ingest-health-connect-metrics design decision 6), instants in UTC.
@Controller('metrics/records')
export class MetricRecordsController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: MetricRecordsQuery }) query: MetricRecordsQuery,
  ): Promise<MetricRecordsResponse> {
    const records = await this.queryBus.execute(
      new ListMetricRecords(
        user.userId,
        new Date(query.from),
        new Date(query.to),
      ),
    );
    return {
      records: records.map((record) => ({
        metric: record.metric,
        start: record.start.toISOString(),
        end: record.end?.toISOString() ?? null,
        value: record.value,
        payload: record.payload,
        source: record.source,
      })),
    };
  }
}
