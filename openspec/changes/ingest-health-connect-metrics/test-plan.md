# Test plan: ingest-health-connect-metrics

`change-test-writer` derived these tests from the delta specs approved and committed at `ec2c506`, before any implementation existed. The delta specs are `specs/health-connect-ingestion/spec.md` (ADDED), `specs/metric-records/spec.md` (ADDED), `specs/api-persistence/spec.md` (MODIFIED) and `specs/health-connect-intake/spec.md` (MODIFIED). The OpenSpec schema does not know about this file, so `openspec instructions apply` does not list it and it has to be read on purpose. If the change's specs are revised, replace this file as a whole rather than merging into it.

No implementation source was read. The tests come from these sources only:

- the change's artifacts;
- the specifications under `openspec/specs/`;
- `AGENTS.md` and `docs/adr/0012-context-structure.md`;
- the archived `add-identity-profile` test plan;
- the shared test arrangement `libs/shared/testing`;
- existing spec files within the test-path globs;
- the recorded fixture `tools/health-connect-fixtures/recorded/reference-device.json`. The dispatch named it as the translation's test data, and it was read as data only.

Every new test file is additive. No existing test was edited, deleted or disabled.

## Test files written

All seven are uncommitted in the working tree.

| Key | File                                                                       | Runner selection                                                                                | Level                                    |
| --- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------- |
| C   | `libs/metrics/contracts/src/health-connect-records-request.spec.ts`        | `pnpm nx run metrics-contracts:test -- src/health-connect-records-request.spec.ts`              | unit (contract)                          |
| Q   | `libs/metrics/contracts/src/metric-records-query.spec.ts`                  | `pnpm nx run metrics-contracts:test -- src/metric-records-query.spec.ts`                        | unit (contract)                          |
| A   | `libs/metrics/application/src/record-metrics.spec.ts`                      | `pnpm nx run metrics-application:test -- src/record-metrics.spec.ts`                            | unit (handler, in-memory fake)           |
| T   | `libs/metrics/infrastructure/src/driving/health-connect/translate.spec.ts` | `pnpm nx run metrics-infrastructure:test -- src/driving/health-connect/translate.spec.ts`       | unit (ACL translation, recorded fixture) |
| U   | `apps/api/src/health-connect-ingestion.spec.ts`                            | `pnpm nx run api:test -- src/health-connect-ingestion.spec.ts`                                  | unit (AppModule over HTTP, no database)  |
| I   | `apps/api/tests/integration/health-connect-ingestion.integration.spec.ts`  | `pnpm nx run api:integration -- tests/integration/health-connect-ingestion.integration.spec.ts` | integration (HTTP, real PostgreSQL)      |
| M   | `apps/api/tests/integration/metric-records-migration.integration.spec.ts`  | `pnpm nx run api:integration -- tests/integration/metric-records-migration.integration.spec.ts` | integration (migrated schema)            |

To run a single test, append `-t "<test name substring>"`. For example: `pnpm nx run api:integration -- tests/integration/health-connect-ingestion.integration.spec.ts -t "a stale resend changes nothing"`. Below, a test is named as `<key> › <test name prefix>`.

## Tests per task

Each of these tests must go from failing to passing, except those listed under "Passing at authoring".

- **1.1 `HealthConnectRecordsRequest`**: C (all).
- **1.2 `MetricRecordsQuery`, `MetricRecordsResponse`**: Q (all). The response's shape is asserted over HTTP in I › `metric-records: …`.
- **2.1 `MetricRecord` and the ports, 2.2 `RecordMetrics`**: A (all).
- **2.3 `ListMetricRecords`, 2.4 exports and `METRICS_HANDLERS`**: these have no unit test. They are observed through I › `metric-records: the caller's metric records can be read over an interval` (all) and through every I test that stores a record.
- **3.1 and 3.2, the translation**: T (all).
- **4.1, 4.5 `metricRecords` and the migration**: M (all).
- **4.2 Drizzle adapters (chunked upsert, one transaction, the modification-time guard, `MetricRecordsNotStored`)**: I › `a request is stored whole or not at all` (both), `a record is stored once per source record` (all), and `a request that fails to be stored leaves no trace…`.
- **4.3 controllers and `MetricsModule`**: I (all) and U (all).
- **4.4 the 10 MB parser**: U › `a valid 2 MB request without a session reaches the guard…`, U › `a request over 10 MB is refused…`, I › `a large request reaches the ingestion…`, and U › `a POST of 2 MB to the read route /metrics/records keeps the 100 kB limit`.
- **5.x documentation**: no tests. These tasks state no behaviour.
- **6.1 verification**: the whole suite, including the obsolete candidate below.

## Scenario accounting

The delta specs hold 41 `#### Scenario:` blocks:

- health-connect-ingestion: 30
- metric-records: 6
- api-persistence: 2
- health-connect-intake: 3

All 41 are covered below and none is uncovered.

### health-connect-ingestion (ADDED)

| #   | Requirement › Scenario                                                           | Tests                                                                                                                                                                 |
| --- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Records are ingested › Elements take the client library's shapes                 | C › `elements take the client library’s shapes…`; I › `elements take the client library’s shapes…`                                                                    |
| 2   | › Records of every type are stored for the caller                                | I › `records of every type are stored for the caller…`                                                                                                                |
| 3   | › An empty request stores nothing                                                | C › `an empty request {} is accepted`; T › `an empty request translates to nothing`; I › `an empty request stores nothing…`                                           |
| 4   | › Records belong to their caller                                                 | I › `records belong to their caller…`                                                                                                                                 |
| 5   | Malformed request refused whole › One malformed element refuses the request      | C › `one malformed element refuses the request…`; I › `one malformed element refuses the request…`                                                                    |
| 6   | › An interval ending before it starts is refused                                 | T › `a sleep session whose endTime is before its startTime…`; I › `an interval ending before it starts is refused…`                                                   |
| 7   | › A negative count is refused                                                    | C › `a negative count is refused…: -1`; I › `a negative count is refused…`                                                                                            |
| 8   | › Records without a session are refused                                          | U › `records without a session are refused…`; I › `records without a session are refused…`                                                                            |
| 9   | Whole or not at all › A large request failing in storage stores nothing          | I › `a large request failing in storage stores nothing…`                                                                                                              |
| 10  | Once per source record › A resend does not duplicate                             | I › `a resend does not duplicate…`                                                                                                                                    |
| 11  | › A modified record replaces the stored one                                      | I › `a modified record replaces the stored one…`                                                                                                                      |
| 12  | › A stale resend changes nothing                                                 | I › `a stale resend changes nothing…`                                                                                                                                 |
| 13  | › A day's step total is replaced as it grows                                     | I › `a day's step total is replaced as it grows…`; A › `of elements with the same identifier and no modification time, the last is kept` (same rule within a request) |
| 14  | › The same identifier for two users is two records                               | I › `the same identifier for two users is two records…`                                                                                                               |
| 15  | Duplicates collapsed › Duplicates within a request are collapsed                 | A › `of two elements with the same identifier, the second with the earlier lastModifiedTime…`; I › `two heart-rate elements with the same metadata.id…`               |
| 16  | Steps from daily totals › A daily total becomes a day's steps                    | T › `a daily total becomes a day’s steps…`; I › `a daily total becomes a day’s steps…`                                                                                |
| 17  | › Step records are ignored                                                       | C › `step records, resting heart rate and other unknown keys do not refuse…`; T › `step records and resting heart rate are ignored…`; I › `step records are ignored…` |
| 18  | Own offsets › A day with a clock change keeps both offsets                       | C › `a daily total on a day with a clock change…`; T › `a day with a clock change keeps both offsets…`; I › `a day with a clock change keeps both offsets…`           |
| 19  | Heart rate as samples › Samples are kept                                         | T › `samples are kept…`; I › `samples are kept…`                                                                                                                      |
| 20  | Workouts › A walk from the reference device                                      | T › `a walk from the reference device…`, `the reference device's walks are workouts of 832, 734 and 1034 seconds…`; I › `a walk from the reference device…`           |
| 21  | › An unknown code is kept as other                                               | T › `exercise type 999 is other…`; I › `an unknown code is kept as other…`                                                                                            |
| 22  | Sleep › Awake time is not counted                                                | T › `awake time is not counted…`; I › `awake time is not counted…`                                                                                                    |
| 23  | › A session without stages counts its length                                     | T › `a session without stages counts its length…`; I › same                                                                                                           |
| 24  | Overlapping/unknown stages › Overlapping and overhanging stages are counted once | T › `overlapping and overhanging stages are counted once…`; I › same                                                                                                  |
| 25  | › An unknown stage code is not asleep                                            | T › `an unknown stage code is not asleep…`; I › same                                                                                                                  |
| 26  | Not logged › A stored request leaves no trace                                    | I › `a stored request leaves no trace…`                                                                                                                               |
| 27  | › A refused request leaves no trace                                              | I › `a refused request leaves no trace…` (two cases: no `exerciseType`; sleep ending before it starts)                                                                |
| 28  | › A request that fails to be stored leaves no trace                              | I › `a request that fails to be stored leaves no trace…`                                                                                                              |
| 29  | 10 MB › A large request reaches the ingestion                                    | I › `a large request reaches the ingestion: a valid 2 MB request is 204`; U › `a valid 2 MB request without a session reaches the guard…`                             |
| 30  | › A request over 10 MB is refused                                                | U › `a request over 10 MB is refused…`                                                                                                                                |

### metric-records (ADDED)

| #   | Requirement › Scenario                                                | Tests                                                                                                      |
| --- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 31  | Read over an interval › Records in the interval are answered in order | I › `records in the interval are answered in order…`; Q › `an interval of a week with offsets is accepted` |
| 32  | › Only the caller's records are answered                              | I › `only the caller's records are answered…`; I › `records belong to their caller…`                       |
| 33  | › Reading needs a session                                             | U › `reading needs a session…`; I › `reading needs a session…`                                             |
| 34  | Bounded › A missing bound is refused                                  | Q › `a missing bound is refused…` (3 cases); I › `a missing bound is refused: 400`                         |
| 35  | › A reversed interval is refused                                      | Q › `a reversed interval is refused…`; I › `a reversed interval is refused: 400`                           |
| 36  | › An interval over 31 days is refused                                 | Q › `an interval over 31 days is refused…`; I › `an interval over 31 days is refused: 400`                 |

### api-persistence (MODIFIED "The migration history starts with a baseline")

| #   | Scenario (as revised)               | Tests                                                                                                                                                                                                                                           |
| --- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 37  | The baseline creates nothing        | M › `the baseline creates nothing: no table in public, and every table outside the migration record is in identity or metrics`. The existing, generic `migration-schemas.integration.spec.ts` › `the baseline creates nothing…` also covers it. |
| 38  | Identity's tables are in its schema | M › `identity's tables are in its schema: … identity.profiles, identity.sessions, identity.users, metrics.health_connect_deliveries and metrics.metric_records`                                                                                 |

### health-connect-intake (MODIFIED "The intake route accepts deliveries up to 10 MB")

The three scenarios read the same as before. The change is in the requirement text: `POST /health-connect/records` is now excluded from "every other route". That exclusion is covered by the ingestion scenarios 29–30 above, and by U › `a POST of 2 MB to the read route /metrics/records keeps the 100 kB limit`.

| #   | Scenario (as revised)                     | Tests                                                                                                                                                                                                        |
| --- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 39  | A large delivery reaches the intake route | I › `a large delivery reaches the intake route: a valid 2 MB delivery is 204` (new). The existing `health-connect-intake.integration.spec.ts` › `a large delivery reaches the intake route…` also covers it. |
| 40  | A delivery over 10 MB is refused          | U › `a delivery over 10 MB is refused…` (new). The existing `apps/api/src/health-connect-intake.spec.ts` and `apps/api-e2e/src/health-connect-intake.spec.ts` also cover it.                                 |
| 41  | Other routes keep their limit             | U › `other routes keep their limit: … POST /auth/google is 413` (new). The same two existing specs also cover it.                                                                                            |

## Assertion classification

**Specified** means the assertion traces to delta-spec text: a scenario, or the requirement text. **Derived** means it was inferred, mostly from `design.md`, and no spec requires it. Every test name carries its classification in parentheses.

The derived assertions are listed below. The implementation step is free to question them. Questioning one is a change to a derived assertion, never a repair.

- C › `unknown keys are stripped from the parsed request`: design decision 2. The spec only says unknown keys are "ignored".
- C › `a count of 0 is accepted`: the inclusive bound of "non-negative".
- C › the fields listed in `a heart-rate record missing %s…`. They are marked specified, because the spec refuses "an element missing a field the translation reads". Which fields those are comes from design decision 2: `metadata.{id, dataOrigin, lastModifiedTime}`, the instants, and `samples`.
- A › `expect(calls).toHaveLength(1)`: one `upsert` per command, from design decision 5.
- T › the offsets 7200/7200 in `every Health Connect record keeps its bounds and its zone offsets` and in `a daily total keeps its offsets`: design decisions 3 and 4. The offsets 7200/10800 in the clock-change test are specified ("the stored record keeps both"). Only the field names come from the design.
- T › the code-to-name pairing in `stage code %i is named %s` and in `each night keeps all its stages…`. The seven names are specified. Pairing each name with a code (0 unknown … 6 rem) comes from design decision 3 and the library's constants.
- T › `a record whose end equals its start is not refused`: "before" is read as strict. Most of the fixture's heart-rate records have equal bounds.
- T › `a heart-rate record`, `an exercise session` and `a step daily total` whose end is before its start are refused with the code. The spec says "an interval record". The code is named only in the sleep-session scenario.
- I › `the same 2,500 records with nothing failing are 204 and all stored`: control for scenario 9.
- I › `a resend with the same lastModifiedTime replaces the stored record`: design decision 5 (`>=`).
- I › `stored.value` being 3600 in the stale-resend test, and `source_modified_at` in the duplicates test.
- I › the control in `records belong to their caller` (A reads the record).
- I › every `application/problem+json` content-type check on a 400 (`api-http-errors`), and every `text not.toContain(MARKER)` on an answer body (design decisions 3 and 8).
- I › all reads of `metrics.metric_records` by column name (design decision 4). The check constraint `test_fail_probe` is arrangement that makes storage fail. It depends on the column `source_record_id`.
- U › `a valid 2 MB request without a session reaches the guard: 401, not 413`: control for the 413, and for design decision 7.
- M › everything under `metrics.metric_records (derived from design decision 4)`: columns, types, nullability, primary key, unique key, index, defaults, and no foreign key. The design marks only `end`, the offsets, `value`, `payload` and `source_modified_at` as nullable. Treating `metric`, `start`, `source`, `source_record_id` and `recorded_at` as `NOT NULL` is inferred by contrast.

**Deliberately untested**, each with its reason:

- A daily total whose instants carry no offset. The design says the client sends offsets, but neither spec nor design says whether the contract refuses a total without one.
- That the problem's `detail` names the record's type and index (design decision 3). Only its not carrying a value is asserted.
- `MetricRecordsNotStored`'s message (design decision 8). The design gives no message text, so the tests assert only an `error` entry and the marker's absence.
- That a request is stored in chunks of 1,000 rows. This is not observable apart from scenario 9, whose failing row is the 2,500th, in the third chunk, so a non-transactional chunked write would leave 2,000 rows behind.
- `ListMetricRecords` at unit level. Against a fake reader, a handler test would assert the fake. The read is covered over HTTP against PostgreSQL.
- An API end-to-end test against the built app. The level rule does not call for one: U observes the parser and guard order on the API's own `AppModule`.
- README and documentation edits (tasks 5.x). They state no behaviour.

## Red at authoring: what each failure establishes

All of these are in the target-absent state, and their assertions have not yet been exercised:

- C, Q: `TypeError: Cannot read properties of undefined (reading 'safeParse')`. The exports are absent, and all 43 tests in the two files fail.
- A: `Cannot find module './commands/record-metrics/record-metrics.command.js'`. The file fails to collect.
- T: `Cannot find module './translate.js'`. The file fails to collect.
- U: `expected 404 to be 401` (×2), because the routes do not exist. Also `expected 413 to be 401` for the 2 MB control, because the 10 MB parser does not yet apply to `/health-connect/records`.
- I: 43 of 44 tests fail. Most get `404 … Cannot POST /health-connect/records` or `Cannot GET /metrics/records`. Two fail on `relation "metrics.metric_records" does not exist`. Two fail on `metrics.metric_records must exist` (the failure probe could not be added). Two get `413` on the 2 MB/2,500-record bodies. Sign-in through the fake verifier succeeded throughout, so the arrangement works.
- M: 7 of 8 tests fail. The table list lacks `metrics.metric_records`, and the column and index queries return `[]`.

**Passing at authoring.** In each of these the behaviour already exists, so a first-run pass is expected:

- U › `a request over 10 MB is refused…`: the 100 kB default already refuses 11 MB. The control `a valid 2 MB request … 401, not 413` is the test that tells the 10 MB parser apart, and it fails today.
- U › the three tests under `health-connect-intake: … (as revised)`: the intake's limit and the 100 kB limit elsewhere already hold. The `/metrics/records` test guards against widening the 10 MB path to a prefix.
- I › `a large delivery reaches the intake route…`: existing intake behaviour.
- M › `the baseline creates nothing…`: generic over the tables present.

M › `carries no foreign key` passed vacuously on its first run, because the table was absent. It was given an existence assertion in this pass and now fails as expected.

Every test executes the behaviour it asserts, so no fixture-driven discriminator is owed. A test that passes after a partial implementation is not evidence of anything until it has been seen to fail.

## Obsolete tests (candidates for human confirmation)

The search was limited to the test-path globs. It looked for two kinds of test:

- tests asserting the table list superseded by the MODIFIED api-persistence delta, which previously read "exactly `identity.users`, `identity.sessions`, `identity.profiles` and `metrics.health_connect_deliveries`";
- tests asserting the superseded intake text, "every other route SHALL keep refusing a JSON body over 100 kB", applied to `POST /health-connect/records`.

1. **Candidate for human confirmation:** `apps/api/tests/integration/identity-profiles-migration.integration.spec.ts` › `api-persistence: the migration history starts with a baseline (as revised by add-identity-profile)` › `identity's tables are in its schema: the tables outside the migration record are exactly identity.profiles, identity.sessions, identity.users and metrics.health_connect_deliveries (specified)`. Selection: `pnpm nx run api:integration -- tests/integration/identity-profiles-migration.integration.spec.ts -t "identity's tables are in its schema"`.
   - **Superseded by:** `specs/api-persistence/spec.md`, MODIFIED "The migration history starts with a baseline", scenario "Identity's tables are in its schema". The revised scenario adds `metrics.metric_records` to the exact list.
   - **Evidence:** its assertion is `expect(await tablesOutsideRecord(url)).toEqual(['identity.profiles', 'identity.sessions', 'identity.users', 'metrics.health_connect_deliveries'])`. That is the superseded exact list, and the test name quotes the superseded scenario. It will fail once task 4.5's migration exists. It was not edited. M asserts the revised list in full. The other tests in that file (`identity.profiles` columns, key and reference) are not superseded.

For the health-connect-intake MODIFIED delta, this search found **no bearing test**. That is different from saying none exists. The search examined every 413 or 100 kB assertion in the globs:

- `apps/api/src/health-connect-intake.spec.ts`, which covers `/auth/google`, `/health-connect/deliveries-elsewhere` and `/health-connect/deliveries/summary`;
- `apps/api-e2e/src/health-connect-intake.spec.ts`, which covers `/auth/google`;
- `apps/api/src/http/http-errors.spec.ts` › `an oversized body is refused as too large`, which covers `/probe/echo`.

All of them assert routes that keep their 100 kB limit under the revised text. A test outside the globs would not have been found. Other tests were also examined and judged not obsolete:

- `migration-schemas.integration.spec.ts` and `postgres.integration.spec.ts` are generic;
- `migrate.integration.spec.ts` reads the journal rather than a fixed count;
- `metrics-migration-schemas.integration.spec.ts` asserts only `metrics.health_connect_deliveries`'s own shape.

## Unresolved project questions

1. **No stack skill.** The skill library has no Vitest, TypeScript or NestJS testing skill. The tests rest on the `testing` floor, with the repository's existing specs as the idiom. All tests depend on this.
2. **Contract exports.** I assumed `HealthConnectRecordsRequest` and `MetricRecordsQuery` are Zod schemas, used through `.safeParse` and exported from `libs/metrics/contracts/src/index.ts`. I assumed `MetricRecordsQuery` takes `{ from, to }` as the strings a query string carries. I did not import `MetricRecordsResponse`, because whether it is a type or a schema is not stated. C and Q depend on this.
3. **The translation's export and answer.** I assumed `translateHealthConnectRecords(request)` is exported from `translate.ts`. The design names only the file. T's `outcome` helper accepts any of three answers: a `MetricRecord[]`; a `Result` whose failure carries `code`; or a thrown error carrying `code`. If the name differs, change the import. That changes where the arrangement comes from, never what is asserted. T depends on this.
4. **`MetricRecord`'s field types.** T compares instants whether they are `Date`s or ISO strings, treats absent and `null` alike for `value` and `sourceModifiedAt`, and compares payloads through JSON. A assumes `sourceModifiedAt` is a `Date` or `null`, and puts `source: 'health_connect'` on each record, which an implementation without that field ignores. A and T depend on this.
5. **`RecordMetrics` layout and construction.** I assumed `commands/record-metrics/record-metrics.{command,handler}.ts`, `new RecordMetrics(userId, records)`, `new RecordMetricsHandler(repository)`, and `repository.upsert(userId, records)`. These follow metrics' existing command and design decision 5. A depends on this.
6. **Column names, and how storage is made to fail.** I and M read `metrics.metric_records` by design decision 4's column names. I makes storage fail with a check constraint on `source_record_id`, added after migrating, and expects the resulting database error to surface as `500` (design decision 8: `MetricRecordsNotStored`, a defect). I › the two failing-storage tests and M depend on this.
7. **The offset given to the fixture's daily totals.** The tests add `+02:00`. That is the offset of every record in the fixture, and the device's zone's offset in January. T, C and I › `elements take the client library’s shapes…` depend on this.
8. **The recorded fixture's place in the read set.** The fixture is a JSON file outside the test-path globs. The dispatch named it, and C, T and I read it from disk at test time. It is test data, not implementation. If the project prefers fixtures copied beside the spec, that is a project decision.

`AGENTS.md` records where the shared arrangement lives, and that port fakes stay in the spec, so neither raises a question.

## Missing shared arrangement

The dispatch named `libs/shared/testing` (`@basis/shared-testing`: `startPostgres`, `freshDatabase`, `withClient`). It holds no near-miss for anything below. It holds only the PostgreSQL helpers, which I and M use directly. It depends on no workspace library, so it cannot import metrics' or identity's types. `AGENTS.md` keeps port fakes in the spec that uses them "until a change decides where such fakes live". For these reasons no entry proposes a home in `libs/shared/testing` for a port fake or for metrics-specific data. The `apps/api` helpers below are the same copies the archived `add-identity-profile` plan records against the backlog entry `consolidate-spec-helpers`.

Unless an entry says otherwise, it was declared in this pass and found in no other test module.

| Declared name                                                                                                                                             | Declared in | Stands in for                                                   | Used by                                                         | Near-miss                                                      | Found in                                                                                                              | Proposed home                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `fixture`, `fixtureRequest`, `firstOf`, `Json`                                                                                                            | C           | the recorded fixture, read as data, and a request built from it | C (all fixture-based tests)                                     | none                                                           | —                                                                                                                     | none in `libs/shared/testing`: Health Connect-specific data. An export from `tools/health-connect-fixtures` would be a project decision |
| `fixture`, `dailyTotals`, `fixtureRecord`, `sleepSession`, `exerciseOfType`, `Translated`, `Outcome`, `outcome`, `translate`, `only`, `instant`, `asJson` | T           | the recorded fixture, and readers of the translation's answer   | T (all)                                                         | none                                                           | `instant` follows `libs/metrics/application/src/summarize-health-connect-deliveries.spec.ts`                          | as for C's `fixture`. The answer readers should become direct calls once the translation's signature exists                             |
| `Record_`                                                                                                                                                 | A           | the `MetricRecord` type                                         | A (all)                                                         | none                                                           | —                                                                                                                     | none: replace with the implementation's `MetricRecord` once it exists                                                                   |
| `recordingRepository`                                                                                                                                     | A           | in-memory fake of `MetricRecordRepository`                      | A (all)                                                         | none                                                           | —                                                                                                                     | none: a port fake, per `AGENTS.md`                                                                                                      |
| `heartRate` (builder)                                                                                                                                     | A           | a heart-rate `MetricRecord` value                               | A (all but the steps test)                                      | none                                                           | —                                                                                                                     | none: one spec's value                                                                                                                  |
| `heartRateRecord`, `recordsOfSize`                                                                                                                        | U           | a valid request of a given size                                 | U › `a valid 2 MB request without a session reaches the guard…` | none                                                           | —                                                                                                                     | none: one spec's value                                                                                                                  |
| `jsonOfSize`                                                                                                                                              | U           | an arbitrary JSON body of a given size                          | U › the 413 tests                                               | none                                                           | `apps/api/src/health-connect-intake.spec.ts`                                                                          | an `apps/api` test-support module (`consolidate-spec-helpers`), a project decision                                                      |
| `migrate`                                                                                                                                                 | I, M        | running `node dist/migrate.js`                                  | I and M (all, in `beforeAll`)                                   | none (`freshDatabase` creates a database, nothing migrates it) | `apps/api/tests/integration/migrate.integration.spec.ts` and four other integration specs                             | as for `jsonOfSize`                                                                                                                     |
| `query`                                                                                                                                                   | I, M        | a query on a client of the spec's own                           | I and M (all)                                                   | none (`withClient` is used inside it)                          | `apps/api/tests/integration/health-connect-intake.integration.spec.ts`                                                | `libs/shared/testing` could hold it beside `withClient`, being generic; otherwise as for `jsonOfSize`                                   |
| `tablesOutsideRecord`                                                                                                                                     | M           | a query listing the non-system tables                           | M › the two scenario tests and `carries no foreign key`         | none                                                           | `apps/api/tests/integration/migration-schemas.integration.spec.ts`, `identity-profiles-migration.integration.spec.ts` | as for `jsonOfSize`                                                                                                                     |
| `capturingLogger`, `LogEntry`, `serialize`, `captureOutput`                                                                                               | I           | a recording `LoggerService`, and capture of stdout and stderr   | I › `a request's contents are not logged` (all)                 | none                                                           | `apps/api/tests/integration/health-connect-intake.integration.spec.ts`                                                | generic, so `libs/shared/testing` could hold them (they import only `@nestjs/common` types and `vitest`); otherwise as for `jsonOfSize` |
| `GoogleAccount`, `RefusedIdToken`, `fakeVerifier`                                                                                                         | I           | fake of identity's `GoogleIdTokenVerifier` and its failure      | I (all, through `newCaller`)                                    | none                                                           | `apps/api/tests/integration/health-connect-intake.integration.spec.ts`                                                | none: a port fake, per `AGENTS.md`                                                                                                      |
| `deliveryOfSize`                                                                                                                                          | I           | a valid HC Webhook delivery of a given size                     | I › `a large delivery reaches the intake route…`                | none                                                           | `apps/api/tests/integration/health-connect-intake.integration.spec.ts`                                                | none: an intake-specific value, retired with the intake                                                                                 |
| `fixture`, `fixtureRecord`, `dailyTotals`, `withMetadata`, `heartRate`, `sleepSession`                                                                    | I           | the recorded fixture, and records built from it                 | I (all storing tests)                                           | none                                                           | `fixture`/`dailyTotals` duplicate C's and T's local declarations (not imported, by rule)                              | as for C's `fixture`                                                                                                                    |

Dispositions are for the implementation step to record against each entry: promoted, or kept and why.

## Baseline

I took a scoped baseline before writing any test, on Node 24.9.0 with Docker 29.9.1:

- `pnpm nx run-many -t test -p metrics-contracts metrics-application metrics-infrastructure api --skip-nx-cache`: all green.
  - metrics-contracts: 1 file, 8 tests passed.
  - metrics-application: 2 files, 37 passed.
  - metrics-infrastructure: no test files (exit 0).
  - api: 14 files, 126 passed.
- `pnpm nx run api:integration --skip-nx-cache`: 11 files, 105 tests passed, against Testcontainers PostgreSQL.

After the tests were written:

- metrics-contracts: 43 failed (all in C and Q), and the 8 existing tests passed.
- metrics-application: `record-metrics.spec.ts` failed to collect, and the 37 existing tests passed.
- metrics-infrastructure: `translate.spec.ts` failed to collect.
- api: 3 failed (all in U), and 130 passed (the 126 existing tests plus U's 4 passing-at-authoring tests).
- `api:integration`: 50 failed (43 in I and 7 in M), and 107 passed (the 105 existing tests plus 2 new passing-at-authoring tests).

No previously passing test changed state. The new files pass `eslint` and are formatted with Prettier. `typecheck` was not run: it fails by design on the absent modules until the implementation exists.

No instruction addressed to the test author was found in the change's artifacts.

## Dispositions (implementation)

Recorded during `build:applying`, against the entries above.

**Obsolete candidate 1** (`identity-profiles-migration.integration.spec.ts` › `identity's tables are in its schema: … exactly identity.profiles, identity.sessions, identity.users and metrics.health_connect_deliveries`): **removed**, with the now-unused `tablesOutsideRecord` declaration of that file. It failed once `0004_metric_records.sql` existed, as predicted, and the revised scenario is asserted in full by M › `identity's tables are in its schema`.

**Missing shared arrangement**: every entry is **kept** local.

- `fixture`, `fixtureRequest`, `firstOf`, `Json` (C); `fixture`, `dailyTotals`, `fixtureRecord`, `sleepSession`, `exerciseOfType` (T); `fixture`, `fixtureRecord`, `dailyTotals`, `withMetadata`, `heartRate`, `sleepSession` (I): kept. They read Health Connect-specific data, and `libs/shared/testing` depends on no workspace library and holds generic helpers only (AGENTS.md, Testing Strategy). Exporting the fixture from `tools/health-connect-fixtures` is a decision about the project's testing strategy, not a step of this change.
- `Translated`, `Outcome`, `outcome`, `translate`, `only`, `instant`, `asJson` (T): kept. `translateHealthConnectRecords` answers a `Result`, which `outcome` already reads; calling it directly would change only how the answer is unwrapped, and these readers are particular to this spec.
- `Record_` (A): kept. It is a structural subset of `MetricRecord` used only to build values passed as `never`; importing `MetricRecord` would narrow the builders' `metric` and change no assertion.
- `recordingRepository` (A), `GoogleAccount`, `RefusedIdToken`, `fakeVerifier` (I): kept. Port fakes stay in the spec that uses them until a change decides where such fakes live (AGENTS.md, Testing Strategy).
- `heartRate` builder (A), `heartRateRecord`, `recordsOfSize` (U), `deliveryOfSize` (I): kept. Each is one spec's value; `deliveryOfSize` retires with the intake.
- `jsonOfSize` (U), `migrate` (I, M), `query` (I, M), `tablesOutsideRecord` (M), `capturingLogger`, `LogEntry`, `serialize`, `captureOutput` (I): kept. They are further copies of the `apps/api` helpers the backlog entry `consolidate-spec-helpers` moves together; promoting them here would edit other changes' specs, outside this change's scope.
