# Task 7b: web interface, second slice
Paths: the `web*` crates, `web/`, `docs/design/web.md`, `docs/status/7b.md`. VM name: `model`.
Carry on from `docs/status/7a.md`:
1. Safety before more features: check the `Host` header (127.0.0.1 or localhost and the port only) and refuse a `POST` whose `Origin` is another site, so a page elsewhere can't edit files through the browser.
   Limit the size of a request and the time a connection may take. Test each with `drive.py`.
2. What says "not supported yet" today, most used first: removing what is in use (`updateConstraintsAfterRemoval`, with the original's messages), split activities, lists of sets of times, a group in several years.
3. Forms that start with values the reader accepts, where the original's dialogs have defaults, so fewer forms need filling before they can be saved.
4. Leave a place for generating that phase 5 can fill: a page with a seed, a time limit and a button, which today says "not supported yet".
Same rules as 7a. Stop and report after about eight hours of work.
