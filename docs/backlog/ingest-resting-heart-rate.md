---
kind: change
waits_on: [sync-health-connect-from-the-mobile-app]
waits_for: "a device seen writing resting heart rate to Health Connect"
waits_for_type: [event]
design_with: []
workstream: reach-the-calibration-period
recorded_by: ingest-health-connect-metrics
re_checked: 2026-11-30
---

`metrics`' ingestion of Health Connect's resting heart rate as the `resting_hr` metric (`docs/product/04-domain-model.md` §1), added to `POST /health-connect/records` and its translation as another typed list beside the four `ingest-health-connect-metrics` ingests. The reference device wrote no resting heart rate over the week `read-health-connect-on-the-device` exported (ADR-0001, Device read findings), so its contract cannot be designed from device records as `reach-the-calibration-period` decision 5 requires. Whether it is ever written is that workstream's open question, owed by `sync-health-connect-from-the-mobile-app`, which syncs over time; once a device is seen writing it, its records, scrubbed into `tools/health-connect-fixtures/recorded/`, are this change's recorded fixtures.

- **Kind**: It owes an added requirement to `health-connect-ingestion` and a contract designed from device records not yet seen.
- **Recorded by**: `ingest-health-connect-metrics`, on the operator's decision of 2026-11-30 to leave resting heart rate out rather than design it from the library's types alone.
