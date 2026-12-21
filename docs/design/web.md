# Web interface

A prototype for one person on one machine: plain HTTP on 127.0.0.1, no log-in, made-up data. It stands in for the desktop screens of
`src/interface` that edit the data; generating comes in phase 5.

## How it fits together

    browser  --HTTP-->  web_server  (binary: sockets and files only)
                          |-> web_http        parse the request, decode the form, check file names, write the response
                          |-> web_app         what to answer to each request, with no input or output of its own
                                |-> web_edit        turn a form into an edit, and apply it through CheckedRules
                                |-> web_pages       the HTML of each page, and the forms made from the constraint table
                                |-> web_timetables  the HTML timetables of export, made in memory
                                |-> xml_fet / xml_write (open, save)

- `web_server FOLDER WEB_FOLDER [PORT]` serves the `.fet` files directly in FOLDER, and `WEB_FOLDER/style.css` (the whole of `web/`).
  It answers one request at a time and closes each connection. All state is one open file: its name, its `CheckedRules` and the last
  message. "Save" takes a name, so it is also "save as"; the open file then has that name.
- Pages are made on the server; the browser needs nothing but HTML forms and CSS, and no script. Every change is a `POST` answered by
  `303 See Other`, so reloading a page never repeats an edit.
- Pages: the file (open, save, institution and comments), subjects, activity tags, teachers, students, activities, constraints (time
  and space), the timetables, and a generate button that says "Generating is not supported yet".
- The timetables are the ones that the file locks, since nothing generates yet: an active activity is where an active "preferred
  starting time" of 100% puts it, in the room of an active "preferred room" of 100%. A `data_and_timetable.fet` that the original saved
  locks every activity this way. The pages are export's, with its default settings, made one at a time when asked for.

## Edits
- Every edit is made on a copy of the rules, which then has to pass `CheckedRules::new`. If it doesn't, the copy is dropped and nothing
  changes. The message is the reader's: the copy is written and read again with `xml_fet::read`, and its messages are shown, then
  `model_check::message` says which part can't be saved. So what is kept can always be saved and opened again.
- Behaviour comes from the original where it has one:
  - Add a teacher, subject, activity tag or year: refused if the name is used (`Rules::addTeacher`, `rules.cpp` 7720), or empty. In the
    mornings-afternoons mode a teacher needs a behaviour, as `AddTeacherForm::addTeacher` (`addteacherform.cpp` 150) asks.
  - Groups and subgroups: added at the end of their year or group. A group can be in several years and a subgroup in several groups,
    as one set, so an edit keeps the numbering that `model_check` asks for instead of copying them. Adding an existing group to a
    second year is not supported yet.
  - Rename: in the activities, in the teachers' qualified subjects, and in every constraint field of that kind, as
    `Rules::modifyTeacher` (7791) and the others do. The fields come from the constraint table, so no type is missed.
  - Remove: only what nothing refers to, and a students set only if it is in one place and holds nothing. The original also removes
    what refers to it (`updateConstraintsAfterRemoval`, 13402, a long switch over the types); that is not supported yet and says so.
  - A new activity gets the largest id + 1 and group id 0, as `AddActivityForm` does (`addactivityform.cpp` 700). Split activities
    can't be changed or removed yet.
  - A new constraint: the form has a field for each field of its type in the table, with the reader's starting value. A second
    constraint of the types that `Rules::addTimeConstraint` (12722) and `addSpaceConstraint` (13199) check is refused as they refuse it.
    The table has no titles for the types, so the pages name them from the type's name ("Min days between activities").

## What is proved (PLAN.md levels)
- All the library crates are `#![total]`, and the server binary, with its sockets and files, is `#![never_panics]`.
- Level 3:
  - `web_http::decode`, percent decoding, gives what `decode` in `web_http/specs/Lib.antt` says, for any input.
  - `web_http::safe_name` is what the spec `safe_name` says: not empty, not starting with `.`, and only letters, digits and `-_.`, so
    never a `/`. `fet_name`, which opening and saving use, is true only for such a name. That it ends with `.fet` is not proved.
  - `web_edit::apply`: a refused edit gives back the rules it was given, unchanged. What it keeps is always a `CheckedRules`, so it
    passed `CheckedRules::new`.
- Not proved: that the pages and forms are right (the test script drives them), that the request parser accepts every valid request,
  and anything about the network or the browser.

## Not yet
Log-in, several users, HTTPS, generating, split activities, rooms and buildings, removing what something refers to, the export
settings, the dialogs' own starting values, the desktop program's settings, and translations.
