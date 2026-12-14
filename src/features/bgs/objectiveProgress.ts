// Advisory progress for explicit influence targets. Only managers mark objectives done.

import type { BotObjective } from "../../services/discordBot.js";
import type { EliteBgsSystem } from "../../services/eliteBgs.js";

/** Remaining influence points, never an estimate of required missions. */
export function influenceTargetRemaining(
  objective: BotObjective,
  system: EliteBgsSystem | undefined,
  now = Date.now(),
): number | undefined {
  if (objective.done || !system || system.name.toLowerCase() !== objective.system.toLowerCase()) return undefined;
  if (objective.goal !== "raiseInfluence" && objective.goal !== "lowerInfluence") return undefined;
  const target = objective.target;
  const at = Date.parse(system.updatedAt ?? "");
  if (target === undefined || !Number.isFinite(target) || target < 0 || target > 100) return undefined;
  if (!Number.isFinite(at) || at > now || now - at > 86_400_000) return undefined;
  const value = system.factions.find((faction) => faction.name.toLowerCase() === objective.faction.toLowerCase())
    ?.influence;
  if (value === undefined || !Number.isFinite(value) || value < 0 || value > 100) return undefined;
  const gap = objective.goal === "raiseInfluence" ? target - value : value - target;
  return Math.max(0, Math.round(gap * 100) / 100);
}
