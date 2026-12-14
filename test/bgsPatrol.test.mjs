// Strategic refresh ordering is optional and excludes systems with fresh observations.
import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshTour } from "../dist/js/features/bgs/analysis.js";

test("strategic tour prefers a nearby high-priority stale system", () => {
  const rows = [
    { system: "Near", coords: [1, 0, 0], priority: 1, alerts: ["staleData"] },
    { system: "Urgent", coords: [8, 0, 0], priority: 40, alerts: ["staleData"] },
    { system: "Fresh", coords: [0, 0, 0], priority: 80, alerts: ["conflict"] },
  ];
  assert.deepEqual(refreshTour(rows, [0, 0, 0]).map((row) => row.system), ["Near", "Urgent"]);
  assert.deepEqual(refreshTour(rows, [0, 0, 0], 15, true).map((row) => row.system), ["Urgent", "Near"]);
  assert.equal(refreshTour(rows, [0, 0, 0], 1, true).length, 1);
});
