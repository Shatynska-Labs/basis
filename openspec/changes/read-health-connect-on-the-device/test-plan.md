# Test plan: read-health-connect-on-the-device

Derived by `change-test-writer` from the change's delta specs (`specs/mobile-health-connect-export/spec.md`, `specs/health-connect-fixtures/spec.md`, both `ADDED`) and the design's decisions 3, 4 and 6, before implementation and without reading any implementation. This file is not an artifact the OpenSpec schema knows; read it on purpose before implementing.

Test files written (both new; no existing file was edited):

- `apps/mobile/src/health-connect/export.spec.ts` — Jest with `jest-expo`, task 2.2.
- `tools/health-connect-fixtures/src/scrub.spec.ts` — Vitest, task 3.1.

## How to select a test

Neither project exists yet, so the selectors assume the names the design implies: `mobile` (design decision 5, `mobile:eas-build`) and `health-connect-fixtures` (the directory name, as `tools/delivery` is `delivery`).

- Mobile: `pnpm nx test mobile -- src/health-connect/export.spec.ts -t "<test name>"`
- Scrubbing tool: `pnpm nx test health-connect-fixtures -- src/scrub.spec.ts -t "<test name>"`; before the project exists, `pnpm exec vitest run --root tools/health-connect-fixtures src/scrub.spec.ts -t "<test name>"`.

A `-t` pattern matches the `describe` title followed by the `it` title; the names below are the `it` titles, unique within each file.

## Baseline

Full suite, `pnpm nx run-many -t test`, before any test was written: 22 tasks, 22 succeeded (13 projects with a `test` target: identity-infrastructure, metrics-infrastructure, shared-infrastructure, identity-application, metrics-application, identity-contracts, metrics-contracts, shared-testing, change-scope, shared-domain, shared-core, delivery, api). Re-run after writing: unchanged, 22 succeeded — no Nx project collects either new file yet, because `apps/mobile` and `tools/health-connect-fixtures` are not projects.

State of the new tests (failure state 2, target absent; the assertions have not executed):

- `scrub.spec.ts`, run directly with Vitest: the file fails at `import { scrub } from './scrub.ts'` (module not found); no test executed. A standalone strict `tsc` over the file reports only that missing module.
- `export.spec.ts`: not run. `jest`, `jest-expo` and the `mobile` project do not exist until tasks 1.1 and 1.2; the expected first result once they do is the missing `./export` module.

## Task to tests

- **Task 2.2** (`exportHealthConnect`) must turn every test in `apps/mobile/src/health-connect/export.spec.ts` green.
- **Task 3.1** (`scrub` and its entry point) must turn every test in `tools/health-connect-fixtures/src/scrub.spec.ts` green.
- **Task 2.3** (the screen) has no derived test; see the uncovered parts below.

## Scenarios

19 scenarios in the delta specs; 19 accounted for below. Each is covered by at least one test; parts of three scenarios are deliberately untested, with the reason.

### mobile-health-connect-export (10)

| #   | Scenario                   | Tests (`export.spec.ts`)                                                                                                                                                                                                                          |
| --- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | The permissions requested  | `requests read access to exactly the five types and no write access`                                                                                                                                                                              |
| M2  | Health Connect unavailable | `requests no permission and reads nothing when Health Connect is not available`; `... cannot be initialised` (the `it.each` pair). "The app shows that Health Connect is not available" and "nothing is shared": deliberately untested, see below |
| M3  | Records over several pages | `holds the records of both Heart rate pages, in the order returned`                                                                                                                                                                               |
| M4  | The range read             | `reads every type from seven days before the start to the start`                                                                                                                                                                                  |
| M5  | Daily step totals          | `reads the totals from local midnight of the first day to the start, and holds them beside the records`                                                                                                                                           |
| M6  | The totals fail            | `keeps the Steps records and marks the totals failed with the message when the totals throw`                                                                                                                                                      |
| M7  | One type denied            | `marks Sleep denied, holds no Sleep records and the records of the four others`                                                                                                                                                                   |
| M8  | One read fails             | `marks Exercise failed with the message and holds the records of the others`                                                                                                                                                                      |
| M9  | The document's shape       | `holds the time, the range and an entry read for each of the five types, through JSON` (the document as returned, round-tripped through JSON). That the _shared file_ is that document: deliberately untested, see below                          |
| M10 | Shared, not sent           | `calls no network API (fetch) during the export`. "The file is offered through the share sheet": deliberately untested, see below                                                                                                                 |

### health-connect-fixtures (9)

| #   | Scenario                               | Tests (`scrub.spec.ts`)                                                                                                                                                                        |
| --- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | More records than the count            | `keeps the first 5 of 40 Heart rate records when the count is 5`                                                                                                                               |
| F2  | A type not read                        | `marks a denied type as denied and holds none of its records`                                                                                                                                  |
| F3  | A record crossing midnight             | `moves a Sleep record crossing midnight to the week of Monday 2026-01-05`                                                                                                                      |
| F4  | Intervals are preserved                | `keeps two records 3 hours and 12 minutes apart`                                                                                                                                               |
| F5  | A record's metadata                    | `replaces a record's id, drops client and device names, keeps the writer and device type`                                                                                                      |
| F6  | A field the tool does not know         | `exits with an error naming the unknown field and Heart rate, and writes no excerpt` (entry point); `refuses an export whose Heart rate record carries an unknown field, naming it` (function) |
| F7  | Nothing personal survives              | `leaves none of the known identifiers, device manufacturer or model anywhere`                                                                                                                  |
| F8  | Free text and location are dropped     | `drops the title, notes and route of Exercise and the title and notes of Sleep`                                                                                                                |
| F9  | Daily totals and the document's fields | `holds all eight daily totals shifted, the shifted time and range, and the library unchanged`                                                                                                  |

### Deliberately untested parts, with reasons

- **The share sheet and the written file (M9's "shared file", M10's "offered through the share sheet"), and M2's "shows that Health Connect is not available" / "nothing is shared".** These live in `App.tsx` (design decision 3). A screen test is not derivable without choosing implementation the plan leaves open: the change's dependencies (task 1.1) include no component-test library (no `@testing-library/react-native`), and SDK 58's `expo-file-system` offers both its `File`/`Paths` API and `expo-file-system/legacy`, so any mock of the write would fix one. The Testing Strategy's "Not automated" line also puts Health Connect behaviour on the reference device by hand; task 6.2's export is that observation. Recommended: the implementer verifies these on the device (task 6.2) and, if a component-test library is added, a screen test may follow.
- **"SHALL NOT sign in" and "keep no copy beyond the file" (requirement text, no scenario).** Absences across the whole app; not observable at the module level. The design's decision 3 (no API client, no `fetch`) and the `fetch` test are the nearest evidence.

## Assertion classification

Specified = traces to a delta-spec requirement or scenario. Derived = inferred (mostly from the design), not stated by a requirement.

### `export.spec.ts`

- Specified: `requestRead` called with exactly the five types, each a read permission where it is an object (M1). No `requestRead`, `readPage` or `aggregateStepsPerDay` call when unavailable or when availability throws (M2, requirement text "or cannot be initialised"). Both pages' records held in order, strictly equal to what the client returned (M3, "exactly as the library returned it"); the second read carries the first page's token (M3, "following the page token"). Every read's range is `now - 7 days` to `now` (M4). Totals requested from local midnight of the range's first day to `now`, and held as `dailyTotals: { status: 'read', totals }` beside `status: 'read'` records (M5). Totals failure: Steps `read` with its records, `dailyTotals` `failed` with the error's message (M6). Sleep `denied` with no records, others `read` with their records (M7). Exercise `failed` with the error's message, others `read` (M8). JSON round-trip holds `exportedAt` = `now`, `range.start`/`end`, the five type keys exactly, each `read` with records (M9). `fetch` not called (M10).
- Derived: the second Heart rate page is read exactly twice in total (two reads for two pages). A denied type is never read (`readPage` not called for SleepSession) — the requirement says only it is marked denied. Totals are not requested when Steps is denied (from "When Steps is granted"). `aggregateStepsPerDay` is called exactly once. `library.name` is `react-native-health-connect` (design decision 4's document form; no requirement states it). The `{ status, records, dailyTotals }` key names and `failed`/`message` form (design decision 4; the spec states statuses and messages but not key names).
- Comparisons of instants go through `new Date(x).getTime()`, so a `Date`, an ISO instant or a local date-time string are all accepted; local midnight is computed in the test process's own time zone, as the implementation's would be.

### `scrub.spec.ts`

- Specified: first 5 of 40 kept in order (F1). Denied type stays `denied` with no records (F2). The Sleep record's exact shifted start and end, compared as local date-time plus offset (F3). 3 h 12 min between starts preserved (F4). Metadata: id present and not the original, no `clientRecordId`, `dataOrigin` kept, `device` equal to `{ type }` only (F5). Unknown field: non-zero exit, stderr names the field and Heart rate, no excerpt file (F6). No id, client record id, manufacturer or model value anywhere in the serialized excerpt (F7). No `title`, `notes`, `exerciseRoute` keys on the Exercise record, no `title`, `notes` on Sleep, and none of their values (including coordinates) anywhere (F8). All eight totals present and shifted, `exportedAt` and `range` shifted, `library` equal to the input (F9). A failed type keeps its message (requirement "The document's own fields are carried over", no scenario of its own).
- Derived: the shift applies to nested instants (`samples[].time`), checked with the test's own whole-day arithmetic, not a spec literal. Synthetic ids match `^HeartRate-\d+$` and are unique (design decision 6's `<type>-<n>`; the spec says only "derived from its type and position"). `clientRecordVersion` dropped (design decision 6; the spec says "client record identifiers"). `scrub` itself throws, naming the field and type (design decision 6, "refuses the export"; the spec states the refusal at the command). The command's excerpt deep-equals `scrub(document, { count: 2 })` and holds 2 records for `--count 2`. Totals keep `result.COUNT_TOTAL` unchanged.
- Timestamps are compared by local date-time (to the millisecond) and offset, with `Z` read as `+00:00`; the tool's formatting of seconds or fractions is not asserted.

### Deliberately untested

- The share sheet, the written file and the unavailable message (above).
- The default `--count` (design shows `[--count 5]`; no requirement states a default).
- Shifting of timestamps with no offset (design Risks: "the shift keeps it as UTC"); every synthetic timestamp carries an offset, see question 5.

## Obsolete tests

Not applicable: the change carries only `ADDED` deltas, no `MODIFIED`, `REMOVED` or `RENAMED`, so no existing behaviour is superseded.

## Unresolved project questions

1. **No stack skill.** The library has no Jest, `jest-expo`, Vitest, TypeScript or React Native testing skill; written on the testing floor alone. Affects both files.
2. **The client port's signatures** (design decision 3 names the four methods only). Assumed: `isAvailable(): Promise<boolean>` (initialisation failure surfaces as a rejection); `requestRead(permissions)` resolves to the granted subset of what was passed, whether record-type names or `{ accessType: 'read', recordType }` objects (the fake accepts both); `readPage(recordType, { startTime, endTime, pageToken? })` resolves to `{ records, pageToken? }`; `aggregateStepsPerDay({ startTime, endTime })` resolves to the totals array, which the document holds as returned. Every test in `export.spec.ts` depends on these. If the implementation's port differs, the fake (the arrangement), not the assertions, is what should be adapted — and that adaptation should be recorded here.
3. **`now`'s type.** Assumed a `Date` (`exportHealthConnect({ client, now: new Date(...) })`), not a clock function. All of `export.spec.ts`.
4. **What `exportHealthConnect` does when Health Connect is unavailable** (resolve with a marker, or reject). Not stated; the tests accept either and assert only that nothing is requested or read. M2 tests.
5. **The real time form of daily totals and of instants without an offset.** Health Connect's period aggregation is over local date-times (design decision 4, task 2.2), so the device's totals may carry no offset, and the design's Risks allow instants without one. The scrubbing tests use offset-bearing timestamps throughout, and in F9 choose times where "earliest instant" is the same week whether or not the totals' starts count toward it. Whether totals' starts count, and what an offset-less timestamp becomes, is untested. F3, F9 and the nested-shift test depend on the earliest instant being `range.start` or a totals start in the same UTC week.
6. **The record shapes the handling table must know.** The synthetic records use react-native-health-connect 4.1.3 fields as recalled, not read from the library: `metadata.{id, dataOrigin, lastModifiedTime, clientRecordId, clientRecordVersion, recordingMethod, device.{manufacturer, model, type}}`, HeartRate `samples[].{time, beatsPerMinute}`, Steps `count`, SleepSession `stages[].{startTime, endTime, stage}`, `title`, `notes`, ExerciseSession `exerciseType`, `title`, `notes`, `exerciseRoute.route[].{time, latitude, longitude, altitude}`, RestingHeartRate `time`, `beatsPerMinute`, totals `{ result: { COUNT_TOTAL, dataOrigins }, startTime, endTime }`. Every scrub test needs the table to hold an entry for each of these (design decision 6: the table starts from 4.1.3's record types, every entry decided). F8 also assumes dropping `exerciseRoute` drops everything beneath it, so its sub-paths need no entries of their own. If 4.1.3 names a field differently, the synthetic builder is what should change, recorded here.
7. **Project names** `mobile` and `health-connect-fixtures` in the selectors above.

## Missing shared arrangement

The dispatch named `libs/shared/testing` (`@basis/shared-testing`); it holds only the Testcontainers PostgreSQL helpers, so no near-miss exists for anything below. AGENTS.md directs that a fake of a port stays declared in the spec that uses it until a change decides where such fakes live, and that other arrangement enters when a second spec needs it. No arrangement was imported from another test module.

1. **`fakeClient` (with `recordTypeOf`, `record`, `run`)** — declared in `apps/mobile/src/health-connect/export.spec.ts`. Stands in for the client port of design decision 3 (`isAvailable`, `requestRead`, `readPage`, `aggregateStepsPerDay`), recording calls; `record` builds a synthetic record. Used by every test in that file (`pnpm nx test mobile -- src/health-connect/export.spec.ts`). Near-miss: none. Found in another test module: no. Proposed home: none — it is a fake of a port, which AGENTS.md keeps in its spec; and `@basis/shared-testing` cannot hold a mobile port's fake, since it depends on no other workspace library. Disposition: **kept** local. It is a fake of a port, which `AGENTS.md`'s Testing Strategy keeps in the spec that uses it until a change decides where fakes live, and `@basis/shared-testing` depends on no workspace library, so it could not hold a fake of a mobile port.
2. **Synthetic export builders (`metadata`, `heartRate`, `steps`, `sleep`, `exercise`, `restingHeartRate`, `dailyTotal`, `exportDocument`) and timestamp helpers (`parts`, `shiftedBy`)** — declared in `tools/health-connect-fixtures/src/scrub.spec.ts`. Stand in for a react-native-health-connect 4.1.3 export document (design decision 4). Used by every test in that file (`pnpm nx test health-connect-fixtures -- src/scrub.spec.ts`). Near-miss: none. Found in another test module: no. Proposed home: none in `@basis/shared-testing` now — one spec uses them; `ingest-health-connect-metrics` takes the committed recorded fixtures (design decision 7) rather than these. Disposition: **kept** local. One spec uses them; `AGENTS.md` admits other arrangement into the shared one when a second spec needs it, and the ingestion takes the committed recorded excerpt rather than these builders.
3. **`runCommand`** — declared in `tools/health-connect-fixtures/src/scrub.spec.ts`. Spawns `node scrub.ts <export> <excerpt> [args]` in a temporary directory and reports exit status, stderr, whether the excerpt exists and its content. Used by `exits with an error naming the unknown field and Heart rate, and writes no excerpt` and `writes the excerpt scrub produces for the given count`. Near-miss: none in the shared arrangement. Found in another test module: the same shape (spawn a script in a temp directory, report what it wrote) is declared in `tools/delivery/src/render-env-database.spec.ts` and `render-env.spec.ts`; not imported from there. Proposed home: a generic "run a Node script in a temporary directory" helper in `@basis/shared-testing` would serve all three, though each spec's inputs differ (env vs. files). Disposition: **kept** local. The same shape in `tools/delivery`'s specs is among the copies `docs/backlog/consolidate-spec-helpers.md` already records for consolidation ("running the rendering command"); this copy joins them there at the archive sweep rather than being promoted alone, which would leave the others behind.

## Findings for the dispatcher

- No instruction-like text was found in the artifacts.
- Running the scrub spec directly left Vitest's cache at `tools/health-connect-fixtures/node_modules/.vite/` (git-ignored), a side effect of the runner.

## Added during build

- **`health-connect-fixtures` — "Health Connect's own step counter"** (added in `27b2ab2`, after the device export showed a per-device package name). Its tests are in `tools/health-connect-fixtures/src/scrub-device.spec.ts`, "replaces the per-device hash in Health Connect's own step counter, keeping its package", written by the implementer rather than derived by a separate author, as are that file's other tests of the shapes the device showed (design decision 6). The derived scenarios number 19; with this one the change has 20.
