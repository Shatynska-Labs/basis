<!-- prettier-ignore-start -->
<!-- ai-toolkit:development-workflow 2.2.0 sha256:9e11101bf719f1e021a42ea9f2c52c735fc852b2e8aa128d1c4f5a8bffd3a5ec -->
<!-- Generated. Do not edit inside this block — it is replaced on update.
     Project-specific conventions belong outside the markers. -->

## Development workflow

The unit of work is a **change**: a feature, a modification, or a decision with design content, carried from proposal to record. These rules describe its life in three stages — `plan`, `build`, `ship` — and what holds throughout.

Work too small to be a change — a typo, a one-line correction with nothing to specify — skips `plan`. It does not skip `ship`: nothing reaches production except by merging and a promotion.

These rules assume this project has a remote, pull requests, continuous integration, a staging deploy triggered by merging to the trunk, a production deploy triggered deliberately, and OpenSpec for its change records, and that more than one session may work on it at once.

### Your branch and working tree

A change gets one branch and one working tree and keeps both from proposal to record. Cut the branch from the freshly fetched trunk; put the working tree at `.worktrees/<name>`.

_Claude Code binding:_ `EnterWorktree` places working trees under `.claude/worktrees/` and will not enter one elsewhere.

Several sessions may work on one change, one after another and never at the same time. A session resuming a change enters the working tree that change already has.

Fetch the trunk periodically throughout, and bring it into the branch rather than meeting it at the pull request. Before the branch is pushed, rebase onto it. After, merge it in: a rebase then needs a force push over a branch under review, where a merge does not.

**Provision before relying on any verification result.** A new working tree carries tracked files only: no ignored configuration, no installed dependencies, no build artifacts, no share of external state. **Verification that cannot reach what it needs skips and reports success rather than failing**, so an unprovisioned run is indistinguishable from a passing one. Until provisioning is complete, report verification as **not run, and why**.

Provisioning is complete when every step this project names has been reached, not the first. Reach that state rather than asking whether an earlier session already did; each step is safe to repeat.

**Where verification writes to a shared service, take your own namespace within it**, named deterministically from your working tree, and bring it to the project's initial state whether or not one already exists under that name. Check for the service before reporting it unavailable. Nothing here reclaims a namespace; they accumulate.

Where this project binds these two rules to a particular service, the binding is an adjacent section of this file; read it as part of them.

### Reporting where the change stands

On entering a working tree, before anything else, and again as the last thing said before stopping, report the change's status as one line, in this exact form, with `|` as a plain-text field separator without header rows:

`| <workstream> | <change> | <stage> | <task progress> | <commits> |`

For example: `| none | some-change | plan:explore | 0/0 | 1 |`

The workstream is the open one whose steps name the change; else the workstream its proposal names; else the one its backlog entry names; else `none`.

Each field is a short value, not a sentence — nothing else belongs on that line.

Derive the report from the repository where you can — the change's own artifacts, the commit log, the forge, and an actual run of the verification. Where a fact is in none of them, ask rather than assume it.

**The stage names a state, never an act.** The acts are the transitions between them, and the sections below walk them in order — some together, where one act follows another with no decision in between:

```
plan:   explore · draft · review · fix · approve · commit · derive tests
build:  apply · verify · review · fix
ship:   open pr · merge · deploy staging · confirm · promote · deploy production · smoke · archive
```

A state is `<family>:<transition>ing` while that transition runs and `<family>:<transition>ed` once it has happened — `plan:drafting`, `build:applying`, `plan:approved`, `ship:merged`. Two reorder: `plan:tests-derived` and `ship:pr-open`. Add `blocked:<what>` and `abandoned` at any point.

`ship` has two `deploy` transitions, so neither derives its state from `deploy` alone: they are `ship:deploying-staging` / `ship:deployed-staging` and `ship:deploying-production` / `ship:deployed-production`. The two transitions between them are `ship:promoting` / `ship:promoted` and `ship:smoking` / `ship:smoked`. `ship:confirmed` means the effect was confirmed on staging.

Always write the family prefix: `plan:reviewing` and `build:reviewing` dispatch different reviewers.

### plan

**explore** — a change with no proposal yet. Auxiliary artifacts such as a handoff may exist.

**draft** — use a specification-driven change process for non-trivial features, changes and significant architectural decisions. Do not begin implementing without a proposal recording what is intended and why. A change's artifacts are read before implementation, not written afterwards to describe what was done.

Where a workstream in `docs/workstreams/` names this change among its steps, or the change serves one's goal, the proposal names that workstream; otherwise it states that the change advances none. Where the change is one of several a goal needs and no workstream holds them, propose opening one, as that directory's `AGENTS.md` directs.

**review → fix → approve** — dispatch review against the complete artifact set, with the workstream its proposal names, never a package still being written. Fix and re-review until the verdict permits proceeding, bounded at six rounds; on reaching it, report where the loop stands and what is outstanding, and ask before continuing. A conditional pass is permission conditional on the fixes it names: apply them and continue without a further round. Where the reviewer judges the concept unsound rather than the artifacts defective, stop and raise it immediately, whatever the count.

_Claude Code binding:_ dispatch `ai-toolkit:change-plan-reviewer` once every artifact the change calls for is complete, supplying the workstream's file where the proposal names one. Do not use `/code-review` for this gate — it reads a diff, and at this point there is none. On `FIX REQUIRED` fix and re-dispatch; on `CONDITIONALLY APPROVED` apply the `[MINOR]` fixes and continue; on `APPROVED` continue; on `REJECTED` stop and raise it.

**commit** — commit the approved plan before tests are derived from it; the tests map to that baseline.

**derive tests** — have an author other than whoever writes the implementation derive tests from the approved specification deltas, not from implementation code. That author needs this project's test command and test-path glob, and the location of its shared test arrangement where it has one — the test code its tests take builders, fixtures, fakes and stubs from; all are in this project's own conventions.

A stated exemption applies where this project's rules name one for a class of change, and the reason is given when it is used. A change declaring no specification deltas owes no new tests, only that the suite stays green.

_Claude Code binding:_ dispatch `ai-toolkit:change-test-writer` after the verdict permitted proceeding, any conditions were applied and the plan was committed — and before implementing.

### build

**apply** — implement only once two things hold: a commit holding the approved plan, which follows the verdict that permitted proceeding, and the derived tests — or the stated exemption that excused them. Where either is absent, take the missing step rather than starting and noting the gap. Work too small to be a change skipped `plan` and has neither to hold. Before implementing, read `docs/backlog/` for entries the scope rule would let this change fold in, and take each as folded-in work whose commit names the entry; leave the entry itself to the archive step.

Where the test author declared arrangement locally because the shared test arrangement lacked it, the change's test plan lists each such entry. Deal with every entry in this change, before `build`'s review, and record its disposition against the entry: **promote** it — add it to the shared test arrangement, or extend the near-miss the entry names, and move the derived tests that declared it onto it — or **keep** it local and record the reason. A local copy drifts from the interface it stands in for, and later tests import it from the test file that declared it. Moving derived tests onto promoted arrangement is permitted: change only where a test takes its arrangement from — remove the local declaration, import from the shared arrangement, adapt to its constructor — and never what the test asserts. Where this project's conventions record no shared arrangement's location, whether they state it has none or are silent, keep every entry with that reason; creating a shared arrangement, or recording where one lives, is a decision about the project's testing strategy, not a step of this change.

**verify** — run the verification relevant to the change: tests, type checking, linting, formatting, a build, whatever this project's conventions require. Do not report a change as complete without having run it.

**review → fix** — have an independent reviewer read the diff against the change's own specification: each requirement implemented, the implementation matching what the specification describes, the derived tests covering what changed, no unrelated scope, this project's conventions followed. This review reads code; the review in `plan` reads artifacts.

**Commit the implementation before dispatching, and review the committed diff rather than the working tree's uncommitted state.** A reviewer establishing that a check really catches what it claims to has to make that check fail, which means writing to the tree it is reviewing — sound review, not misbehaviour — and it undoes such a write with version control's own restore, which reinstates the *committed* content rather than the content the write displaced. Over uncommitted work those two are different, and the difference is discarded in the one way nothing notices: no stash, no reflog, and a working tree that afterwards looks cleaner rather than dirtier. Committing first makes the baseline true, so the same restore is exact. Instructing the reviewer not to write is not the guard it appears to be — it dispatches tooling of its own, which its instructions do not reach.

Dispatch against a diff that already passes verification. Re-review only where the fixes were substantial enough to warrant it, bounded at three rounds; past three, report where the loop stands and ask rather than dispatching a fourth. A review judging the implemented change unsound rather than defective exits immediately and is raised.

_Claude Code binding:_ run `ai-toolkit:change-code-reviewer` over the change's committed diff. On `FIX REQUIRED` fix, and re-dispatch where the fixes were substantial, within three rounds, or otherwise continue; on `CONDITIONALLY APPROVED` apply the `[MINOR]` fixes and continue; on `APPROVED` continue; on `REJECTED` stop and raise it.

### ship

Nothing ships from a local machine. Never run the deploy command locally against either host — a change reaches staging by merging, and production by a promotion the operator triggers, and by nothing else. Triggering a workflow is not deploying: it asks the forge to run a job and does not touch a host. Local credentials for production, where they exist at all, are for reading — a plan, a status, a log — and not for applying.

Every change reaches the trunk through pull requests, and takes at least two. A repository's first commit reaches the trunk directly, because there is no commit before it for a pull request to merge into, and no other commit does. Begin once verification passes on the branch head and `build`'s review has cleared.

**open pr → merge → deploy staging** — open the pull request, let continuous integration run, and wait for the operator's confirmation that it merged and that staging's deploy is healthy. Do not infer a merge, a deploy or a confirmed effect from a green pull request, an approval, or silence.

_Claude Code binding:_ write the pull request's title and description with `ai-toolkit:commits-and-pull-requests`.

**confirm** — a healthy deploy is not the change working, and this is where the change is shown to work. Propose how the effect can be observed on staging — what to look at, what provokes it, what result would mean it worked — and wait for the operator's confirmation. Staging is where an effect can be provoked safely, against data made for the purpose.

Two classes cannot answer that gate and are waivable. Say so plainly, name the class, and wait for the operator to waive it; record the waiver in the change's own artifacts — the record is archived on the strength of it, and waiving your own gate is not the confirmation this step exists to obtain. Where a successor is intended, the waiver names its backlog entry or the branch it was opened on:

- no observation can actually be made — a refactor, a dependency bump or an internal cleanup with no externally observable effect, and equally an observation you proposed that turns out not to be performable;
- a change that was the wrong change: its observation was made, its effect is absent, and it is not to be corrected in place.

A recorded waiver completes **confirm**: `ship:confirmed`, which names confirmation on staging, is true of a waived change.

**promote → deploy production → smoke** — production runs what staging has already run, and reaches it only when a person promotes that commit. Propose the promotion and do not trigger it silently. A confirmed staging effect does not establish that production has received it. Production's own gate is the smoke check the promotion runs, not a second `confirm`: wait for the operator's word that the promotion completed and its gate passed.

A promotion whose smoke check fails leaves production running the promoted image. That is not a delivered change: it re-enters at `build`'s review gate like any other defect, and the immediate remedy, promoting the previous commit, is the operator's.

Production runs behind the trunk by every merge not yet promoted. That is the pipeline working, not drift. The previous release a change must stay compatible with is the one production runs, not the trunk's last merge, because rollback is a promotion: open a change that removes what the previous release uses only once production runs a release that no longer uses it.

**archive** — once the effect is confirmed on staging or the gate waived, **and the change is in production**, bring the branch back to the freshly fetched trunk, commit the change's specification record there, and open a pull request for it: the last of the change's pull requests. The work is on the trunk by now, however it was merged, so bringing the branch back to it discards nothing. Before opening that pull request, re-read `docs/backlog/` for the entries this change completed, made obsolete, unblocked or made stale (including entries naming files or specifications it touched, not only entries naming it) and update each as its `AGENTS.md` directs, in the commit that carries the record. Where the change advanced a workstream, re-read it the same way: place the entries that name it and that no step names, revise the steps the change made obsolete, and archive it once what finishes it holds, as `docs/workstreams/AGENTS.md` directs, in the same commit.

_Claude Code binding:_ carry out the entries' part of this re-read with `ai-toolkit:backlog`'s **sweep**.

A change confirmed on staging and never promoted is not archived: its record would say a thing is delivered that production has never run. Where a change is deliberately not going to production — a documentation-only merge is the ordinary case — say so and archive it on the operator's word, which is a waiver of **promote**, distinct from a waiver of **confirm**, and is recorded the same way.

Two is a floor. Where a deploy is unhealthy, the smoke check fails, or the effect is absent through a defect, the change is not delivered and its record is not written: fix it and re-enter at `build`'s review gate; the fix takes a pull request of its own.

**then remove the branch and the working tree** — once the record has reached the trunk through its own pull request, every other pull request the change opened has merged, and nothing uncommitted or unpushed remains. **Read a merge from the pull request's state, not from branch ancestry** — a squash or rebase merge leaves no ancestry to read.

An abandonment recorded in the change's own artifacts, stating that the change is abandoned and its work not wanted, replaces both merge conditions and the unpushed one, but not the uncommitted one. Commit the record before reading the gate.

Remove the branch locally and on the remote, and the working tree from the repository's main working tree rather than from inside the tree being removed. Nothing here removes the namespace.

### Throughout

**Commits.** Prefer small, focused commits over large ones bundling unrelated concerns. After a meaningful milestone, proactively create a commit rather than waiting to be asked. Before committing: look at the diff, run the verification relevant to what changed, and check that no secret or unintended file is included.

While applying, the derived tests fail by design until the implementation is complete, so the verification above cannot pass and a hook running it blocks the commit. Commit with `--no-verify`, and read that failure as expected rather than as a defect. It suspends the pre-commit check, not the gate: `verify` still runs before any completion claim.

**Scope.** Prefer changes small enough to review in one sitting; where one grows to cover multiple independent concerns, consider splitting it. Implement only what belongs to the change in progress, with one exception. **Fold in** work noticed along the way where it touches only files the change edits for its own work, or their direct tests; owes no specification delta and no decision from the operator; and is small — a defect, a test correction, a documentation or naming fix, about a screen of diff. Give it a commit of its own whose message says it is folded in, and name it in the pull request's description. Anything else noticed along the way becomes a separate proposed change.

**A second change surfacing.** You work on one change at a time. Work you identify that the scope rule does not fold in is a second change: record it before doing anything else about it.

- Where the change in progress **depends** on it: record the dependency and the wait in the current change's own artifacts, then at most open the identified change and recommend it be continued in a separate session.
- Where it **does not**: record it in `docs/backlog/`. That is what is owed; opening the identified change instead is the option.

_Claude Code binding:_ record an entry with `ai-toolkit:backlog`'s **record**.

*Opening* one means a branch of its own and a `handoff.md`, with no proposal — why the change was identified, what bears on it, and what it must not undo. Place it in the new change's own directory in this project's change-record layout — for OpenSpec, `openspec/changes/<name>/handoff.md`. The session that takes it up writes the proposal. Commit that branch at once: the session that opened it is not returning to it, so no later commit of its own will carry the handoff.

Such a branch is created and left: it takes no working tree and does not become the branch this session works on.

`docs/backlog/` holds identified changes, one file per entry, each the separate proposed change the scope rule calls for, recorded rather than opened. It sits outside any change, because a note kept inside one is archived with it: it is the change succeeding, not the session ending, that would lose it. Its `AGENTS.md` states how an entry is written and when it is deleted.

**A workstream's plan.** An independent reviewer checks that a workstream's steps reach what it is for, agree with what it has decided and leave out what it leaves out, and that what finishes it can be observed. This happens before the commit that opens it, and before a commit whose edit adds or removes a step, changes what a step does, or changes what the workstream is for, what finishes it, what it leaves out or what it has decided, whether or not the edit belongs to a change. A commit holding several such edits takes one review. Renaming or reordering steps, adding to what the workstream knows, and archiving it take none, and it adds no stage to a change. Fix and re-review until the verdict permits proceeding, bounded at six rounds; on reaching it, report where the loop stands and what is outstanding, and ask before continuing. A conditional pass is permission conditional on the fixes it names: apply them and continue without a further round. Where the reviewer judges the concept unsound rather than the plan defective, stop and raise it immediately, whatever the count. A fix that changes the plan's substance rather than its wording is the operator's to decide; where the operator decides to leave a defect, commit on that word and say so.

_Claude Code binding:_ dispatch `ai-toolkit:workstream-reviewer`. On `FIX REQUIRED` fix what is the session's to fix, take the rest to the operator, and re-dispatch unless the operator left what remains; on `CONDITIONALLY APPROVED` apply the `[MINOR]` fixes and continue; on `APPROVED` continue; on `REJECTED` stop and raise it.

**Assumptions.** Do not silently invent a requirement that was not stated and cannot reasonably be inferred; where an important decision cannot be inferred, ask rather than guess. Record significant decisions in this project's own artifacts rather than in conversation history alone.

**The repository is the source of truth.** Do not rely on earlier conversation context for information the repository itself can supply. Prefer reading a file, a spec or a commit over recalling what a previous exchange said about it.

**Markdown prose.** Do not hard-wrap prose. Keep each paragraph on a single line whatever its length. Use a line break only where Markdown's own structure requires one.
<!-- /ai-toolkit:development-workflow -->
<!-- prettier-ignore-end -->

<!-- prettier-ignore-start -->
<!-- ai-toolkit:test-plan v3 -->
<!-- Copied from ai-toolkit's rules/test-plan.md. Do not edit inside this block — it is replaced on update.
     Project-specific conventions belong below the closing marker. -->

## Read the test plan before implementing

If an OpenSpec change has been passed to `change-test-writer`, its change root carries a `test-plan.md` alongside `proposal.md`, `design.md`, and `tasks.md`. Read it before implementing.

`test-plan.md` is not an artifact the OpenSpec schema defines, so it is not among the files `openspec instructions apply` surfaces automatically — finding it takes a deliberate look at the change root, not a step the tooling takes for you.

It names, per task, which tests must go from failing to passing, which existing tests are now obsolete and why (never edited or deleted — that judgment is yours), and any project questions the agent couldn't resolve on its own.

Its **Missing shared arrangement** section lists the builders, fixtures, fakes and stubs the agent declared inside its own test files because the project's shared test arrangement lacked them. Deal with each entry in the same change: promote it into the shared test arrangement and move the derived tests onto it, or keep it local with a recorded reason. Write the disposition — promoted, or kept and why — against the entry in that section; it is where review looks for it. Moving derived tests onto promoted arrangement changes only where they take their arrangement from, never what they assert.
<!-- /ai-toolkit:test-plan -->
<!-- prettier-ignore-end -->

<!-- ai-toolkit:project-foundation -->

## Testing Strategy

Tests are written at the lowest level that can show the behaviour; the `domain` layer carries most of them.

- **Unit tests sit beside the file they test**, as `*.spec.ts` / `*.spec.tsx`: domain (pure, no database, framework or clock — time is passed in), application handlers (in-memory fakes for ports, including the graph ports), LangGraph.js graph adapters (fake model, no network), ACL translation (recorded fixtures for Health Connect, the monobank webhook and the AI provider; no live external calls), web and mobile components.
- **Integration tests live apart**, in `tests/integration/**/*.integration.spec.ts` of the library or app they test (`libs/<context>/<lib>/`, `apps/api/`): driven adapters against real PostgreSQL and Redis through Testcontainers, one throwaway instance per run. That per-run instance is this project's namespace under the workflow's shared-service rule; verification never uses the `docker compose` services, which are for manual local development only. A project opts into the `integration` target (`nx.json` `targetDefaults`) with an empty `integration` entry and a `vitest.integration.config.mts` whose `globalSetup` starts the run's server with `startPostgres()` from the shared test arrangement, which does not catch a failed start; its `vitest.config.mts` excludes `tests/integration/**`. Specs take a database of their own with `freshDatabase(inject('postgresUrl'))` (`apps/api` is the worked form).
- **API end-to-end tests** live in `apps/api-e2e/`: supertest against the built app, started with a `DATABASE_URL` where nothing listens; none needs a database yet, so the suite starts no Testcontainers.
- **Runners:** Vitest for libraries, `apps/api` and `apps/web`, compiling Nest code through SWC (`unplugin-swc`); Jest with `jest-expo` for `apps/mobile`.
- **Not automated:** Health Connect permissions, background sync and battery-optimization behaviour are verified by hand on the reference device.
- **AI quality is evaluated, not gated:** Langfuse datasets and evals measure plate-assessment and weekly-review quality; they are not part of the CI gate.

**Test command:** `pnpm nx affected -t test` (CI), `pnpm nx run-many -t test` (whole suite); integration: `pnpm nx affected -t integration` (needs Docker); API end-to-end: `pnpm nx e2e api-e2e`.

**Test-path glob:** `{apps,libs,tools}/**/*.spec.{ts,tsx}`, excluding `**/*.integration.spec.ts` and `apps/api-e2e/**` (the `test` target); end-to-end: `apps/api-e2e/**/*.spec.ts` (the `e2e` target); integration: `{apps,libs}/**/tests/integration/**/*.integration.spec.ts` (the `integration` target).

**Shared test arrangement:** `libs/shared/testing` (`@basis/shared-testing`, `scope:shared`, `type:testing`). Only specs, `tests/` and test or lint configuration may import it (ESLint reports any other import), and it depends on no other workspace library, so it holds generic helpers only. It holds the Testcontainers PostgreSQL helpers; other arrangement enters when a second spec needs it, and a fake of a port stays declared in the spec that uses it, listed in `test-plan.md`, until a change decides where such fakes live.

## Development Tooling

- **Node.js 24 LTS** (`.nvmrc`, `engines`); **pnpm** pinned through `packageManager` and Corepack. pnpm's settings live in `pnpm-workspace.yaml`, not `.npmrc`: exact versions, a refused install on the wrong Node major, `allowBuilds` for the dependencies that may run install scripts, and pnpm's minimum release age, which a too-new release is waited out under rather than excluded from.
- **TypeScript `strict`**; `experimentalDecorators` and `emitDecoratorMetadata` only in projects compiling Nest code.
- **ESLint** flat config with the Nx and typescript-eslint presets and `@nx/enforce-module-boundaries`. ESLint stays the linter even though NestJS 12 generates oxlint: the boundary rule exists only for ESLint. Boundary violations are fixed, never silenced with `eslint-disable`.
- **Prettier** for formatting, except backlog entries (`docs/backlog/*.md` in `.prettierignore`), whose frontmatter form `docs/backlog/AGENTS.md` states and `singleQuote` would rewrite.
- **Nx targets:** `lint`, `typecheck`, `test`, `integration`, `build`, `e2e`.
- **Mobile:** `apps/mobile` is an Expo app (SDK 58, ADR-0002) in the Nx graph through `@nx/expo`, whose EAS build is the target `eas-build`, named so that CI's `build` never starts one; CI runs its `lint`, `typecheck` and `test` only. A development build is made from a terminal (`pnpm nx run mobile:eas-build -- --profile development --platform android`) under the Expo account `shatynskas-team`, and the dev server runs with `--tunnel`, since a phone seldom reaches WSL 2's network. `apps/mobile/README.md` has the steps. Metro resolves pnpm's isolated install; nothing is hoisted (`read-health-connect-on-the-device` design decisions 1, 2, 5).
- **CI:** GitHub Actions (`.github/workflows/ci.yml`). `check`: `pnpm nx sync:check` and `pnpm nx affected -t lint typecheck test integration build e2e` with `nrwl/nx-set-shas`, then `pnpm format:check`, `pnpm audit --audit-level high` and `openspec validate --all --strict`. `secrets`: gitleaks over the full history, from a checksummed release binary. `commits`: commitlint over a pull request's commits. CI is the authority; no local hook is.
- **Hooks** (husky, installed by `pnpm install`) catch failures before CI does, and are not a gate: `--no-verify` skips them, and a clone that never ran `pnpm install` has none. `pre-commit` runs lint-staged (ESLint and Prettier on staged files), gitleaks if it is installed, `openspec validate` when records are staged, and `lint`, `typecheck` and `test` over the projects the staged change affects. `pre-push` runs `lint`, `typecheck`, `test`, `integration` and `build` over the projects the push affects against `origin/main`, judging the push only when it is one ref at `HEAD` with a clean working tree. `commit-msg` runs commitlint.
- **Documentation-only changes stand down.** `tools/change-scope` is the one declaration of what is documentation: Markdown anywhere, or YAML under `openspec/`. Where every changed path is documentation, the hooks and CI skip the project checks and say so; Prettier, `openspec validate`, gitleaks and commitlint still run. Anything the classifier cannot judge receives the full checks. **A change that makes code, a test or a build read, import, bundle or copy a Markdown file adds that file to `DOCUMENTATION_EXCEPTIONS` in `tools/change-scope/src/docs-only.ts`**, or edits to it will stand down unchecked.
- **Dependencies:** Dependabot opens weekly grouped npm updates and monthly GitHub Actions updates. An advisory with no fixed release is ignored in `pnpm-workspace.yaml` `auditConfig.ignoreGhsas`, with its reason beside it; the audit level is never lowered.
- **Local services:** `docker compose` for PostgreSQL, Redis and Langfuse, for manual development only; verification uses Testcontainers.
- **Migrations:** drizzle-kit, one history owned by `apps/api` (`apps/api/drizzle.config.ts`, `apps/api/migrations/`); generate with `pnpm nx run api:db-generate`, apply with `node apps/api/dist/migrate.js` and `DATABASE_URL` set. See `apps/api/README.md`.
- **Commits:** Conventional Commits, enforced by commitlint.

## Provisioning

A new working tree is provisioned when every step below is reached; until then, verification is reported as not run. Each step is safe to repeat.

1. Node.js from `.nvmrc` on `PATH` (`nvm use`; where a global npm `prefix` stops `nvm use`, put `~/.nvm/versions/node/<v24>/bin` first on `PATH`). The hooks run under the Node on `PATH` when Git invokes them, so it must be 24 there too.
2. `corepack enable`, so `pnpm` is the version `packageManager` pins.
3. `pnpm install --frozen-lockfile`, which also installs the hooks.
4. Optionally, `gitleaks` on `PATH`, for the local secret scan; CI runs it regardless.

<!-- /ai-toolkit:project-foundation -->

## Deployment

Two hosts: `main-staging` and `main-production`. A merge to `main` builds the API's image once and deploys it to **staging** (`.github/workflows/deploy.yml`); production is reached only when the operator **promotes** a commit staging has already run, as the same image by digest (`.github/workflows/promote.yml`). Rollback is a promotion naming an earlier commit (`move-api-deploys-to-staging-with-promotion` design decision 1).

**This narrows the workflow block's `ship`, and where the two differ this section holds.**

- **Never trigger a promotion.** A promotion is the operator's act: propose it — the commit, and `gh workflow run promote.yml -f commit=<full sha>` — and wait.
- **deploy staging** — its job fails unless staging's `/health` names the merged commit.
- **smoke** — the smoke check is the promotion's own wait for production's `/health` to name the promoted commit; there is no other.
- A promotion runs from `main` only, and is refused unless GitHub's `staging` deployment records hold a success for the commit with no later failure.
- **The probe.** Before anything is rendered or delivered, every delivery asks the host's read-only probe whether its `basis-api` database is present (`Shatynska-Labs/infrastructure` `docs/onboard-an-application.md` §4.5), with the Environment secret `BASIS_API_PROBE_SSH_KEY`, and proceeds only on `empty` or `populated`; `window-open`, `unreachable`, `absent`, `credential-refused` and anything else fail the delivery at once, naming the answer, and the operator re-runs it (`probe-the-database-before-delivery` design). It covers the shared instance only, so `move-to-durable-data-storage` narrows it to staging.
- **The database.** Each host runs the API against its own `basis-api` database in that host's shared PostgreSQL instance, holding only data whose loss is tolerable. Production's durable data moves to a PostgreSQL container of Basis's own, backed up off-host, once `move-to-durable-data-storage` in `docs/backlog/` has rehearsed its restore (ADR-0014); staging stays in its shared instance. Every delivery runs the one-shot Compose service `migrate` (`node dist/migrate.js`, same image) before `api` starts, so a failed migration fails the delivery and leaves that host's API stopped. The delivery renders `DATABASE_URL` from the Environment secret `BASIS_API_DATABASE_PASSWORD`, which only the infrastructure repository's provisioning recipe writes (`Shatynska-Labs/infrastructure` `docs/onboard-an-application.md` §3.2, `app=basis-api`), once per Environment, and which is also how it is rotated; a delivery without it is refused. Migrations are forward-only: a rollback by promotion runs older code against the newer schema, so a schema change stays compatible with the previous release (`add-persistence-skeleton` design).

## Conventions

Product principles are in [`docs/product/01-vision.md`](docs/product/01-vision.md#principles); read them before any change touching product behaviour. The `excused` cap is in `docs/product/04-domain-model.md` §3.

- **Time.** Timestamps carry a time zone; a user's day and week (Mon–Sun) are computed in that user's local time zone (`docs/product/04-domain-model.md` §4, `docs/product/03-prd-mvp.md`).
- **Day boundaries.** Sleep belongs to the day it ended; a day closes the next morning, to allow for sync latency, its status provisional until then, and a closed day is recalculated, and flagged, if late data arrives (`docs/product/04-domain-model.md` §3).
- **Ownership.** Every user-owned entity carries a reference to its owning user; nothing global is tailored to a particular user. The reference to the owning user is persisted; its field and column name are the schema's (`Share.ownerId` in `docs/product/04-domain-model.md` §8 is one, beside `viewer.userId`, which is not).
- **Metrics.** Metrics are normalized and source-agnostic; each source reaches them through its own adapter (`docs/product/04-domain-model.md` §1).
- **Vocabulary.** "Domain" is used only in the DDD sense; spheres of habits — health, household, finances — are life areas (ADR-0010).
- **Secrets.** Secrets (bank tokens, API keys) are encrypted and never logged.
- **Deterministic logic lives in code, not in the LLM.** A graph does only what needs content understanding (meal photos, weekly reviews); deterministic decisions such as the plate score and the bounds of a goal change stay in `domain` (ADR-0007, ADR-0012 §1). An AI assessment is always correctable, and a suggested goal change takes effect only after the user accepts it (vision principle 7, PRD US-13 and US-15, `docs/architecture/context-map.md`). Whether other AI output, such as a plate score, needs confirmation before it applies is open: `reconcile-ai-suggestion-confirmation` in `docs/backlog/`.
- **Language.** Code, comments, commit messages and documentation are in English.
