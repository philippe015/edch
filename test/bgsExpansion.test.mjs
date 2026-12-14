// A nearby system is a research candidate only when the returned evidence is recent and usable.
import { test } from "node:test";
import assert from "node:assert/strict";
import { expansionCandidates } from "../dist/js/features/bgs/expansion.js";

test("expansion research excludes known presence, unknown lists, stale data and excessive distance", () => {
  const now = Date.parse("2026-11-20T00:00:00Z");
  const base = { name: "Target", distance: 10, population: 1000, factions: [{ name: "Other" }], updatedAt: "2026-11-19T00:00:00Z" };
  const systems = [
    base,
    { ...base, name: "Origin" },
    { ...base, name: "Present", factions: [{ name: " a " }] },
    { ...base, name: "Unknown", factions: [] },
    { ...base, name: "Far", distance: 40 },
    { ...base, name: "Empty", population: 0 },
    { ...base, name: "Old", updatedAt: "2026-11-10T00:00:00Z" },
  ];
  assert.deepEqual(expansionCandidates(systems, "A", "Origin", 20, now).map((system) => system.name), ["Target"]);
});
