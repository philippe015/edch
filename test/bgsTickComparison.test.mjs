// Tick comparisons need a fresh baseline and a later observation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareTick } from "../dist/js/features/bgs/tickComparison.js";

test("tick comparison: latest observations, no future data or personal attribution", () => {
  const tick = "2026-11-20T12:00:00Z";
  const now = Date.parse("2026-11-20T20:00:00Z");
  const samples = [
    { at: "2026-11-20T10:00:00Z", influences: { A: 31 } },
    { at: "2026-11-20T15:00:00Z", influences: { a: 34.2 } },
    { at: "2026-11-21T00:00:00Z", influences: { A: 99 } },
  ];
  assert.equal(compareTick(samples, "A", tick, now).delta, 3.2);
  assert.equal(compareTick(samples.slice(1), "A", tick, now), undefined);
  assert.equal(compareTick(samples.slice(0, 1), "A", tick, now), undefined);
  assert.equal(compareTick(samples, "A", "invalid", now), undefined);
});
