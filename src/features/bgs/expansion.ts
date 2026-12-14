// Filter nearby populated systems for investigation, not a prediction of the game's expansion target.

import type { FactionSystem } from "../../services/spansh.js";

export interface NearbyFactionSystem extends FactionSystem {
  population: number;
}

/** Only recent, populated systems with a known faction list and no observed presence of our faction. */
export function expansionCandidates(
  systems: NearbyFactionSystem[],
  faction: string,
  origin: string,
  radius: number,
  now = Date.now(),
): NearbyFactionSystem[] {
  const name = faction.trim().toLowerCase();
  if (!name || !Number.isFinite(radius) || radius <= 0) return [];
  return systems
    .filter((system) => {
      const age = now - Date.parse(system.updatedAt ?? "");
      return (
        system.name.toLowerCase() !== origin.toLowerCase() &&
        Number.isFinite(system.population) &&
        system.population > 0 &&
        system.distance !== undefined &&
        Number.isFinite(system.distance) &&
        system.distance >= 0 &&
        system.distance <= radius &&
        Number.isFinite(age) &&
        age >= 0 &&
        age <= 3 * 86_400_000 &&
        system.factions.length > 0 &&
        !system.factions.some((f) => f.name.trim().toLowerCase() === name)
      );
    })
    .sort((a, b) => a.distance! - b.distance! || a.name.localeCompare(b.name));
}
