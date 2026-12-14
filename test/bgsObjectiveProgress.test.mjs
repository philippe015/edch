// Objective progress never changes the server's objective or assumes missing data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { influenceTargetRemaining } from "../dist/js/features/bgs/objectiveProgress.js";

test("influence target gap in either direction, only from fresh observations", () => {
  const objective = { system: "Alpha", faction: "A", goal: "raiseInfluence", target: 45, done: false };
  const system = { name: "Alpha", updatedAt: "2026-11-20T12:00:00Z", factions: [{ name: "A", influence: 40 }] };
  const now = Date.parse("2026-11-20T13:00:00Z");
  assert.equal(influenceTargetRemaining(objective, system, now), 5);
  assert.equal(influenceTargetRemaining({ ...objective, goal: "lowerInfluence" }, system, now), 0);
  assert.equal(influenceTargetRemaining({ ...objective, done: true }, system, now), undefined);
  assert.equal(influenceTargetRemaining(objective, system, now + 86_400_000), undefined);
  assert.equal(influenceTargetRemaining(objective, undefined, now), undefined);
});
