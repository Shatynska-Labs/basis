---
kind: change
need: should
waits_on: []
waits_for: "the operator's decision on what Basis still collects for users other than her; `me`'s API for Basis (its scope step 9) reaching production"
waits_for_type: [decision, release]
design_with: [reconcile-ai-suggestion-confirmation]
workstream: none
recorded_by: "Shatynska-Labs/me project-foundation, 2026-12-07"
re_checked: 2026-12-07
---

The operator decided on 2026-12-07, while founding her private personal record `me` (`Shatynska-Labs/me`, `~/projects/shatynska/me`, `README.md`), that her food diary — meals, photos, the AI estimate of calories and macronutrients — and her lab results, weight and measurements live in `me`, and that Basis **reads that already computed data from `me`** through an API rather than collecting it itself. That moves work out of Basis's roadmap (`docs/product/05-roadmap.md`): Phase 3's `nutrition` context with its plate-assessment graph and meal reminders, and Phase 4's `results` (weight, measurements, progress photos, lab results), become, for the owner, an anti-corruption layer reading `me`'s API and crediting habits from it. Revise the PRD (`docs/product/03-prd-mvp.md`), the domain model, the roadmap and `README.md`'s scope and contexts to match, in an ADR superseding the parts of ADR-0006 and ADR-0010 that place meals and results inside Basis.

The decision left open is what Basis does for users other than the owner, who have no `me`: drop nutrition and results from Basis, keep a minimal manual entry of its own, or treat `me`-style sources as one integration among several. Basis is multi-user; `me` has one user.

- **Kind**: a change — it revises the PRD, domain model, roadmap and an ADR, and needs the operator's decision above.
- **Recorded by**: decided in `me`'s foundation; Basis's documents are Basis's to change, through its own change.
