// "Group activities in the initial order" items (src/edit/order.ts), as FET's three forms change them.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { applyEdit, type Edit } from "../src/edit/index.js";
import type { FetModel } from "../src/translator/model.js";
import { readFet } from "../src/translator/read.js";
import { writeFet } from "../src/translator/write.js";

const act = (id: number) => `<Activity><Subject>S</Subject><Duration>1</Duration><Total_Duration>1</Total_Duration><Id>${id}</Id><Activity_Group_Id>0</Activity_Group_Id><Active>true</Active><Comments></Comments></Activity>`;
const FET = `<?xml version="1.0" encoding="UTF-8"?>\n<fet version="7.14.1"><Mode>Official</Mode><Subjects_List><Subject><Name>S</Name></Subject></Subjects_List><Activities_List>${[1, 2, 3, 4].map(act).join("")}</Activities_List></fet>`;
const base = (() => {
  const r = readFet(FET);
  if (!r.ok) throw new Error(r.error);
  return r.model;
})();
const o = (change: Extract<Edit, { op: "initialOrder" }>["change"]): Edit => ({ op: "initialOrder", change });
const ok = (m: FetModel, e: Edit) => {
  const a = applyEdit(m, e);
  if (!a.ok) throw new Error(a.refusal);
  return a.model;
};
const refusal = (m: FetModel, e: Edit) => {
  const a = applyEdit(m, e);
  return a.ok ? null : a.refusal;
};

describe("group activities in the initial order", () => {
  it("adds an item at the end, active, which FET's file keeps", () => {
    let m = ok(base, o({ action: "add", ids: [3, 1] }));
    m = ok(m, o({ action: "add", ids: [2, 4] }));
    expect(m.initialOrder).toEqual([
      { ids: [3, 1], active: true, comments: "" },
      { ids: [2, 4], active: true, comments: "" },
    ]);
    expect(writeFet(m).replace(/\s+/g, "")).toContain("<GroupActivitiesInInitialOrder><Number_of_Activities>2</Number_of_Activities><Activity_Id>3</Activity_Id><Activity_Id>1</Activity_Id><Active>true</Active><Comments></Comments></GroupActivitiesInInitialOrder>");
  });

  it("refuses as FET does", () => {
    expect(refusal(base, o({ action: "add", ids: [] }))).toBe("Empty list of selected activities");
    expect(refusal(base, o({ action: "add", ids: [1] }))).toBe("Only one selected activity");
    expect(refusal(base, o({ action: "add", ids: [1, 9] }))).toBe("Invalid selected activity");
    expect(refusal(base, o({ action: "add", ids: [1, 1] }))).toBe("Incorrect list of activity id-s - it contains duplicates");
    const m = ok(base, o({ action: "add", ids: [1, 2] }));
    expect(refusal(m, o({ action: "change", at: 0, ids: [2] }))).toBe("Only one selected activity");
    expect(refusal(m, o({ action: "remove", at: 1 }))).toBe("Invalid selected item");
  });

  it("changes, moves, makes inactive, comments and removes", () => {
    let m = ok(ok(base, o({ action: "add", ids: [1, 2] })), o({ action: "add", ids: [3, 4] }));
    m = ok(m, o({ action: "change", at: 0, ids: [2, 1, 3] }));
    m = ok(m, o({ action: "move", at: 1, up: true }));
    expect(m.initialOrder.map((x) => x.ids)).toEqual([[3, 4], [2, 1, 3]]);
    expect(refusal(m, o({ action: "move", at: 0, up: true }))).toBe("This item is first already");
    expect(refusal(m, o({ action: "move", at: 1, up: false }))).toBe("This item is last already");
    m = ok(m, o({ action: "move", at: 0, up: false }));
    m = ok(m, o({ action: "active", at: 1, active: false }));
    m = ok(m, o({ action: "comments", at: 1, comments: "Labs first" }));
    expect(m.initialOrder).toEqual([
      { ids: [2, 1, 3], active: true, comments: "" },
      { ids: [3, 4], active: false, comments: "Labs first" },
    ]);
    expect(refusal(m, o({ action: "active", at: 1, active: false }))).toBe("This item is inactive already");
    m = ok(m, o({ action: "remove", at: 0 }));
    expect(m.initialOrder.map((x) => x.ids)).toEqual([[3, 4]]);
  });

  it("an item loses a removed activity, and goes with fewer than two (Rules::removeActivities)", () => {
    let m = ok(base, o({ action: "add", ids: [1, 2, 3] }));
    m = ok(m, { op: "removeActivity", id: 2 });
    expect(m.initialOrder.map((x) => x.ids)).toEqual([[1, 3]]);
    m = ok(m, { op: "removeActivity", id: 3 });
    expect(m.initialOrder).toEqual([]);
  });
});
