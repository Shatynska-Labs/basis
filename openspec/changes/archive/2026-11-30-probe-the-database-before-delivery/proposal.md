## Why

Each host runs the API against its `basis-api` database in that host's shared PostgreSQL instance, and nothing asks whether that database is still there before delivering. When a shared instance is reset, the first sign is the `migrate` service failing with `password authentication failed`, which PostgreSQL also reports for a stale password, so a destroyed database and a secret needing rotation look the same (`commerce-ops` lost four and a half hours to this on 2026-09-15). The infrastructure repository gives every application with a database in the shared instance a read-only probe that tells these cases apart from the host, and asks it to call the probe before delivering (`Shatynska-Labs/infrastructure` `docs/onboard-an-application.md` §4.5). Both hosts already declare `basis-api`'s probe key, and the operator stored its private halves as `BASIS_API_PROBE_SSH_KEY` in the `staging` and `production` Environments on 2026-11-30.

## What Changes

- **Every delivery probes its database first.** Before anything is delivered to a host, the shared delivery action makes one `ssh` call to that host with the probe key, sending the database password and the table `drizzle.__drizzle_migrations` on standard input, and reads the one token the host answers.
- **Only `empty` and `populated` deliver.** `window-open`, `unreachable`, `absent` and `credential-refused` stop the delivery with a message naming the token and what it means. So do a non-zero exit status, an empty answer, and any answer that is not exactly one of the six tokens. The whole answer is matched, never searched for a token.
- **No automatic retry** (operator, 2026-11-30): a refusal fails the job, and the operator re-runs it.
- **The probe key comes from the Environment.** A new required input of the delivery action carries `BASIS_API_PROBE_SSH_KEY`, which `deploy.yml` and `promote.yml` each pass from the Environment they deploy in. A delivery without it is refused before joining the tailnet, as one without the deploy key is.
- **Both hosts.** Production is also in its shared instance until `move-to-durable-data-storage` moves it, so the probe runs on both hosts. That change narrows the probe to staging (ADR-0014).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `api-delivery`: a delivery probes its database before delivering and proceeds only on `empty` or `populated`, and the probe key reaches it from the Environment.

## Impact

- Advances the workstream `reach-the-calibration-period` (step 3, `probe-the-database-before-delivery`).
- `.github/actions/deliver-api/action.yml`: a `probe-ssh-key` input, refused when empty, and a probe step before delivery.
- `.github/workflows/deploy.yml`, `.github/workflows/promote.yml`: pass `secrets.BASIS_API_PROBE_SSH_KEY`.
- `tools/delivery/src/`: the probe's request and its judgement of the answer, with their specs.
- `AGENTS.md` Deployment and `docs/backlog/move-to-durable-data-storage.md`: name the probe, and that the move narrows it to staging.
- Operator: the Environment secrets are already stored. A refused delivery is new: until now a reset shared instance failed in `migrate`.
- Compatibility: a promotion runs `main`'s delivery action, so promoting an older commit, as a rollback does, is probed too. Nothing in the image or the database changes.
