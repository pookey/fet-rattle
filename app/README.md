# Timetabler: the FET web app

A multi-user web app for school timetables, built on the FET 7.14.1 engine (`fet-cl`). Design:
`docs/design/webapp.md`; phases W0 to W7 in `PLAN.md`; what is done and checked: `docs/status/W0-W1.md`.

Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

## Run it on a Mac (or any machine with Docker)

    cd app
    docker compose up --build -d      # the first build compiles FET from source, five times over: about 25 minutes
    open http://localhost:8080

Sign in with any name and email (the development sign-in: only for trying it on your own machine), then
**Try an example** to import one of FET's own example timetables, and **Generate**.

- Stop it: `docker compose down`. The data stays in the Docker volume `timetabler_data`; `docker compose down -v` deletes it.
- Another port: `PORT=8090 docker compose up -d`. More CPU for generating: `WORKER_CPUS=4 docker compose up -d`.
- Each generation can use one of three engines (a fourth can be turned on), chosen on the Generate page: see "Engines" below.
- To show where the source is (AGPL section 13), set `FET_SOURCE_URL` to the repository's address.

## Engines

The first three are FET 7.14.1's command-line program, and check every rule with FET's own code. A timetable shows which one made it.

| On the page | Program | What it is |
|---|---|---|
| Faster FET (the default) | `fet-cl` | With `patches/fet-7.14.1`: the same timetables as the original for the same seeds, about 2.4 times as fast (`docs/status/fet-build.md`) |
| Original FET | `fet-cl-original` | As published, with FET's own build options |
| New search | `fet-cl-search` | Also with `patches/fet-7.14.1-search`: about 6.4 times as fast as the default in our tests, with other timetables (`docs/status/fet-search.md`) |
| Rattle search (experimental, off) | `fet-cl-rattle` | FET's program with the search done by `fet-rattle-search`, our port in Rattle: the same timetables as New search, usually a little faster (`docs/status/rattle-engine.md`) |

They stand side by side in `/usr/local/bin`. `FET_CL` gives the default one's path, and the others are looked for beside it.

The fourth is only offered with `FET_RATTLE_ENGINE=true`, and only on an x86-64 processor with AVX2 (not on a Mac with an Apple chip). It is off because Rattle's
makers call it a research preview, not security audited, and say it shouldn't be used for production. The proofs say that the search never crashes, not that its
timetables are right; that rests on our comparisons with New search.

## Signing in

Out of the box anyone who opens the page signs in by typing an email (`FET_DEV_SIGNIN=true`). Before anyone else uses it,
turn that off and set up at least one real way in, in `app/.env` (git-ignored; never commit it), then `docker compose up -d`:

    FET_DEV_SIGNIN=false
    FET_PUBLIC_URL=https://timetables.example.org      # the address people open; sign-in comes back to it
    FET_SECURE_COOKIES=true                            # when that address is https
    FET_ADMIN_EMAILS=you@example.org                   # may make organisations and suspend them; can't open their timetables
    # Google or Microsoft accounts (OpenID Connect). Callback to register: FET_PUBLIC_URL/api/v1/sign-in/oidc/ID/callback
    FET_OIDC=[{"id":"google","name":"Google","issuer":"https://accounts.google.com","clientId":"...","clientSecret":"..."}]
    # A six-digit code by email, for anyone without such an account
    FET_SMTP_URL=smtps://user:password@smtp.example.org:465
    FET_MAIL_FROM=Timetabler <timetables@example.org>

For Microsoft, the issuer is `https://login.microsoftonline.com/TENANT-ID/v2.0` and the entry needs `"trustEmail":true`
(Microsoft sends no `email_verified`; the school's administrator sets the addresses). `FET_MAIL_DIR=/data/mail` writes
emails to files instead of sending them, for trying it out.

The administrator signs in, opens **Admin**, makes the school's organisation and becomes its owner; on **People** they
invite the school's own owner, make them owner, and leave. Owners invite everyone else by email as owner, editor or viewer.

## Impossible timetables

FET's search never concludes that a timetable is impossible: it tries until the time runs out. So the worker also runs a check beside FET
(`oracle/cpsat/why.py`, on the free OR-Tools solver). If it can prove that the rules clash, the Generate page names the few rules and lessons that do.
FET goes on until you stop it. To see it, import a file from `samples/` and follow `samples/README.md`.

- It covers the Official and Terms modes and about 90 kinds of rule. For anything else the page says "Not supported yet" and what it is.
- It starts 3 seconds after FET, and on one processor it slows FET down while it looks (8 to 30 seconds, by the time limit).
- `FET_CHECK_MEMORY_MB=300 docker compose up -d` makes it give up at 300 MB instead of 450. FET isn't affected when it does.

## Backups

The app copies its database once a day (SQLite's own online backup, then checked) into `app/backups/` on this machine, and keeps
the newest 14. Copy that folder somewhere else now and then, such as an external disk or cloud storage: a backup on the same
machine doesn't help if the machine is lost. `FET_BACKUPS=/some/folder` puts them elsewhere, and `FET_BACKUP_HOURS` changes how
often. `docker compose logs api | grep backup` shows each one, or why one failed.

A backup leaves out FET's own files (its HTML pages, CSV and XML) of each generation that isn't published, which are most of
the database: generating again with the seeds shown gives them back. Timetables kept as revisions, and each generation's
placements and seeds, are in every backup.

## Disk space

A generation starts only while the database's disk has `FET_MIN_FREE_MB` free (2048 by default) and the temporary folder, where
FET writes while it runs, `FET_MIN_FREE_TMP_MB` (1536); 0 turns a check off; otherwise it is refused with a message, and a series of timetables ends there. FET's files
are stored compressed. FET's largest example (5,433 activities) writes about 400 MB at HTML level 2, 850 MB at level 4 and
1.4 GB at level 6, so keep the minimum above what your largest timetables need. compose.yaml gives the worker's temporary folder
2 GB of memory, which counts towards its `WORKER_MEMORY`; on a server short of memory, put it on disk instead. If FET runs out
of room anyway, its files are cut short: the app notices (less than 1 MB left when FET ends, or its activities or data file not
ending as FET ends them), keeps none of them and fails the generation with a message saying so. In a series of timetables (at most `FET_MAX_SERIES`, 100 by default), FET's full files are kept for
the best `FET_SERIES_KEEP_FILES` (5) and for a published one; the others keep only what the app needs to show and keep them.

To restore one, which replaces everything with that day's copy and keeps the replaced database beside it:

    docker compose stop api worker
    docker compose run --rm --no-deps api node dist/db/restore-cli.js                          # lists the backups
    docker compose run --rm --no-deps api node dist/db/restore-cli.js fet-20261222-090000.db   # restores one
    docker compose up -d

Owners can also download everything their organisation holds (People, then "Download everything"): each timetable as a FET
file with its history and pupils.

## What is inside

| Part | Where | What |
|---|---|---|
| Translator | `src/translator/` | `.fet` to the app's data model and back, byte for byte as FET writes it; FET's result files back into placements. A port of `tools/schema/model.py`, driven by `tools/schema/schema.json` and `reading.json` |
| Database | `src/db/`, `drizzle/` | SQLite through Drizzle (so it can move to Postgres). Migrations are generated: `npm run db:generate` |
| API | `src/server/` | Hono on Node, JSON under `/api/v1`. Handlers only use `data.ts`, whose every organisation query takes a `Scope` from `authorize` |
| Worker | `src/worker/`, `src/engine/` | Takes jobs from the queue table, runs `fet-cl` with a time limit and fixed seeds, follows its progress, stores every file it writes, and reads the placements back |
| Interface | `web/` | React, Vite, Tailwind, TanStack Query, Radix |
| Image | `Dockerfile` | Builds the three engines from FET 7.14.1's source (checked against its SHA-256) and our patches, the app, and one image for the API and the worker |

## Developing

    npm install
    npm run typecheck && npm test
    FET_DEV_SIGNIN=true npx tsx src/server/main.ts      # API on :8080 (data in app/data/)
    FET_CL=/path/to/fet-cl npx tsx src/worker/main.ts    # the worker
    npx vite                                             # the interface on :5173, with /api sent to :8080

Checks that need Docker and FET's source unpacked in `upstream/fet-7.14.1`:

    docker build -f app/Dockerfile --target readwrite -t fet-app-readwrite .    # from the repository root
    npx tsx scripts/w1-check.ts --timelimit 600      # W1: round trip, re-solve, results back (about an hour)
    docker compose up -d && npx tsx e2e/w0.ts         # W0: one example generated through the worker in a browser
