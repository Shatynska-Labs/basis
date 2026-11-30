# `reach-the-calibration-period`

**Goal**: device data reaches the server through Basis's own client and idempotent ingestion, stored where its loss is not tolerated, so the calibration period can start (`docs/product/05-roadmap.md` Phase 1 outcome, PRD US-4).

**Done when**: production's `DATABASE_URL` points at the storage `choose-durable-data-storage` chose; the archived record of `sync-health-connect-from-the-mobile-app` records the operator's observation that the reference device's data reached production through the mobile client and its ingestion, and that production's `GET /me/profile` answers the device's time zone; and every step is done.

**Steps**:

1. `add-identity-profile` — the user's time zone and heart-rate zone parameters.
2. `choose-durable-data-storage` — where durable data lives, in ADR-0014.
3. `probe-the-database-before-delivery` — the infrastructure repository's probe before delivery.
4. `read-health-connect-on-the-device` — the first Expo dev build: Health Connect permissions, reading each type the ingestion takes on the reference device, and exporting the raw records to the operator, from which scrubbed excerpts become the ingestion's recorded fixtures (decision 5).
5. `ingest-health-connect-metrics` — `metrics`' idempotent ingestion behind the Health Connect anti-corruption layer.
6. `move-to-durable-data-storage` — production's own PostgreSQL container, its two off-host backups and their rehearsed restores, a copy of the shared-instance database into it, then production's `DATABASE_URL`; staging stays in its shared instance.
7. `sync-health-connect-from-the-mobile-app` — the Expo dev build setting the user's time zone from the device and syncing what it reads from Health Connect to the ingestion in the background, verified by hand under battery optimization on the reference device.
8. `retire-the-health-connect-intake` — remove Phase 0's temporary intake.

- **Not in scope**: `invite-users-to-sign-up`; ingestion keys for a third-party bridge (decision 3); the `habits` evaluation of the calibration period itself (roadmap Phase 2); provisioning Redis and Object Storage for photos (roadmap Phase 1's deployment line), which ADR-0014 decides and the phase that first uses each provisions.
- **Open questions**: the points ADR-0001's Phase 0 findings leave unverified that one read of the device answers (record shapes, heart-rate sample density, resting heart rate, the writer per type, the full set of sleep stages), owed by `read-health-connect-on-the-device`; open question 2 of `docs/product/06-risks-and-open-questions.md` (strength workout detection), resends and latency, which need sync over time, owed by `sync-health-connect-from-the-mobile-app`.
- **Opened**: 2026-10-24, by the operator, through `adopt-workstreams`.

## Decisions

**1. Health Connect, read by Basis's own client.** [ADR-0001](../adr/0001-health-connect-as-data-source.md), confirmed by Phase 0's findings: data is read from Health Connect on Android, through Basis's own Expo client after Phase 0, behind an anti-corruption layer in `metrics` (`docs/product/04-domain-model.md` §1); Phase 1's scope is `docs/product/05-roadmap.md` Phase 1, less what Not in scope leaves out.

**2. Where data lives.** [ADR-0006](../adr/0006-data-and-infra.md) and [ADR-0014](../adr/0014-durable-data-storage.md) (`choose-durable-data-storage`): production's durable data in a PostgreSQL container of Basis's own with off-host backups; staging stays in its shared instance.

**3. No third-party bridge after Phase 1.** The operator, 2026-11-08: Basis's own mobile client is the only path for Health Connect data after Phase 1, so no long-lived ingestion key is issued for a bridge, and the session-token intake HC Webhook used is retired without a replacement for it. Why: ADR-0001 already plans the bridge for Phase 0 only, and Phase 0 showed HC Webhook unreliable, closing whenever its type list was edited, so heart rate, sleep and exercise never arrived.

**4. The profile's time zone and maximum heart rate.** The operator, 2026-11-08 (`add-identity-profile` design decision 1): a user's time zone is set explicitly, from the device by the mobile client, and never inferred or defaulted, so a user without one has no local days; the maximum heart rate is a value the user enters, else the Tanaka formula from the birth year, and heart-rate zones are five fixed shares of it. Why: following the device on every sync would move day and week boundaries mid-week on a trip, and the formula lets zones work before a measured value exists.

**5. Real records before the ingestion's contract.** The operator, 2026-11-30: the ingestion's contract and its anti-corruption layer are designed from records read on the reference device through the client's own Health Connect library, not from documentation alone, so reading the device comes before ingestion and syncing after it. The raw export stays with the operator and never enters the repository, which is public; only scrubbed excerpts (dates shifted, record identifiers replaced, client record identifiers and the device's manufacturer and model removed, free text and location dropped, a few records per type, and the export week's daily step totals) are committed, as recorded fixtures. The writing app's package name and the device type are kept, since they identify an app and a kind of device rather than a person, and the ingestion may treat records by writer (operator, 2026-11-30, revised in `read-health-connect-on-the-device`). Why: Phase 0's bridge never delivered heart rate, sleep or exercise, so their shapes were never seen, and a contract designed from documentation would be revised once they were.
