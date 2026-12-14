// Projection preserves aspect and omits systems without known coordinates.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tacticalPoints } from "../dist/js/features/bgs/tacticalMap.js";

test("map projects X/Z coordinates and handles a single system", () => {
  const a = { system: "A", coords: [0, 3, 0] };
  const b = { system: "B", coords: [10, 0, 5] };
  const points = tacticalPoints([a, b, { system: "Unknown" }]);
  assert.equal(points.length, 2);
  assert.equal(points[0].x, 5);
  assert.equal(points[1].x, 95);
  assert.equal(points[0].y - points[1].y, 45);
  assert.deepEqual(tacticalPoints([a]), [{ row: a, x: 50, y: 50 }]);
  assert.deepEqual(tacticalPoints([]), []);
});
