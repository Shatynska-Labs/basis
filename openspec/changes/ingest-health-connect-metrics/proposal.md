## Why

Device data has to reach the server through Basis's own client and an idempotent ingestion before the calibration period can start (`docs/product/05-roadmap.md` Phase 1 outcome). Today `metrics` holds only Phase 0's temporary intake, which stores HC Webhook deliveries as received, without translating, deduplicating or merging them. The ingestion that replaces it translates Health Connect's records into normalized, source-agnostic metrics in a driving anti-corruption layer (`docs/product/04-domain-model.md` §1, ADR-0001, ADR-0012 §1), and is what `sync-health-connect-from-the-mobile-app` sends to. Its contract is designed from the records `read-health-connect-on-the-device` read on the reference device (ADR-0001, Device read findings; `reach-the-calibration-period` decision 5). This change is step 5 of `reach-the-calibration-period`.

## What Changes

- **`POST /health-connect/records`**: a signed-in caller sends Health Connect data in the shapes `react-native-health-connect` 4.1.3 returns: step daily totals, heart-rate records, exercise sessions and sleep sessions. The driving adapter translates them into metric records; nothing of Health Connect's format reaches `application`. It accepts bodies up to 10 MB, as the intake does.
- **Idempotent by source record**: each metric record is keyed by user, source and the source's record identifier. Sending a record again replaces it rather than adding one; a resend older than what is stored (by Health Connect's `lastModifiedTime`) changes nothing.
- **Steps come from Health Connect's daily totals**, never from summing step records, since the phone and Samsung Health count the same steps (ADR-0001). One `steps` record per local day, replaced as the day's total grows.
- **Heart rate is stored as samples** (operator's decision), as a new raw metric `heart_rate`; `hr_zone_minutes` is computed from samples and the profile's zones when read, so a changed maximum heart rate or late samples need no recomputation. That read is built when `habits` first needs it.
- **Exercise sessions become `workout`** records with a normalized type (`walking`, `running`, `strength`, `biking`, `other`) and their duration; **sleep sessions become `sleep`** records whose value counts asleep stages only.
- **`GET /metrics/records?from=&to=`**: the caller's metric records starting in a bounded interval, so the effect can be observed and the mobile client can check what arrived.
- **A new table** `metrics.metric_records`, additive in the API's migration history.
- `docs/product/04-domain-model.md` §1 gains the `heart_rate` metric and says `hr_zone_minutes` is derived from it on read.
- **Resting heart rate is not ingested yet** (operator's decision): the reference device wrote none, so its contract cannot be designed from device records (`reach-the-calibration-period` decision 5). `ingest-resting-heart-rate` in `docs/backlog/` adds it once a device is seen writing it.
- The `MetricRecorded` integration event is not published yet (operator's decision): `habits`, its first subscriber, defines it in Phase 2.

## Capabilities

### New Capabilities

- `health-connect-ingestion`: the Health Connect request, its translation into metric records, idempotency and the route's limits.
- `metric-records`: reading the caller's normalized metric records over an interval.

### Modified Capabilities

- `api-persistence`: the tables the migration history creates now include `metrics.metric_records`.
- `health-connect-intake`: the 10 MB body limit is now shared with the ingestion route; every other route keeps 100 kB.

## Impact

- Advances the workstream `reach-the-calibration-period` (step 5, `ingest-health-connect-metrics`); unblocks `retire-the-health-connect-intake`.
- `libs/metrics/contracts`: `HealthConnectRecordsRequest`, `MetricRecordsQuery`, `MetricRecordsResponse`.
- `libs/metrics/application`: `MetricRecord`, command `RecordMetrics`, query `ListMetricRecords`, ports `MetricRecordRepository` and `MetricRecordReader`.
- `libs/metrics/infrastructure`: the `metric_records` table and its adapters; the Health Connect translation and `HealthConnectRecordsController`; `MetricRecordsController`; `MetricsModule` bindings.
- `apps/api`: a new migration; the body parser's 10 MB path; `README.md` gains the routes.
- No new dependency, configuration or delivery change. The temporary intake is left as it is; `retire-the-health-connect-intake` removes it.
- Out of scope: the mobile client and background sync (`sync-health-connect-from-the-mobile-app`), Health Connect deletions and its changes token, computing `hr_zone_minutes` or any day or week, resting heart rate (`ingest-resting-heart-rate`), the `MetricRecorded` event, source status, manual metrics.
