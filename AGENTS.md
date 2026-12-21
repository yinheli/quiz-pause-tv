# AGENTS.md

Engineering guide for agents and contributors working in this repository. Product requirements
and internal notes are intentionally not part of this repository.

## Repository map

```text
bin/                  repository scripts: verify.ts, doctor.ts, infra.ts, check-commits.ts
docker/               local PostgreSQL 18 Docker Compose
deploy/               production deployment assets (not deployed automatically)
packages/
  shared/             shared types and pure helpers (@quiz-pause/shared)
  rules/              pure TypeScript rules engine and JSON test vectors
  quiz-bank/          question bank schema, sample questions, illustrations
apps/
  site/               Vite static landing page
  api/                Bun + Hono + postgres.js + Drizzle ORM API, Valkey pub/sub, SSE, migrations
  console/            React 19 + Vite + Tailwind v4 + shadcn/ui admin console
  wx/                 native WeChat mini-program + TypeScript
  tv/                 Kotlin Android TV app (platform views, no AndroidX; ZXing,
                      kotlinx.serialization), Gradle 8.9
```

Root files include `README.md` (intentionally only the project title), `AGENTS.md` (this
contract), `moon.yml`, `.husky/` (local git hooks), `.oxlintrc.json` / `.oxfmtrc.json`,
`typos.toml`, and the workspace config.

Module boundaries are one-way:

| Module               | Owns                                                                       | Must not                                                               |
| -------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `packages/shared`    | shared types, pure helpers, copy formatting                                | touch network, database, filesystem, platform APIs, or rules decisions |
| `packages/rules`     | ledger, gate/rest/authorization state, validation, test vectors            | read the system clock directly, read or write storage, depend on UI    |
| `packages/quiz-bank` | question schema, sample bank, illustration assets                          | make rules decisions or issue requests                                 |
| `apps/api`           | families, devices, policy, sync, reports, questions, admin API, migrations | render frontend UI                                                     |
| `apps/console`       | admin login, question CRUD, read-only family/device views                  | connect to the database directly                                       |
| `apps/wx`            | parent mini-program pages and local pure logic                             | import workspace TS packages at runtime                                |
| `apps/tv`            | Kotlin rules engine, foreground service, overlay, offline ledger and bank  | depend on AndroidX or GMS                                              |
| `apps/site`          | static landing page                                                        | handle login or business state                                         |

## Runtime constraints

- WeChat `wx.request` does not support `PATCH`. Family updates use `PUT /api/family`; `PATCH`
  remains an alias for browser clients.
- The mini-program cannot import workspace TS packages at runtime. `apps/wx/src/core` mirrors the
  shared pure logic, and tests assert parity with `@quiz-pause/shared`.
- TV has no AndroidX or GMS. Its Kotlin rules engine replays `packages/rules/vectors/*.json` in
  unit tests; keep both implementations aligned through those vectors.
- `packages/rules` is pure: inject time and never read the system clock inside the engine.
- The server clock is authoritative for sync and reports; client offline replay is idempotent per
  epoch.
- TV realtime updates use SSE (`GET /api/tv/events`, device token). Mutating parent actions publish
  per-device invalidation events through Valkey when `VALKEY_URL` is set (in-process wakeups remain
  the fallback), while the TV keeps its 3-second config poll and periodic sync for reconciliation.
- Per-device controls: `strictLockEnabled` (default off) makes the hard-cap lock full-screen across
  all apps; `forceLock` is a parent-initiated immediate lock that pauses timing, overrides temporary
  unlock, and returns to normal rules when released.
- API persistence uses Drizzle ORM with PostgreSQL. Schema lives in `apps/api/src/schema.ts`,
  `apps/api/drizzle.config.ts` points at generated migrations in `apps/api/drizzle/`, and
  `apps/api/src/migrate.ts` runs `drizzle-orm/postgres-js/migrator` with metadata table
  `public.__drizzle_migrations`. Do not reintroduce hand-written SQL migration runners or
  hand-edit generated migration snapshots; keep schema and migrations in sync.
- TV encodes QR matrices with ZXing core and parses/serializes JSON with kotlinx.serialization.
  Do not reintroduce hand-written QR encoders or JSON parsers.

## Toolchain and setup

- `moon` 2.6.8 is pinned in `.prototools`; Bun workspaces cover `apps/*` and `packages/*`.
- Install dependencies with `bun install`; keep `bun.lock` in sync after dependency changes.
  Root `package.json` owns dev tooling: `oxlint` + `oxfmt` (Oxc) for lint/format and `typescript`
  for editors/tooling; type-checking uses Bun's built-in `bun check --no-script`.
- Oxc config: `.oxlintrc.json` enables TypeScript, React, import, unicorn, jsx-a11y and Oxc
  plugins with correctness rules, and ignores local-only/generated paths (local docs, agent
  state, skill lock, dependencies, `dist/`, `build/`, Gradle/Kotlin/moon caches, `.data/`,
  `bun.lock`); `.oxfmtrc.json` uses 2 spaces, 100 columns, double quotes, semicolons, LF,
  2-space tab width, import sorting and Tailwind class sorting (stylesheet
  `apps/console/src/styles.css`), leaves `package.json` key order alone, and uses the same
  ignore scope. Tailwind v4 lives in `apps/console`.
- Local PostgreSQL 18 runs via Docker Compose on `127.0.0.1:${QP_PG_PORT:-5439}` (default port
  5439, database/user `quizpause`, password `quizpause_local`). Default connection string:
  `postgres://quizpause:quizpause_local@127.0.0.1:5439/quizpause`. Local Valkey 8 runs on
  `127.0.0.1:${QP_VALKEY_PORT:-6380}` (`VALKEY_URL=redis://127.0.0.1:6380`); API SSE falls back
  to in-process wakeups and TV polling when Valkey is not configured.
- Drizzle migrations: after editing `apps/api/src/schema.ts`, generate migrations with
  `bun run --cwd apps/api db:generate` (or `bunx drizzle-kit generate` in `apps/api`) and check
  with `bun run --cwd apps/api db:check`; apply with `bun run --cwd apps/api migrate` and seed
  with `bun run --cwd apps/api seed` (`SEED_DEMO=1` adds a demo family). The current baseline
  replaced the old hand-written migrations and there is no production deployment yet, so old
  local dev databases can be rebuilt with `moon run root:db-reset` (drops/recreates the local
  `public` schema, then migrates and seeds; much faster than `moon run root:infra-reset`, which
  deletes the data directory). Both are destructive for local data.
- The TV build needs JDK 17 and Android SDK platform 35, build-tools 35.0.0, and platform-tools.
  `bin/verify.ts` picks up `JAVA_HOME`, a sdkman Java 17 install, and `ANDROID_HOME` or
  `~/Android/Sdk` automatically.
- Run `moon run root:doctor` to check the local environment; it reports what is missing and how to
  fix it.

## Commands

Root tasks:

```bash
moon run root:doctor        # check toolchain, database, JDK, Android SDK
moon run root:verify        # run every verification group (mirrors CI)
moon run root:quality       # lint + typos + commit check + script tests
moon run root:lint          # oxlint --deny-warnings && oxfmt --check .
moon run root:format        # oxfmt --write . (not run in CI)
moon run root:check-commits # validate HEAD commit message
moon run root:test-scripts  # run bin/*.test.ts
moon run root:infra-up      # start local PostgreSQL and Valkey and wait for healthy
moon run root:infra-status  # show container state
moon run root:infra-logs    # follow PostgreSQL and Valkey logs
moon run root:infra-stop    # stop the containers, keep data
moon run root:infra-down    # remove the containers and network, keep data
moon run root:infra-reset   # delete local data directory and recreate (destructive)
moon run root:db-reset      # drop/recreate local schema, migrate and seed (destructive, fast)
```

Verification subsets (same entry point CI uses):

```bash
bun bin/verify.ts --list
bun bin/verify.ts --only api
bun bin/verify.ts --only shared,wx
```

Groups: `repo`, `shared`, `api`, `tv`, `wx`, `site`, `console`. The `api` group starts local
PostgreSQL when it is not reachable outside CI, then runs check, Drizzle migration consistency
(`db:check`), migrate, seed, tests, build, and a `/health` smoke check. The `repo` group runs Oxc lint/format (`bun run lint`, i.e.
`oxlint --deny-warnings && oxfmt --check .`), typos, script tests, and the HEAD commit check.

Type-check any package or app with `bun check --no-script` (each package's `check` script does
this). Always pass `--no-script`; otherwise Bun finds the same-named `check` script and recurses.

Local development:

```bash
bun install
moon run root:infra-up
bun run --cwd apps/api migrate
bun run --cwd apps/api seed          # SEED_DEMO=1 adds a demo family
moon run root:db-reset               # local-only fast reset: schema + migrate + seed (destructive)
moon run api:dev                      # http://localhost:8789 on 0.0.0.0 for LAN testing, GET /health
bun run --cwd apps/console dev       # Vite on 5173, proxies /api to 127.0.0.1:8789
moon run site:dev                    # Vite dev server on 5173
bun run --cwd apps/wx verify:api     # optional API field-alignment check
```

Copy `apps/api/.env.example` to `apps/api/.env` to override local port, host (`HOST`, default
`0.0.0.0` for LAN testing; set `127.0.0.1` for local-only), database URL, or admin token; the
local example admin token is `dev-console-admin-token`.

Database migrations:

```bash
bun run --cwd apps/api db:generate   # drizzle-kit generate after schema edits
bun run --cwd apps/api db:check      # drizzle-kit check
bun run --cwd apps/api migrate       # apply migrations (drizzle migrator)
bun run --cwd apps/api seed          # seed questions and managed apps
bun run --cwd apps/api db:reset      # local-only schema drop + migrate + seed (destructive)
```

Project tasks (run the affected ones for the code you change):

```bash
moon run shared:check   moon run rules:check   moon run rules:test
moon run quiz-bank:check
moon run site:check     moon run site:build    moon run site:dev
moon run api:check      moon run api:test      moon run api:build       moon run api:dev
moon run console:check  moon run console:build
moon run wx:check       moon run wx:test
moon run tv:check       moon run tv:debug -- help
```

TV debug helper: `moon run tv:debug -- <command>` reads `TV_SERIAL` from the ignored
`apps/tv/.env.local`; commands include `quiz`, `advance`, `correct`, `wrong`, `dump`, `offline`,
`key`. Debug builds also shorten the challenge quiz interval to 1 minute (override with the
`quizpauseDebugIntervalMinutes` Gradle property or `QUIZPAUSE_DEBUG_INTERVAL_MINUTES`).

TV test harness: `moon run tv:test -- help` provides `setup`, `full`, `real-smoke`, `status`
and parent actions. It reads `TV_SERIAL`, `QUIZPAUSE_API_BASE_URL`, `TV_TEST_DEV_USER_ID`, and
`TV_TEST_VIDEO_PACKAGE` from the ignored `apps/tv/.env.local`; test context and screenshots stay
under the ignored `.data/` directory. `full` resets the TV app and binds it to a dedicated local
test family; `real-smoke` requires an already playing managed video and waits for a real
`timer_tick` trigger without time acceleration.

Commit messages:

```bash
bun bin/check-commits.ts --message <file-or-text>
bun bin/check-commits.ts --range <base>..<head>
```

`bun install` installs the husky `prepare` hook; `.husky/commit-msg` runs the same checker locally,
enforcing the subject format and 100-character body line limit before a commit is created. The
checker is also run for HEAD and PR/push ranges in CI.

## Definition of done

Run the checks for every module you touched, then confirm the result yourself:

| Changed area                            | Minimum checks                                                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/shared`                       | `moon run shared:check` and parity tests in `rules`, `wx`, `tv` as applicable                                                                    |
| `packages/rules` or vectors             | `moon run rules:check`, `moon run rules:test`, `moon run tv:check`                                                                               |
| `packages/quiz-bank`                    | `moon run quiz-bank:check`, `bun run --cwd packages/quiz-bank test`, plus `bun run --cwd packages/quiz-bank src/check.ts` for schema/icon assets |
| `apps/api` or Drizzle schema/migrations | `bun bin/verify.ts --only api` (runs check, migrate, seed, test, build, `/health`) and `drizzle-kit check`                                       |
| `apps/wx`                               | `bun bin/verify.ts --only wx`                                                                                                                    |
| `apps/tv`                               | `bun bin/verify.ts --only tv`                                                                                                                    |
| `apps/site`                             | `bun bin/verify.ts --only site`                                                                                                                  |
| `apps/console`                          | `bun bin/verify.ts --only console`                                                                                                               |
| root scripts, config, or CI             | `bun bin/verify.ts --only repo` and any affected group                                                                                           |
| anything before finishing a task        | `moon run root:verify` when the environment supports every group                                                                                 |

Never claim a check passed unless it actually ran and succeeded. If a check could not run, say so
plainly and explain why.

## Code style and UI conventions

- Oxc covers lint and formatting: `bun run lint` / `moon run root:lint` runs
  `oxlint --deny-warnings && oxfmt --check .`; `bun run format` / `moon run root:format` runs
  `oxfmt --write .` (not run in CI). The full-repo format write is a coordinator step; avoid
  running it unless you intend to reformat every file. Configs are `.oxlintrc.json` and
  `.oxfmtrc.json`; `.editorconfig` sets indentation and `.oxfmtrc.json` matches 2-space,
  100-column, double-quote, semicolon, LF style.
- Type-check with `bun check --no-script` (never plain `bun check` inside packages with a `check`
  script). Keep `typescript` available for editors and tooling.
- `typos --hidden --config typos.toml` checks spelling.
- Console UI uses shadcn/ui (Radix + Tailwind v4): add components through the official shadcn
  CLI/skill conventions, keep semantic tokens and existing warm palette, ensure accessible
  labels/focus, use `gap-*` rather than `space-y-*`, and do not hand-roll duplicate button,
  input, dialog, table, or alert primitives.
- Do not add comments. Code should explain itself through names and structure. The only exception
  is a non-obvious tradeoff an independent reader cannot infer from the code; comment that
  tradeoff and why it was chosen, never what the code does.
- Do not commit secrets, tokens, real AppID values, or real user data.

## Branches and commits

Branches must start with `feature/`, `bugfix/`, or `hotfix/`, followed by a short kebab-case name.

Every commit subject follows `<type>(<scope>)!: <description>`:

- Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`,
  `chore`, `revert`.
- Allowed scopes: `site`, `api`, `console`, `wx`, `tv`, `shared`, `rules`, `quiz-bank`, `ci`,
  `docs`, `deploy`, `repo`, `deps`; comma-separate multiple scopes, never invent new ones.
- Scope and `!` are optional; `!` marks a breaking contract and requires a `BREAKING CHANGE:`
  footer explaining what breaks and how to migrate.
- The description is imperative English, starts lowercase, has no trailing period, and states the
  behavior change. Aim for 72 characters; move the reason into the body.
- Add a body when the subject cannot carry the reason: the constraint it satisfies, the
  alternative it rejects, the risk it accepts. Wrap body lines at 100 characters.
- Do not add tool or AI attribution trailers.
- Merge, revert, and initial commits are exempt from the subject pattern.

Before a PR is merged, clean up its commits into the smallest set of coherent commits with
accurate messages. Remove commits that exist only to trigger CI or record debugging.
`git rebase -i` and `git push --force-with-lease` are allowed on your own PR branch for this
cleanup. Force push only that branch, always with `--force-with-lease`.

## Agent autonomy and approvals

You may do the following without asking:

- read any repository file and run any check or local build;
- start, stop, and inspect the local PostgreSQL container;
- edit code, tests, and tracked configuration;
- create a `feature/`, `bugfix/`, or `hotfix/` branch, commit to it, push it, and open a PR;
- rebase and force-push with lease your own PR branch.

You must get explicit user approval before:

- merging to `main`, or pushing directly to `main` unless the user asked for a direct change in
  the current conversation;
- deploying, publishing images, or changing production configuration or secrets;
- running destructive local operations such as `root:infra-reset`, `root:db-reset`, or deleting
  data;
- using admin merge bypasses or bypassing required checks;
- force pushing `main`, release branches, or tags (never do this).

Never force push `main`, tags, or a branch owned by someone else. Never close a PR just to
rewrite its history; keep the same PR number. When merging a PR, confirm the branch contains the
latest target branch first (`git fetch origin main && git merge-base --is-ancestor origin/main HEAD`),
and wait for configured checks to pass.

## CI

GitHub Actions runs on `ubuntu-26.04` only (never `ubuntu-latest`) with
`permissions: contents: read`. Install dependencies with `bun install --frozen-lockfile`. Jobs:
`repo`, `shared`, `api` (postgres:18 service), `tv`, `wx`, `site`, `console`, and a summary job
`ci` (`if: always()`) which is the single required check. Each job calls `bin/verify.ts` for its
group, so local and CI commands stay in one place; `repo` exercises Oxc lint/format, typos,
script tests, and commit checks. Follow a run with
`gh run watch <run-id> --exit-status` or `gh pr checks <number> --watch`; do not poll with sleep
loops.

## Documentation and public repository hygiene

- Root `README.md` intentionally contains only the project title (`# QuizPause TV`). Do not add
  overview, setup, command, or product content to it. `AGENTS.md` is the public engineering
  contract; module details belong in code or internal notes that stay out of the public
  repository.
- Keep `LICENSE` intact; the code remains all rights reserved. Third-party components retain
  their own licenses; ZXing core and kotlinx.serialization are Apache-2.0. The TV app ships its
  `THIRD_PARTY_NOTICES.md` alongside its assets; keep it current when changing TV dependencies.
- `deploy/` and the production setup are prepared but not live. Do not deploy or add production
  secrets without explicit approval and confirmed infrastructure readiness.
- This repository is public. Do not add internal product documentation, research notes, real
  secrets, real child data, production AppID values, or private infrastructure details.
