# Better printed timetables

Asked for often on FET's forum and in its to-do list (`TODO` in FET 7.14.1): fill the page (items 559, 604, 668, 669), a heading (687,
736, 917), long names and teachers' loads at the foot (769), more than two to a page (606).

## What works

- "Print all" opens a preview of real sheets beside the settings: A3, A4, A5, Letter or Legal, either way up, with one to four weeks on a
  sheet. Every week fills its share, in the largest text that fits (5 to 15 points).
- The school's name, lines under it, a logo, a note at the foot, and the timetable's name with the day it was generated.
- Notes on who teaches what: each subject with its teachers or classes, long names, and periods.
- Options: long names in the lessons, FET's comments, black and white, right to left, leaving out hours nobody uses and people with no
  lessons, and choosing whose weeks to print.
- "Save for everyone" keeps the settings with the timetable. The published link prints the same way, one week or all. The logo belongs to
  the organisation. Viewers can change settings for their own printing only. Copies and the organisation's export carry the settings.
- With term dates, one week can be printed with its dates, closed days and lesson times.
- A week with too much for a sheet even at 5 points runs on to another, never cut off, and the page says so.

Fixed on the way: the week grid left out a lesson that started while a longer one was on, as happens on a year's page. Both the
grid and the printed pages now use `blocksOf`, which puts them side by side (print) or in one cell with its hour (screen).

Code: `app/src/print/` (settings, week, logo), `web/src/components/PrintedWeeks.tsx`, `web/src/pages/tt/Print.tsx`, `PUT .../print`,
`/orgs/:org/logo`, `/p/:link/logo`, columns `print` of `timetables`, and `logo` and `logo_version` of `orgs`.

## Privacy

- A link sends long names and comments only once someone has saved settings that show them, so links published before are unchanged.
- A logo is a PNG, JPEG or WebP of up to 512 KB, told by its first bytes. The browser redraws whatever is chosen as a small PNG first.

## Checks (real results)

- `npx vitest run test/print.test.ts`: 8 tests passed. Planted bugs, 12 of 12 refused by them.
- `npm run check:print-browser`, against fet-cl 7.14.1: 76 weeks of one of FET's examples on four layouts. Every lesson is on its page,
  nothing is cut off, and the PDF has exactly as many pages as sheets, at the paper's size. Then settings, logo, a dated week and the
  published link. 4 axe checks. Passed. `check:w6-browser` and `check:dates-browser` pass too.
- A larger example, 38 teachers: ready in about 4 seconds, all at 14 points or more. Its whole-school pages, two to a sheet, ran over.

## Missing

- Pupils' own weeks by name (their subgroup's page prints). Colours of your own choosing. Excel files.
- Only Chromium was tested. Browsers that ignore a page's paper size need it chosen in their print dialog.

## What could go to FET

Nothing has been sent. FET prints in two ways:

1. **Its HTML files**, opened in a browser. A few lines more in the stylesheet that `TimetableExport::writeStylesheetCss` writes make each
   timetable fill its page, with no change to the engine:

       @media print {
         @page { margin: 10mm; }
         p.back { display: none; }
         table.odd_table, table.even_table { width: 100%; height: calc(100vh - 5em); table-layout: fixed; }
         tr.foot { height: 1px; }
       }

   Tried by hand on FET's teachers' timetables for a made-up school of 14: still 15 pages of A4, each now filled. Only that file, upright, in
   Chromium. A week too long for a page, a caption of many lines, and other browsers are untested. On wide paper FET's 12 hours didn't fit.
2. **Its Print dialog**, drawn by Qt. A heading field is a small change (`TimetablePrintForm::updateHtmlPrintString` builds the page's
   text), and a logo probably is. Filling the page is harder: Qt's text layout has no table height, so FET would have to try font sizes
   until one fits, as our pages do. Not tried.

The first is the one to offer: it is small, and filling the page has been asked for at least four times.
