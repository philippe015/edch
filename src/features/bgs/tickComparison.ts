// Compare observed influence around the last known tick. A difference is not attributed to a commander.

import type { InfluenceSample } from "../../game/activity/bgs.js";

export interface TickComparison {
  beforeAt: string;
  afterAt: string;
  before: number;
  after: number;
  delta: number;
}

/** Latest usable samples either side of the tick, with a recent pre-tick baseline. */
export function compareTick(
  samples: InfluenceSample[],
  faction: string,
  tick: string,
  now = Date.now(),
): TickComparison | undefined {
  const boundary = Date.parse(tick);
  if (!Number.isFinite(boundary) || boundary > now) return undefined;
  const name = faction.trim().toLowerCase();
  const values = new Map<number, Set<number>>();
  for (const sample of samples) {
    const time = Date.parse(sample.at);
    if (!Number.isFinite(time) || time > now || time < boundary - 86_400_000) continue;
    for (const [key, value] of Object.entries(sample.influences)) {
      if (key.trim().toLowerCase() !== name || !Number.isFinite(value) || value < 0 || value > 100) continue;
      const at = values.get(time) ?? new Set<number>();
      at.add(value);
      values.set(time, at);
    }
  }
  const points = [...values.entries()]
    .filter(([, at]) => at.size === 1)
    .sort(([a], [b]) => b - a);
  const before = points.find(([time]) => time < boundary);
  const after = points.find(([time]) => time >= boundary);
  if (!before || !after) return undefined;
  const beforeValue = [...before[1]][0];
  const afterValue = [...after[1]][0];
  return {
    beforeAt: new Date(before[0]).toISOString(),
    afterAt: new Date(after[0]).toISOString(),
    before: beforeValue,
    after: afterValue,
    delta: Math.round((afterValue - beforeValue) * 100) / 100,
  };
}
