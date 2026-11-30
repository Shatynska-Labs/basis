---
kind: change
waits_on: [read-health-connect-on-the-device]
design_with: [retire-the-health-connect-intake, read-health-connect-on-the-device]
workstream: reach-the-calibration-period
recorded_by: "the backlog and workstream revision of 2026-11-08"
re_checked: 2026-11-30
---

`metrics`' idempotent ingestion of Health Connect data, translated in a driving anti-corruption layer into normalized, source-agnostic metrics (`docs/product/04-domain-model.md` §1, ADR-0001, ADR-0012 §1, roadmap Phase 1). It is what Basis's own mobile client (`sync-health-connect-from-the-mobile-app`) sends to, and what replaces Phase 0's temporary intake. The Phase 0 findings in ADR-0001 record which types the reference device provides and which points are still unverified. Its contract and translation are designed from the records `read-health-connect-on-the-device` reads on the reference device, and its tests take that change's scrubbed excerpts as recorded fixtures (`reach-the-calibration-period` decision 5).

- **Kind**: It owes a new `metrics` ingestion capability and is too large for one review sitting.
- **Recorded by**: the backlog and workstream revision of 2026-11-08, so that `retire-the-health-connect-intake` can wait on it by name.
