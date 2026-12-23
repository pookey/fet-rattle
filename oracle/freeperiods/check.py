#!/usr/bin/env python3
"""The dialog of patches/fet-7.14.1-features against FET's own "Teachers' Free Periods" page.

  check.py WORK [--seconds 3] [--jobs 3] [part of a file's name]     WORK: the folder of build.sh

FET's graphical program opens each of FET's examples (without a screen), generates it with fixed seeds and writes its results. try.inc then
opens the dialog from the menu, selects each teacher alone and 20 random groups for 1 to 3 hours, and records every cell. Here the page is read, and
each cell worked out from it: how many of the teachers are free at every hour of the meeting, "-X-" for a break, and nothing where the meeting
wouldn't fit in the day. Not checked: the texts under the table, and examples that FET doesn't solve in the time.
Part of a port derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0."""
import argparse, html, json, os, re, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def free_on_page(text):
    """[hour][day] -> the free teachers. A teacher under "Not available" isn't free."""
    body = text[text.index("<tbody>"):text.index("</tbody>")]
    rows = []
    for row in body.split("<tr>")[1:]:
        cells = []
        for cell in row.split("<td")[1:]:
            free, away = set(), set()
            for part in cell.split('<div class="DESCRIPTION">')[1:]:
                heading, names = part.split(":</div>")
                to = away if heading == "Not available" else free
                to.update(html.unescape(re.sub(r"<[^>]*>", "", n)) for n in names.split("<br />")[:-1])
            cells.append((free, away))
        rows.append(cells)
    return rows


def breaks_of(fet):
    """The active breaks, as (day name, hour name)."""
    out = set()
    for c in re.findall(r"<ConstraintBreakTimes>(.*?)</ConstraintBreakTimes>", fet, re.S):
        if "<Active>false</Active>" not in c:
            out |= {(html.unescape(d), html.unescape(h)) for d, h in re.findall(r"<Day>(.*?)</Day>\s*<Hour>(.*?)</Hour>", c, re.S)}
    return out


def names_of(fet, what):
    block = re.search(rf"<{what}s_List>(.*?)</{what}s_List>", fet, re.S).group(1)
    return [html.unescape(n) for n in re.findall(rf"<{what}>\s*<Name>(.*?)</Name>", block, re.S)]


def expected(page, on_break, days, hours, who, duration):
    cells = []
    for h in range(hours):
        row = []
        for d in range(days):
            if not who or h + duration > hours:
                row.append("")
            elif any((d, h + k) in on_break for k in range(duration)):
                row.append("-X-")
            else:
                n = sum(all(t in page[h + k][d][0] for k in range(duration)) for t in who)
                row.append("All free" if n == len(who) else f"{n} of {len(who)}")
        cells.append(row)
    return cells


def main():
    a = argparse.ArgumentParser()
    a.add_argument("work", type=Path)
    a.add_argument("name", nargs="?", default="")
    a.add_argument("--seconds", type=int, default=3)
    a.add_argument("--jobs", type=int, default=3)
    a = a.parse_args()
    binary = next(p for p in (a.work / "build").rglob("fet") if p.is_file() and os.access(p, os.X_OK))
    files = sorted(p for p in (ROOT / "upstream/fet-7.14.1/examples").rglob("*.fet") if a.name in str(p))
    shares = [files[i::a.jobs] for i in range(a.jobs)]
    same = states = cells = with_breaks = empty = 0
    problems, unsolved = [], 0
    with tempfile.TemporaryDirectory() as tmp:
        running = []
        for i, share in enumerate(shares):
            out = Path(tmp) / str(i)
            (out / "home").mkdir(parents=True)
            (out / "files.txt").write_text("\n".join(map(str, share)), encoding="utf-8")
            env = {**os.environ, "HOME": str(out / "home"), "QT_QPA_PLATFORM": "offscreen", "LANG": "C.UTF-8", "FET_TRY": str(out), "FET_TRY_SECONDS": str(a.seconds)}
            running.append((share, out, subprocess.Popen([binary], env=env, stdout=subprocess.DEVNULL, stderr=(out / "err").open("w"))))
        for share, out, p in running:
            if p.wait():
                problems.append(f"FET ended with {p.returncode}: {(out / 'err').read_text()[-300:]}")
            for n, file in enumerate(share):
                j = out / f"{n}.json"
                if not j.exists():
                    unsolved += 1
                    continue
                seen = json.loads(j.read_text())
                pages = list((out / str(n)).rglob("*teachers_free_periods_days_horizontal.html"))
                if not seen or not pages:
                    fet = file.read_text(encoding="utf-8-sig")
                    if "<Teacher>" in fet.split("<Teachers_List>")[-1].split("</Teachers_List>")[0]:
                        problems.append(f"{file.name}: the dialog didn't open, or there is no page")
                    else:
                        unsolved += 1
                    continue
                page = free_on_page(pages[0].read_text(encoding="utf-8"))
                fet = next((out / str(n)).rglob("*_data_and_timetable.fet")).read_text(encoding="utf-8-sig")
                days, hours = names_of(fet, "Day"), names_of(fet, "Hour")
                on_break = {(days.index(d), hours.index(h)) for d, h in breaks_of(fet)}
                with_breaks += bool(on_break)
                bad = 0
                for s in seen:
                    states += 1
                    want = expected(page, on_break, len(days), len(hours), s["who"], s["duration"])
                    cells += len(days) * len(hours)
                    if want != s["cells"]:
                        bad += 1
                if len(seen) == 2:  # nobody to select: the dialog opened, empty
                    empty += 1
                elif len({len(s["who"]) for s in seen}) < 2 or not any(c == "All free" or " of " in c for s in seen for r in s["cells"] for c in r):
                    problems.append(f"{file.name}: nobody was selected, so nothing was tested")
                if bad:
                    problems.append(f"{file.name}: {bad} of {len(seen)} selections differ")
                else:
                    same += 1
    print(f"{len(files)} examples: {same} the same ({states} selections, {cells} cells, {with_breaks} examples with breaks, {empty} without teachers), {unsolved} not solved in {a.seconds} s")
    for p in problems[:20]:
        print("PROBLEM", p)
    sys.exit(bool(problems) or not same)


if __name__ == "__main__":
    main()
