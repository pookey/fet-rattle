// "Group activities in the initial order" items (Data > Timetable generation options in FET): AddGroupActivitiesInInitialOrderItemForm,
// ModifyGroupActivitiesInInitialOrderItemForm and GroupActivitiesInInitialOrderItemsForm. An item lists activities that FET's
// generation places one after the other at the start; items are used in their order.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel } from "../translator/model.js";

export type OrderEdit =
  | { action: "add"; ids: number[] }
  | { action: "change"; at: number; ids: number[] }
  | { action: "remove"; at: number }
  | { action: "move"; at: number; up: boolean }
  | { action: "active"; at: number; active: boolean }
  | { action: "comments"; at: number; comments: string };

/** addItem and ok(): FET's checks of the selected list. A list can't hold an activity twice (addActivity ignores a second one). */
function checkIds(m: FetModel, ids: number[]): string | null {
  if (ids.length === 0) return "Empty list of selected activities";
  if (ids.length === 1) return "Only one selected activity";
  if (new Set(ids).size < ids.length) return "Incorrect list of activity id-s - it contains duplicates";
  const known = new Set(m.activities.map((a) => a.id));
  for (const id of ids) if (!known.has(id)) return "Invalid selected activity";
  return null;
}

export function changeOrder(m: FetModel, e: OrderEdit): string | null {
  const list = m.initialOrder;
  if (e.action === "add") {
    const why = checkIds(m, e.ids);
    if (why) return why;
    // GroupActivitiesInInitialOrderItem's constructor: active, no comments; appended.
    list.push({ ids: [...e.ids], active: true, comments: "" });
    return null;
  }
  const item = list[e.at];
  if (!item) return "Invalid selected item";
  switch (e.action) {
    case "change": {
      const why = checkIds(m, e.ids);
      if (why) return why;
      item.ids = [...e.ids];
      return null;
    }
    case "remove":
      list.splice(e.at, 1);
      return null;
    case "move": {
      // moveItemUp and moveItemDown: nothing at the first or last place.
      const to = e.up ? e.at - 1 : e.at + 1;
      if (to < 0 || to >= list.length) return e.up ? "This item is first already" : "This item is last already";
      [list[e.at], list[to]] = [list[to], list[e.at]];
      return null;
    }
    case "active":
      if (item.active === e.active) return e.active ? "This item is active already" : "This item is inactive already";
      item.active = e.active;
      return null;
    case "comments":
      item.comments = e.comments;
      return null;
  }
}
