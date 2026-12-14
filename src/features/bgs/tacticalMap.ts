// Project known system coordinates onto the galactic X/Z plane without implying a route.

import type { BgsSystemRow } from "./analysis.js";

export interface TacticalPoint {
  row: BgsSystemRow;
  x: number;
  y: number;
}

/** Preserve scale on both axes, including single-point and zero-width sets. */
export function tacticalPoints(rows: BgsSystemRow[]): TacticalPoint[] {
  const placed = rows.filter((row) => row.coords?.every(Number.isFinite));
  if (!placed.length) return [];
  const xs = placed.map((row) => row.coords![0]);
  const zs = placed.map((row) => row.coords![2]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const scale = 90 / Math.max(maxX - minX, maxZ - minZ, 1);
  return placed.map((row) => ({
    row,
    x: 50 + (row.coords![0] - (minX + maxX) / 2) * scale,
    y: 50 - (row.coords![2] - (minZ + maxZ) / 2) * scale,
  }));
}
