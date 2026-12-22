# Generations interrupted by a restart of the app

## The bug (live site, 2026-12-22)
An update restarted the worker in the middle of a generation. On SIGTERM the worker only stopped taking new jobs and let the running
one go on; Docker killed it after the 30-second grace period (429 of 432 activities placed). The next worker's `recover()` then
marked the job as failed, and the page headed it "The engine refused this timetable".

## The fix (`app/src/worker/main.ts`, `app/web/src/pages/tt/Generate.tsx`)
- On SIGTERM the worker stops the engine at once (fet-cl's own SIGTERM, which writes what it has) and puts the job back at the
  front of the queue, with the same seeds and time limit, to start again from the beginning. A job whose worker vanished (killed,
  machine stopped) is put back the same way when it has been silent for two minutes.
- At most `MAX_RESTARTS` (2) times, counted in the job's settings (`restarts`), so a job that kills its worker can't loop. After
  that, one stopped by a restart is kept as stopped with its best timetable, saying why; one whose worker vanished is failed with
  the outcome "lost".
- The page says "The app restarted while this was generating, so it started again from the beginning" on a restarted job, and
  "The generation was interrupted" (not "refused") on a lost one. "The engine refused this timetable" is kept for FET's refusals;
  other failures say "The generation failed".

## Checks (cloud container, Docker Compose, 2026-12-22)
- `test/generate.test.ts`: a silent job is queued again twice with the same seeds, then failed as lost; a job with recent
  progress is left alone. `npm test`: 126 passed.
- By hand, on a 685-activity example with a 300 s limit: `docker compose restart worker` three times during the run. The job went
  back to the queue and restarted twice (restarts 1, 2), and the third time it was kept as stopped with 685 placements (671 placed)
  and the message above. Restarting took 2 s, not the 30 s grace period. `docker compose kill -s KILL worker` during a run: two
  minutes later the job was queued again and then solved.
- `check:w0` passed.
