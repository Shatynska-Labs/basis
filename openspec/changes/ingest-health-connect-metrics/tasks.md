## 1. Contracts

- [x] 1.1 Add `HealthConnectRecordsRequest` and its element schemas to `libs/metrics/contracts` (design decision 2)
- [x] 1.2 Add `MetricRecordsQuery` (bounded interval) and `MetricRecordsResponse` (design decision 6)

## 2. Application

- [x] 2.1 Add `MetricRecord`, `MetricType`, the write port `MetricRecordRepository` and the read port `MetricRecordReader`
- [x] 2.2 Add the command `RecordMetrics` and its handler, collapsing duplicates within a request by latest modification time, else last (design decision 5)
- [x] 2.3 Add the query `ListMetricRecords` and its handler
- [x] 2.4 Export both and add their handlers to `METRICS_HANDLERS`

## 3. Health Connect translation

- [x] 3.1 Add the pure translation in `libs/metrics/infrastructure/src/driving/health-connect/translate.ts`: steps daily totals, heart-rate samples, workouts with their type mapping, sleep's asleep seconds, and the `metrics.invalid-health-connect-record` failure (design decision 3)
- [x] 3.2 Test it against `tools/health-connect-fixtures/recorded/reference-device.json`

## 4. Infrastructure and migration

- [x] 4.1 Add `metricRecords` to `libs/metrics/infrastructure/src/driven/schema.ts` (design decision 4)
- [x] 4.2 Add `DrizzleMetricRecordRepository` (chunked upsert in one transaction, guarded by modification time; `MetricRecordsNotStored`) and `DrizzleMetricRecordReader` (design decisions 5, 8)
- [x] 4.3 Add `HealthConnectRecordsController` (refusing a translation failure with `ProblemException`, logging nothing of the request) (`POST /health-connect/records`, `204`) and `MetricRecordsController` (`GET /metrics/records`), and bind the ports and controllers in `MetricsModule`
- [x] 4.4 Apply the 10 MB parser to `POST /health-connect/records` in `apps/api/src/http/body-parsers.ts` (design decision 7)
- [x] 4.5 Generate the migration with `pnpm nx run api:db-generate` and check it creates only `metrics.metric_records`

## 5. Documentation

- [x] 5.1 `docs/product/04-domain-model.md` §1: the `heart_rate` metric, and `hr_zone_minutes` derived from it on read
- [x] 5.2 `apps/api/README.md` and the `libs/metrics/*/README.md` files: the routes, the table and the translation

## 6. Verification

- [x] 6.1 `pnpm nx affected -t lint typecheck test build`, `pnpm nx affected -t integration`, `pnpm nx e2e api-e2e`, `pnpm format:check`, `openspec validate --all --strict`
