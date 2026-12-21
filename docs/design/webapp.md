# The multi-tenant web app

Proposed on 2026-12-21. Nothing here is built yet. It carries on from `docs/design/web.md`, the prototype of phase 7: one person, one
folder, 127.0.0.1, no log-in. This document says what the hosted app is, where each part lives, what is proved, and in what order it
is built (the W phases in `PLAN.md`).

Derived from FET 7.14.0 by Liviu Lalescu, Volker Dirr and contributors, AGPL-3.0.

## What it is
- An **organisation** (a tenant: a school, a group of schools, or a person trying it out) has **members** and **timetables**.
- A **person** signs in once and can be a member of several organisations, with a role in each.
- A **timetable** is one FET data file with its history: every saved revision, and the edits between them, with who made them and when.
- Several members can edit the same timetable at once. Each edit is checked on the server as today (`web_edit::apply`), so what is
  kept can always be saved and opened again.
- Generating runs as a job in the background. Its result is shown only once `certify` has accepted it.
- Timetables can be **published**: a read-only view for staff, by link or to members with the viewer role.
- The `.fet` file stays the format for import and export, so the desktop FET opens anything the app saves, and the other way round.

## Shape

    browser: the app (TypeScript, static files)
        |  HTTPS
    edge: TLS, sign-in (OpenID Connect), static files, rate limits      <- off the shelf, trusted, not proved
        |  HTTP on the loopback, with the signed-in person's identity
    fet_api (Rattle, #![never_panics]): JSON API, who may do what, edits, revisions
        |  files
    store: one folder per organisation                <-  fet_worker (Rattle): generate, then certify, one job at a time

| Part | Written in | Why there |
|---|---|---|
| Edge | Caddy and oauth2-proxy (or equivalents), configured | Rattle's std has no TLS and no cryptography. Writing them in Rattle is a project of its own, and sign-in is better left to the schools' own accounts (Google Workspace, Microsoft Entra) |
| `fet_api` | Rattle | Everything that reads or changes timetable data, and every decision about who may see what. This is where a mistake leaks one school's data to another, so it is where proofs pay |
| `fet_worker` | Rattle | Generating takes minutes and a lot of CPU. A separate process can be limited, stopped and restarted without touching the API. Rattle's std can't start processes, so the worker takes jobs from the store |
| The app | TypeScript | A modern interface needs script: tables that filter as you type, drag and drop on the timetable grid, live updates. It is a client of the API and is never trusted: the API checks everything again |

Rattle's machine model is x86-64-v3 Linux, so the API and worker run on such a machine (a VM or a container), as the build VM does today.
Its std has threads, locks, TCP, files and `rename`, which is all the API needs.

## Signing in, and who is who
- The edge signs people in with OpenID Connect. Which providers is a setting; Google and Microsoft cover most schools. A provider for
  email links (one-time codes by email) is there for people without either.
- The edge sends each request to the API with the person's verified email and the provider's subject id, in headers it sets itself
  after removing any that the browser sent. The API listens on 127.0.0.1 only and trusts those headers only with the edge's secret
  in a further header, set from a file at start.
- The API keeps its own list of people (an id, the provider and subject, the email, a display name) and makes the entry at first sign-in.
- **Invitations need no secret link.** An owner adds an email with a role. The person gets the membership when they sign in with that
  verified email. So the API needs no secure random numbers, which its std doesn't offer.
- Cross-site requests: 7b's `same_origin` check stays, and the edge's cookie is `SameSite=Lax`, `Secure`, `HttpOnly`.
- The **Host** check of 7b becomes "the configured public name", and the prototype's 127.0.0.1-only mode stays for local use.

## Roles
| Action | Owner | Editor | Viewer | Published link |
|---|---|---|---|---|
| See the organisation's timetables list | yes | yes | yes | no |
| Open the data of a timetable | yes | yes | yes | no |
| Edit data, start and stop a generation, restore a revision | yes | yes | no | no |
| See a published timetable | yes | yes | yes | that one only |
| Publish or unpublish, delete a timetable | yes | no | no | no |
| Add or remove members, change roles, rename or delete the organisation | yes | no | no | no |

- An organisation always keeps at least one owner. The last owner can't leave or be demoted.
- A platform administrator can see that organisations exist and how much they use, and can suspend one, but can't open their
  timetables. Support that needs the data asks an owner to share a file.

## Storage
Plain files, one folder per organisation, and no database:

    data/
      people/                    one file per person, and an index from provider+subject to id
      orgs/ORG/org.json          name, members and roles, invitations, settings, quotas
      orgs/ORG/timetables/TT/
        meta.json                name, head revision, published or not, the link's id
        revisions/000041.fet     every saved revision, as a .fet file
        journal.jsonl            one line per edit: revision, base revision, person, time, the edit
        jobs/JOB/                request, state, progress, log, result (when certified)
      audit.jsonl                members, roles, publishing, deletion: who, what, when

- Why files: there is no database driver in plain Rattle, a school's data is a few megabytes at most, and a folder per organisation
  makes keeping them apart, exporting all of one's data and deleting it simple. Revisit at a few thousand organisations.
- Every write goes to a new file that is then renamed over the old one, so a crash leaves the old or the new, never half.
- Ids are counters, not secrets: who may see a thing is decided by membership, not by knowing its id. A published link's id is the
  exception and needs a secret. Whether the API may read `/dev/urandom` under Rattle's machine model is checked in W0; if not, the
  edge makes the id when an owner publishes, and the API stores it.
- Quotas per organisation: number of timetables, size of a file (FET's own files are rarely above a few MiB), revisions kept, and one
  generation at a time.
- Backups of `data/` every night, encrypted, kept off the machine.

## Editing together
- Each edit is sent with the revision it was made on. The server applies it to the newest revision, through `CheckedRules` as today.
  Edits are commands ("rename teacher A to B", "add this constraint"), not differences between files, so most edits made at the same
  time both go through. One that no longer applies is refused with the reader's message ("Teacher A does not exist"), and the app
  shows what changed.
- One lock per timetable in the API, so two edits to the same timetable are applied one after the other. Different timetables don't wait.
- The app follows each open timetable with server-sent events: a new revision number and who made it. It then fetches what changed.
  Who else has the timetable open is shown beside its name.
- History: every revision can be opened, compared with another (which entities and constraints differ) and restored as a new revision.

## The API
JSON over HTTP, under `/api/v1`. The main routes:

| Route | What |
|---|---|
| `GET /me` | The person, their organisations and roles |
| `GET, POST /orgs`, `GET, PATCH /orgs/ORG`, `.../members` | Organisations and members |
| `GET, POST /orgs/ORG/timetables` | List, create empty, or import a `.fet` file |
| `GET /orgs/ORG/timetables/TT?rev=N` | The data, as JSON (the model, in the order of the file) |
| `POST .../TT/edits` | `{base, edit}` → the new revision, or the refusal and its message |
| `GET .../TT/revisions`, `GET .../TT/revisions/N.fet` | History, and the file of any revision |
| `GET .../TT/events` | Server-sent events: new revisions, job progress |
| `POST .../TT/jobs`, `GET .../jobs/JOB`, `DELETE .../jobs/JOB` | Start, follow and stop a generation |
| `GET .../TT/timetable?view=teachers` | The placements, as JSON, for the app's grid; and export's HTML, CSV and XML as downloads |
| `GET /schema` | The constraint table of `model_schema`, so the app makes each constraint's form from data, as `web_pages` does today |
| `GET /p/LINK` | A published timetable, read-only, no sign-in |

- The edits are `web_edit::Edit`, read from JSON instead of a form. The form reader of 7a stays for the prototype until the app covers it.
- A new crate `json`: a reader and a writer for the subset the API uses.

## The app
- Screens: sign in; choose an organisation; the timetables list; a timetable, with a side menu as FET's own (basics, days and hours,
  subjects, activity tags, teachers, students, rooms and buildings, activities, time constraints, space constraints); generate;
  the timetable grid by teacher, students set and room; history; members; settings.
- Data tables with search, sort, filters and editing in place. The constraint forms come from `/schema`, with the original dialogs'
  starting values and limits (7b's `defaults.rt`).
- The grid: activities by day and hour, colours by subject, conflicts and unplaced activities shown; locking by drag and drop comes
  after generating works.
- Look: one set of design tokens (colour, type, spacing), light and dark, WCAG 2.2 AA, every action reachable by keyboard. Made for a
  desktop screen; the published views also work on a phone.
- Built with TypeScript, React and Vite, Radix primitives and Tailwind, TanStack Query and Table. In `app/` with its own lock file.
- The footer links to the source of the running version, as AGPL-3.0 section 13 asks of a hosted program.
- Tests: Playwright against a real API with made-up data, and `drive.py`'s comparison with `model_cli` moved to the JSON API.

## What is proved (level 3 in `PLAN.md`)
- `access::allowed(person, org, action)` is the table of roles above, written as a short spec in `access/specs/`.
- No handler can read or write an organisation's files without a `Granted` value, and only `authorize` makes one, after `allowed`.
  So a handler that forgets the check doesn't build.
- A path that the store makes for organisation O is inside `data/orgs/O/`, for any id: no `..`, no `/`, no empty part.
- The API refuses a request without the edge's secret, and with the identity headers given twice.
- `json`: the reader is total, and reading what the writer wrote gives back the value.
- An edit made on an old revision is either refused, with the head unchanged, or gives the same rules as the same edit applied to the head.
- A job's result is written to where the app reads it only after `certify` has accepted it, so the app never shows a timetable that
  breaks a hard constraint.
- An organisation never has no owner.
- Not proved: the edge, the sign-in providers, the app in the browser, the operating system, and the specifications themselves
  until the review of phase 9.

## Security and personal data
- The failure that matters most here is one organisation seeing another's data. Hence the proofs above, and a test that tries every
  route with every role, and with a person of another organisation, and expects a refusal.
- Hostile uploads: the reader is total and has limits; files are limited in size at the edge and in the API.
- Load: per-organisation rate limits at the edge, one generation at a time per organisation, a worker per CPU core at most, a time limit
  on every job.
- The app: a strict Content-Security-Policy, no HTML from data (React escapes text), no third-party scripts.
- A school's data names staff, and its students sets often name classes. Real use needs, at least: a privacy notice and a data
  processing agreement, hosting in the UK or EU, export of everything an organisation holds, deletion of an organisation within a set
  time (and from backups after that), and the audit log above. None of that is legal advice; it needs checking before any real school.
- **Rattle is an unaudited research preview whose authors advise against production use.** Until the review of phase 9, an outside
  security test and a decision by the user, the hosted app runs with made-up data only, as the prototype does.

## Running it
- One x86-64 Linux VM to start: the edge, `fet_api`, one or two `fet_worker`s and the data on its own volume, under systemd or
  Docker Compose. A staging copy beside it.
- The build stays on the build VM: `bazel build` for the verdict, `tools/check_shortcuts.sh`, then the Playwright tests against a
  staging copy.
- Logs without personal data: ids, not names or emails.

## Not decided yet
- Billing, and whether organisations sign up on their own or are added by an administrator. The plan assumes the second until it matters.
- Translations: FET has many; the app's own text starts in English, with the original's messages where it shows them.
- Whether published views need sign-in for some schools.
