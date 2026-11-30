# Tasks

## 1. The probe

- [x] 1.1 Add `tools/delivery/src/probe-database.ts`: `probeRequest` and `judgeProbe` (design decisions 1, 2)
- [x] 1.2 Add its entry point: run `ssh` with the probe key file, the host's `known_hosts` and the request on standard input; print the token, or `::error::<reason> Nothing was delivered.` and exit 1 (design decisions 1, 4)

## 2. Delivery

- [x] 2.1 `.github/actions/deliver-api/action.yml`: add the required input `probe-ssh-key`, add `PROBE_SSH_KEY` to the first step's required names, and add the probe step right after joining the tailnet (design decisions 4, 5)
- [x] 2.2 `.github/workflows/deploy.yml` and `.github/workflows/promote.yml`: pass `${{ secrets.BASIS_API_PROBE_SSH_KEY }}` as `probe-ssh-key`

## 3. Documentation

- [x] 3.1 `AGENTS.md` Deployment: every delivery probes its database first and proceeds only on `empty` or `populated`, with the key from `BASIS_API_PROBE_SSH_KEY`
- [x] 3.2 `docs/backlog/move-to-durable-data-storage.md`: the move narrows the probe to staging, and its `re_checked` date (design decision 6)

## 4. Verification

- [x] 4.1 `pnpm nx affected -t lint typecheck test build`, `pnpm format:check`, `openspec validate --all --strict`

## Workflow follow-up

- Confirm on staging: the merge's staging deploy log shows the probe step answering `populated` before the delivery, and the deploy succeeds.

## Ship record

- **Confirmed on staging** (operator, 2026-11-30): the merge's staging deploy (`9540c06`) logged `The database probe answered populated.` before delivering, and staging's `/health` named the merged commit.
- **In production** (2026-11-30): the operator promoted `97b0f96`, which includes this change; the promotion's probe answered `populated` and production's `/health` named the promoted commit.
