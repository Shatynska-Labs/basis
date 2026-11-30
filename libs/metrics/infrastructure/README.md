# metrics-infrastructure

`metrics`' adapters (`scope:metrics`, `type:infrastructure`; ADR-0012 §1).

The ingestion (`ingest-health-connect-metrics`):

- `src/driving/health-connect/translate.ts`: the Health Connect anti-corruption layer, a pure translation of the request into metric records, tested against `tools/health-connect-fixtures/recorded/reference-device.json`. A record ending before it starts refuses the request with `metrics.invalid-health-connect-record`.
- `src/driving/`: `HealthConnectRecordsController` (`POST /health-connect/records`) and `MetricRecordsController` (`GET /metrics/records`).
- `src/driven/`: the table `metric_records`, unique by user, source and source record, and its Drizzle repository, one upsert per chunk of 1,000 rows in one transaction, guarded by the source's modification time, and reader. A failed upsert throws `MetricRecordsNotStored` in place of the query's error.

The temporary Health Connect intake (`validate-health-connect-data`), which the ingestion replaces (`retire-the-health-connect-intake` in `docs/backlog/`):

- `src/driven/`: the table `health_connect_deliveries` of the PostgreSQL schema `metrics`, and its Drizzle repository and reader. A failed insert throws `HealthConnectDeliveryNotStored` in place of the query's error, whose message would carry the delivery into the log.
- `src/driving/`: `HealthConnectDeliveriesController` (`POST /health-connect/deliveries`, `GET /health-connect/deliveries/summary`), behind the global session guard.
- `src/metrics.module.ts`: the composition root, outside both folders, binding the driven adapters to the application's ports.

A driving adapter may not import a driven one (lint; ADR-0012 §1). It is built to `dist/`, because the API imports it at runtime. Its tables reach the API's migration history through `apps/api/src/database/schema.ts`. Tests: the adapters are tested in `apps/api/tests/integration/`, where the migrations are.
