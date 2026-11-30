import {
  HealthConnectDeliveryReader,
  HealthConnectDeliveryRepository,
  METRICS_HANDLERS,
  MetricRecordReader,
  MetricRecordRepository,
} from '@basis/metrics-application';
import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import {
  DrizzleHealthConnectDeliveryReader,
  DrizzleHealthConnectDeliveryRepository,
} from './driven/drizzle-health-connect-deliveries.js';
import {
  DrizzleMetricRecordReader,
  DrizzleMetricRecordRepository,
} from './driven/drizzle-metric-records.js';
import { HealthConnectDeliveriesController } from './driving/health-connect-deliveries.controller.js';
import { HealthConnectRecordsController } from './driving/health-connect-records.controller.js';
import { MetricRecordsController } from './driving/metric-records.controller.js';

// metrics' composition root, outside driving/ and driven/ (ADR-0012 §1;
// validate-health-connect-data design decision 6). The database comes from
// the shared DATABASE token, which the API provides globally.
@Module({
  imports: [CqrsModule.forRoot()],
  controllers: [
    HealthConnectDeliveriesController,
    HealthConnectRecordsController,
    MetricRecordsController,
  ],
  providers: [
    {
      provide: HealthConnectDeliveryRepository,
      useClass: DrizzleHealthConnectDeliveryRepository,
    },
    {
      provide: HealthConnectDeliveryReader,
      useClass: DrizzleHealthConnectDeliveryReader,
    },
    {
      provide: MetricRecordRepository,
      useClass: DrizzleMetricRecordRepository,
    },
    { provide: MetricRecordReader, useClass: DrizzleMetricRecordReader },
    ...METRICS_HANDLERS,
  ],
})
export class MetricsModule {}
