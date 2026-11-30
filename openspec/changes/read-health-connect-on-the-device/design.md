# Design

## Context

ADR-0002 chose Expo with a custom dev build, `react-native-health-connect` (Expo integration built in since v4), and builds through EAS. ADR-0005 asks that `apps/mobile` first validate `@nx/expo` against the current Expo SDK, keeping standard Expo scripts as a project in the Nx graph if the plugin lags or conflicts with Metro.

The workspace runs Nx 24.0.1. Its `@nx/expo` and `@nx/jest` 24.0.1 accept `expo >= 53`. pnpm uses its default isolated `node_modules`, with `allowBuilds`, `saveExact` and `engineStrict` in `pnpm-workspace.yaml`. CI runs `nx affected -t lint typecheck test integration build e2e`. There is no mobile project yet.

Expo SDK 58 (stable since 2026-09-29) bundles React Native 0.88.1 and React 19.3.0, with `jest-expo`, `expo-sharing`, `expo-file-system`, `expo-build-properties` and `expo-dev-client` at `~58.0`. `react-native-health-connect` is at 4.1.3. The reference device is a Samsung Galaxy A36, released with Android 15, where Health Connect is part of the system.

The operator decided the following on 2026-11-30:

- SDK 58;
- `react-native-health-connect`;
- EAS Build on the free plan (at the time, up to 15 Android builds, a low-priority queue and a 45-minute timeout);
- the Expo account `shatynskas-team` as the project's owner;
- `com.shatynskalabs.basis` as the application ID;
- `minSdkVersion` 26, the library's minimum.

## Goals / Non-Goals

**Goals:**

- A dev build installable on the reference device that reads the five types and exports them unchanged.
- An export turned into excerpts that may be committed to a public repository, failing closed on anything not known.
- ADR-0001's five single-read points answered from the export.
- `apps/mobile` in the Nx graph with `lint`, `typecheck` and `test`, and nothing CI runs that starts an EAS build.

**Non-Goals:**

- Signing in, the API client, setting the time zone, and background sync (`sync-health-connect-from-the-mobile-app`).
- Any screen beyond the export, any design system, and iOS.
- A store listing, a release build, and EAS Update.
- Designing the ingestion's contract (`ingest-health-connect-metrics` takes this change's findings and fixtures).

## Decisions

**1. `@nx/expo`'s inferred targets, with the EAS build renamed.** `nx.json` registers `@nx/expo/plugin` with `buildTargetName: "eas-build"`. Its default name, `build`, runs `eas build`, which `affected -t build` in CI would reach. The plugin's other inferred targets (`start`, `prebuild`, `run-android`, `export`) are not among CI's targets. The tests use `@nx/jest/plugin` with `targetName: "test"`, and `typecheck` comes from `@nx/js/typescript` through `apps/mobile/tsconfig.app.json`, as elsewhere. If the plugin fails against SDK 58, ADR-0005's fallback applies: `apps/mobile/package.json` scripts and explicit `lint`, `typecheck` and `test` targets, recorded where this design names the plugin.

**2. pnpm's isolated `node_modules`, and no hoisting unless Metro needs it.** Expo SDK 58's Metro resolves symlinked, isolated installs. The first task proves it with `expo export --platform android` locally. If Metro cannot resolve the app, the narrowest fix is `publicHoistPattern` entries for the packages it names. Switching the whole workspace to `nodeLinker: hoisted` changes every project's resolution, so it is the operator's decision, not this change's. `allowBuilds` gains only the packages whose install scripts the app needs, each with its reason, in the form the file already uses.

**3. The reading lives in a module with a port, and the screen only drives it.** `apps/mobile/src/health-connect/export.ts` exports `exportHealthConnect({ client, now })`, which returns the export document. `client` is a small interface (`isAvailable`, `requestRead`, `readPage`, `aggregateStepsPerDay`), implemented over `react-native-health-connect` in `client.ts`. The tests replace it with a fake, so every requirement except the share sheet is shown without a device. `App.tsx` is one screen: an Export button, a status line naming each type's outcome, and, on completion, a call that writes the document with `expo-file-system` into the cache directory as `basis-health-connect-<ISO time>.json` and opens `expo-sharing`'s share sheet with `application/json`. The app has no API client and no `fetch` call. A test asserts that the global `fetch` is not called during an export.

**4. The document.** Its form is `{ exportedAt, range: { start, end }, library: { name, version }, types: { Steps, HeartRate, ExerciseSession, SleepSession, RestingHeartRate } }`. Each type's value is `{ status: 'read', records }`, `{ status: 'denied' }` or `{ status: 'failed', message }`. `range.end` is the instant the export started and `range.start` is seven days before it. Steps also carries `dailyTotals`, from the library's `aggregateGroupByPeriod` over `{ period: 'DAYS', length: 1 }`. The totals cover whole local calendar days: from local midnight of the day holding `range.start` to `range.end`, so the first day is complete and the last day, the export's own, is partial up to `range.end`. Each entry is kept as returned, with its own start and end. `dailyTotals` is `{ status: 'read', totals }` or `{ status: 'failed', message }`, separate from the Steps records' status, so a totals failure loses no records. In 4.1.3 `aggregateGroupByPeriod` takes its time range as instants (ISO strings) and converts them to local date-times in the device's zone, which task 2.2 confirmed from the library's Android source; its results' bounds come back as local date-times without an offset. Records are kept as returned, page after page, until no `pageToken` is returned.

**5. The Expo configuration.** `app.json` sets:

- `owner: "shatynskas-team"`, `android.package: "com.shatynskalabs.basis"`, and the five `android.permission.health.READ_*` permissions;
- the plugins `react-native-health-connect`, which adds Health Connect's permission-rationale activity, `expo-build-properties` with `android.minSdkVersion: 26`, and `expo-dev-client`.

`eas.json` defines one profile, `development`, with `developmentClient: true`, `distribution: "internal"`, `android.buildType: "apk"`, and `node` and `pnpm` pinned to `.nvmrc`'s Node and `packageManager`'s pnpm, so the cloud install meets `engineStrict` rather than spending a build on a refused install. The operator links the project with `eas init`, which writes `extra.eas.projectId` into `app.json`; that ID is not a secret. A build is started from a terminal with `pnpm nx run mobile:eas-build -- --profile development --platform android`, never from CI. The dev server runs with `--tunnel`, because a phone usually cannot reach WSL 2's network directly.

**6. The scrubbing tool, `tools/health-connect-fixtures`.** A Node script run as `node tools/health-connect-fixtures/src/scrub.ts <export> <excerpt> [--count 5]`, in the same form as `tools/delivery`. It exports `scrub(document, { count })` for its spec.

- **An allow-list with a handling per field.** The tool holds a table keyed by field path, per type and for the document's own fields. Each entry names its handling: `keep`, `shift` (an instant), `synthesize` (an identifier) or `drop`. Nothing defaults to `keep`. A field with no entry refuses the export, which is listed with each such path and its type. The table starts from `react-native-health-connect` 4.1.3's record types, with every entry decided rather than assumed. Free text and location are always `drop`: session `title` and `notes`, exercise routes and any location payload. When the device's export shows a path the table lacks, the path is reviewed, given a handling, and the export scrubbed again. That is how the table is completed against reality.
- **The document's own fields.** `exportedAt` and `range` are shifted. `library` is kept. A `failed` status keeps its message. Steps' `dailyTotals` are kept in full, not limited by the count, with every instant shifted and their fields handled through the same table.
- **Shifting.** The shift is a whole number of days: the days from the Monday, in UTC, of the week holding the export's earliest instant to Monday 2026-01-05, in UTC. Shifting by a whole number of 24-hour days keeps every offset and local time of day.
- **Identifiers.** A record's `metadata.id` becomes `<type>-<n>`. `clientRecordId`, `clientRecordVersion` and the device's `manufacturer` and `model` are dropped. `dataOrigin` and `device.type` are kept (operator, 2026-11-30), which revises `reach-the-calibration-period` decision 5: its "device and app identifiers removed" becomes device and install identifiers removed, with the writing app's package name and the device type kept. A `dataOrigin` is the public package name of the app that wrote the record, such as `com.sec.android.app.shealth`, and identifies an app, not a person. The ingestion's anti-corruption layer may treat records differently by writer, so its fixtures need the writer as the device recorded it. This change's plan commit revises decision 5 in place, naming this change, after a workstream review. One writer's package name is itself an install identifier: Health Connect's own step counter writes as `com.android.healthconnect.phone.<per-device hash>`, so its last segment is replaced with `device`, in records and in the daily totals' `dataOrigins` alike, and every other package name is kept as written.
- **Shapes the device showed** (completed against the reference device's export, 2026-11-30). Zone offsets are objects (`{ id, totalSeconds }`), kept. A record's metadata carries `manufacturer` and `model` of its own besides its device's, dropped too. A group the table describes may be `null`, such as a Samsung Health record's `device`, and is kept as `null`. The daily totals' bounds are local date-times without an offset; they are read as UTC to find the earliest instant and written back shifted, still without an offset.

**7. Where the fixtures live.** The excerpts are committed as `tools/health-connect-fixtures/recorded/reference-device.json`, beside the tool that produced them, together with a short README. The README states how the excerpt was made, which export date it came from, and the count used. The count is 30 (operator, 2026-11-30): the first 5 records of the reference device's export were all the phone's step counter and all single-sample heart rate, so an excerpt of 5 would carry neither Samsung Health's whole-day step record, which the ingestion must deduplicate against, nor a multi-sample heart-rate record; 30 carries both, about 67 KB. Decision 5's "a few records per type" is read as this count. The shift keeps the excerpt's dates stable across exports rather than secret: the commits that carry it, the README and ADR-0001's findings date the real week, and the operator does not hold the export to be secret (2026-11-30). `ingest-health-connect-metrics` decides where its tests take them from, and may move them into the library that holds its anti-corruption layer. No library depends on the tools project.

**8. The export, the findings and the fixtures happen in `build`, from a dev build of this branch.** EAS builds from the working tree, so the device runs this branch's app before anything merges. The sequence:

1. The operator installs the APK, grants the permissions and exports.
2. The operator places the file outside the repository, under `~/.config/basis/` or any path outside the worktree.
3. The session scrubs it, commits the excerpt, and records the findings in ADR-0001.

All of this is in the same pull request, so its review sees the findings with the code that produced them. The raw export is never staged. `.gitignore` gains `basis-health-connect-*.json` as a guard against an accidental copy into the tree.

**9. `ship` without a staging effect.** Nothing in this change is deployed: no API, database or delivery change. The merge's staging deploy rebuilds the API image with the API's code unchanged. The effect, an export from the reference device, is observed on the device in decision 8, before the merge. At `confirm`, that observation is what is offered, and if the operator does not accept a device observation as staging's, the waiver class is "no observation can be made on staging". The change is not promoted, since production's API is unchanged, so the archive takes a waiver of `promote` on the operator's word, recorded in this change.

## Risks / Trade-offs

- **`@nx/expo` or Metro fails with SDK 58 under pnpm's isolated install.** → Decision 1's fallback, then decision 2's `publicHoistPattern`. Hoisting the whole workspace is raised with the operator rather than done.
- **`react-native-health-connect` 4.1.3 fails to build on React Native 0.88.** → It is found in the first EAS build. SDK 57 is the fallback, and that decision is the operator's.
- **Free-plan queue waits of 90+ minutes, and a limit of 15 Android builds.** → A dev build is rebuilt only when native configuration changes. JavaScript reaches the device from the dev server.
- **The excerpts are real health values from one person in a public repository.** → Decision 5 of the workstream, as this change revises it (decision 6), accepts excerpts with shifted dates, no device or install identifiers, and free text and location dropped. The count keeps them small, and the tool fails closed on unknown fields. The operator reviews the excerpt's diff before it is committed.
- **Seven days may not show everything.** For example, there may be no strength workout, or no resting-heart-rate record that week. → The findings record what was absent as absent, not as impossible, and `sync-health-connect-from-the-mobile-app` keeps the points that need time.
- **The library returns timestamps without offsets for some types.** → The tool refuses what it does not know, and the finding is recorded. Where an instant has no offset, the shift keeps it as UTC.
- **The Expo and React Native tree enters the root lockfile, which the API image's build installs.** `apps/api/Dockerfile`'s build stage runs `pnpm install --frozen-lockfile` over the whole workspace, so it installs the new packages and runs any install script `allowBuilds` admits. The runtime image takes only `pnpm deploy --filter api --prod`, the API's own closure. → CI's `image` job builds the image on every pull request, so a broken or much slower build shows before the merge, not at the staging deploy. A slower build stage is accepted.
