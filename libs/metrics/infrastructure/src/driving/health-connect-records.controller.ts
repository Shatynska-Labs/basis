import { RecordMetrics } from '@basis/metrics-application';
import { HealthConnectRecordsRequest } from '@basis/metrics-contracts';
import {
  type AuthenticatedUser,
  CurrentUser,
  problem,
  ProblemException,
} from '@basis/shared-infrastructure';
import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';

import { translateHealthConnectRecords } from './health-connect/translate.js';

// The Health Connect ingestion (ingest-health-connect-metrics design
// decisions 2 and 3): the request is translated here, at the boundary, and
// only metric records reach the application. Nothing of a request is logged
// (decision 8).
@Controller('health-connect/records')
export class HealthConnectRecordsController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post()
  @HttpCode(204)
  async ingest(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: HealthConnectRecordsRequest })
    request: HealthConnectRecordsRequest,
  ): Promise<void> {
    const translated = translateHealthConnectRecords(request);
    if (translated.isFailure()) {
      const { code, detail } = translated.value;
      throw new ProblemException(problem(400, { code, detail }));
    }
    await this.commandBus.execute(
      new RecordMetrics(user.userId, translated.value),
    );
  }
}
