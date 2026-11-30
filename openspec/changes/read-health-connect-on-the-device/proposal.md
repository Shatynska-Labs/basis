## Why

The ingestion's contract and its anti-corruption layer are to be designed from records read on the reference device, not from documentation alone (`reach-the-calibration-period` decision 5). Phase 0's bridge never delivered heart rate, sleep or exercise, so their shapes were never seen, and ADR-0001 lists what is still unverified: record shapes, heart-rate sample density, resting heart rate, the writer per type and the full set of sleep stages. Reading the device once through the client's own Health Connect library answers those points. It also gives `ingest-health-connect-metrics` the recorded fixtures its tests take (Testing Strategy: ACL translation against recorded fixtures).

## What Changes

- **`apps/mobile`, the first Expo app**, as ADR-0002 decides: Expo SDK 58 with a custom dev build, `react-native-health-connect`, Android only, `minSdkVersion` 26, application ID `com.shatynskalabs.basis` (operator, 2026-11-30). It is a project in the Nx graph with `lint`, `typecheck` and `test` (Jest with `jest-expo`), as ADR-0005 directs.
- **Builds through EAS Build**, owned by the Expo account `shatynskas-team`, on the free plan (operator, 2026-11-30). A `development` profile produces an installable APK with the dev client. CI never starts an EAS build.
- **One screen that exports Health Connect data**:
  - It asks for read access to Steps, Heart rate, Exercise, Sleep and Resting heart rate.
  - It reads the last seven days of each permitted type, following every page.
  - It also reads the daily step totals Health Connect computes.
  - It hands one JSON file to the Android share sheet. The file holds every record as the library returned it, and marks which types were denied or failed.
  - It sends nothing over the network, and it neither signs in nor stores anything beyond the exported file.
- **A scrubbing tool, `tools/health-connect-fixtures`**, which turns an export into excerpts fit for this public repository:
  - It keeps a few records per type.
  - It shifts every timestamp by whole days and keeps each time zone offset and local time of day.
  - It replaces record identifiers with synthetic ones and drops device and client identifiers.
  - It refuses any field it does not know, rather than passing it through.
- **Findings and fixtures.** After the operator's export from the reference device:
  - ADR-0001's five single-read points are recorded as findings.
  - The scrubbed excerpts are committed as recorded fixtures for `ingest-health-connect-metrics`.
  - The raw export never enters the repository.

## Capabilities

### New Capabilities

- `mobile-health-connect-export`: the mobile app's reading of Health Connect on the device and its export of what it read.
- `health-connect-fixtures`: turning a device export into scrubbed excerpts that may be committed.

### Modified Capabilities

None.

## Impact

- Advances the workstream `reach-the-calibration-period` (step 4, `read-health-connect-on-the-device`).
- New: `apps/mobile` (Expo app, `app.json`, `eas.json`, Jest config), `tools/health-connect-fixtures`, the scrubbed excerpt under `tools/health-connect-fixtures/recorded/` for the ingestion to take (design decision 7).
- Workspace: `nx.json` gains the Expo and Jest plugins. `package.json` and `pnpm-lock.yaml` gain Expo SDK 58, React Native, `react-native-health-connect` and `jest-expo`. `pnpm-workspace.yaml` may need `allowBuilds` entries, and the Node linker for Metro (design).
- CI: `apps/mobile`'s `lint`, `typecheck` and `test` join `affected`. No target CI runs builds an app.
- Docs: ADR-0001 records the findings; `AGENTS.md`'s Testing Strategy and Development Tooling name the mobile project's targets and the EAS build route.
- Operator: an Expo account (done) and, after the build, installing the APK on the reference device, granting the permissions, exporting, and handing the file to the session outside the repository.
- Workstream: revises `reach-the-calibration-period` decision 5 to keep the writing app's package name and the device type in committed excerpts (operator, 2026-11-30; design decision 6).
- No API, database or delivery change; the API image's build stage installs the larger lockfile, and its runtime image is unchanged (design, Risks). Production is not affected; the effect is observed on the reference device before the merge, and the change is archived on a waiver of `promote` (design decisions 8, 9).
