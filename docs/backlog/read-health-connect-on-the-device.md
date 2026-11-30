---
kind: change
waits_on: []
design_with: [ingest-health-connect-metrics]
workstream: reach-the-calibration-period
recorded_by: "the operator, 2026-11-30, splitting reading the device from syncing it"
re_checked: 2026-11-30
---

Create `apps/mobile`, the first Expo dev build for Android (Jest with `jest-expo`, per the Testing Strategy), with the Health Connect library the client will keep: request read permissions, read about seven days of each type `ingest-health-connect-metrics` takes (Steps, Heart rate, Exercise, Sleep, Resting heart rate) on the reference device, and export the raw records as JSON through the share sheet to the operator. Record what the export shows against ADR-0001's unverified points (record shapes, heart-rate sample density, resting heart rate, the writer per type, the full set of sleep stages), and commit scrubbed excerpts as the ingestion's recorded fixtures (`reach-the-calibration-period` decision 5). The raw export never enters the repository, which is public. Signing in, setting the time zone and background sync are `sync-health-connect-from-the-mobile-app`'s.

- **Kind**: It needs decisions on the mobile toolchain (Expo SDK, the Health Connect library, the build route and minimum Android SDK) and owes a delta for what the client does, and the ADR-0001 findings it records.
- **Recorded by**: the operator chose, on 2026-11-30, to read real records before designing the ingestion's contract, which `sync-health-connect-from-the-mobile-app` would otherwise have done after it.
