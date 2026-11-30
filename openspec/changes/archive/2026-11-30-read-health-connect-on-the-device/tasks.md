# Tasks

## 1. The mobile project

- [x] 1.1 Add Expo SDK 58, React Native, `react-native-health-connect`, `expo-dev-client`, `expo-build-properties`, `expo-file-system`, `expo-sharing`, `jest-expo`, `@nx/expo` and `@nx/jest` at exact versions that clear pnpm's minimum release age, with `allowBuilds` entries only where an install script is needed (design decision 2)
- [x] 1.2 Create `apps/mobile` (`app.json`, `eas.json` with Node and pnpm pinned, `tsconfig*.json`, Jest config, ESLint config, tags `type:app` and `scope:mobile`, which the existing boundary constraints already name) and register `@nx/expo/plugin` with `buildTargetName: "eas-build"` and `@nx/jest/plugin` in `nx.json` (design decisions 1, 5)
- [x] 1.3 Prove Metro resolves the app under pnpm's isolated install with `expo export --platform android`, applying decision 2's fallback only if it does not

## 2. The export

- [x] 2.1 Add the client port and its implementation over `react-native-health-connect` (`apps/mobile/src/health-connect/client.ts`) (design decision 3)
- [x] 2.2 Add `exportHealthConnect({ client, now })` (`apps/mobile/src/health-connect/export.ts`): availability, permissions, paged reads, daily step totals with their own status, per-type status; confirm the time-range form `aggregateGroupByPeriod` accepts (design decisions 3, 4)
- [x] 2.3 Add the export screen (`App.tsx`): the button, the per-type status, writing the file and opening the share sheet (design decision 3)

## 3. The scrubbing tool

- [x] 3.1 Add `tools/health-connect-fixtures` with `scrub(document, { count })` and its entry point: the per-path handling table with nothing kept by default and free text and location dropped, the document's own fields, the whole-day shift, synthetic identifiers, refusal of a path with no entry (design decision 6)
- [x] 3.2 Add `basis-health-connect-*.json` to `.gitignore` (design decision 8)

## 4. Documentation

- [x] 4.1 `AGENTS.md`: the mobile project's targets in Development Tooling (`eas-build` is never run by CI, and how a dev build is made and run with `--tunnel`), and `apps/mobile` under Testing Strategy's runners where it is not already named
- [x] 4.2 `apps/mobile/README.md`: linking the project (`eas init`), building the development APK, installing it, and running the dev server

## 5. Verification

- [x] 5.1 `pnpm nx sync:check`, `pnpm nx affected -t lint typecheck test integration build e2e`, `pnpm format:check`, `openspec validate --all --strict`, `pnpm audit --audit-level high`

## 6. On the reference device

- [x] 6.1 Operator: `eas init` under `shatynskas-team`, then a `development` EAS build of this branch; install the APK on the reference device (design decision 5)
- [x] 6.2 Operator: grant the permissions, export, and place the file outside the repository (design decision 8)
- [x] 6.3 Scrub the export, completing the tool's known fields against what it holds, and commit `tools/health-connect-fixtures/recorded/reference-device.json` with its README after the operator has reviewed its diff (design decisions 6, 7)
- [x] 6.4 ADR-0001: record the five single-read findings from the export (record shapes, heart-rate sample density, resting heart rate, the writer per type, the full set of sleep stages), absent ones as absent

- [x] 6.5 Re-run 5.1's commands on the branch head after the fixtures and the ADR edit

## Workflow follow-up

- Confirm: the device export in 6.2 is the observation offered; otherwise the waiver class is "no observation can be made on staging" (design decision 9).
- Archive: delete the five single-read points from `reach-the-calibration-period`'s Open questions, pointing to ADR-0001's findings, as `docs/workstreams/AGENTS.md` directs.
- Archive on a waiver of `promote`, recorded in this change: production's API is unchanged (design decision 9).

## Ship record

- **Confirmed** (operator, 2026-11-30): the effect was observed on the reference device, not on staging. The development build of this branch read all five types and exported them, and the export holds what ADR-0001's "Device read findings" record. The merge's staging deploy was skipped, as the API is unchanged.
- **`promote` waived** (operator, 2026-11-30): production's API, database and delivery are unchanged, so nothing is promoted, and the change is archived on this waiver.
