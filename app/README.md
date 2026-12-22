# Timetabler: the FET web app

A multi-user web app for school timetables, built on the FET 7.14.0 engine (`fet-cl`) with speed patches that leave its results the same (`patches/fet-7.14.0`). Design:
`docs/design/webapp.md`; phases W0 to W7 in `PLAN.md`; what is done and checked: `docs/status/W0-W1.md`.

Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

## Run it on a Mac (or any machine with Docker)

    cd app
    docker compose up --build -d      # the first build compiles FET from source, twice over: about 15 minutes
    open http://localhost:8080

Sign in with any name and email (the development sign-in: only for trying it on your own machine), then
**Try an example** to import one of FET's own example timetables, and **Generate**.

- Stop it: `docker compose down`. The data stays in the Docker volume `timetabler_data`; `docker compose down -v` deletes it.
- Another port: `PORT=8090 docker compose up -d`. More CPU for generating: `WORKER_CPUS=4 docker compose up -d`.
- To run FET without the speed patches: `FET_BUILD=clang-pgo-lto docker compose up --build -d`.
- To show where the source is (AGPL section 13), set `FET_SOURCE_URL` to the repository's address.

## What is inside

| Part | Where | What |
|---|---|---|
| Translator | `src/translator/` | `.fet` to the app's data model and back, byte for byte as FET writes it; FET's result files back into placements. A port of `tools/schema/model.py`, driven by `tools/schema/schema.json` and `reading.json` |
| Database | `src/db/`, `drizzle/` | SQLite through Drizzle (so it can move to Postgres). Migrations are generated: `npm run db:generate` |
| API | `src/server/` | Hono on Node, JSON under `/api/v1`. Handlers only use `data.ts`, whose every organisation query takes a `Scope` from `authorize` |
| Worker | `src/worker/`, `src/engine/` | Takes jobs from the queue table, runs `fet-cl` with a time limit and fixed seeds, follows its progress, stores every file it writes, and reads the placements back |
| Interface | `web/` | React, Vite, Tailwind, TanStack Query, Radix |
| Image | `Dockerfile` | Builds FET 7.14.0 from its source (checked against its SHA-256) and the speed patches, the app, and one image for the API and the worker |

## Developing

    npm install
    npm run typecheck && npm test
    FET_DEV_SIGNIN=true npx tsx src/server/main.ts      # API on :8080 (data in app/data/)
    FET_CL=/path/to/fet-cl npx tsx src/worker/main.ts    # the worker
    npx vite                                             # the interface on :5173, with /api sent to :8080

Checks that need Docker and FET's source unpacked in `upstream/fet-7.14.0`:

    docker build -f app/Dockerfile --target readwrite -t fet-app-readwrite .    # from the repository root
    npx tsx scripts/w1-check.ts --timelimit 600      # W1: round trip, re-solve, results back (about an hour)
    docker compose up -d && npx tsx e2e/w0.ts         # W0: one example generated through the worker in a browser
