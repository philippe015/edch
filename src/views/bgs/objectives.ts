// The BGS page's Objectives card: the objectives of every Discord server linked (Settings →
// Discord), the primary server first. Each objective says what to do where (attack or defend a
// faction: its influence, a state, a conflict), with the faction's influence now (EDCN) and a
// system link that copies it for the galaxy map. Admins and BGS managers of a server add, change,
// mark done and delete its objectives here (the bot checks their rank again on Discord).

import { gameName, t } from "../../platform/i18n.js";
import { influenceTargetRemaining } from "../../features/bgs/objectiveProgress.js";
import { linkedServers, primaryServer, type LinkedServer } from "../../features/bgs/botSync.js";
import {
  blankObjective,
  factionNow,
  managesObjectives,
  objectiveSystems,
  pastDeadline,
  removeObjective,
  saveObjective,
  sortObjectives,
} from "../../features/bgs/objectives.js";
import {
  BotError,
  OBJECTIVE_DESCRIPTION_MAX,
  OBJECTIVE_GOALS,
  OBJECTIVE_STATES,
  type BotObjective,
} from "../../services/discordBot.js";
import type { EliteBgsSystem } from "../../services/eliteBgs.js";
import type { Ctx } from "../../state/context.js";
import { dialog } from "../../ui/dialog.js";
import { h, icon, toast } from "../../ui/dom.js";
import { debugSource } from "../../ui/debugSource.js";
import { RANK_LABELS, discordButton, serverName, updating } from "../shared/discordServer.js";
import { systemLink } from "../shared/links.js";

/** The labels of the goals in the form. */
const GOAL_LABELS = (): Record<BotObjective["goal"], string> => ({
  raiseInfluence: t("objectives.goalRaiseLabel"),
  lowerInfluence: t("objectives.goalLowerLabel"),
  reachState: t("objectives.goalReachLabel"),
  avoidState: t("objectives.goalAvoidLabel"),
  winConflict: t("objectives.goalWinLabel"),
  loseConflict: t("objectives.goalLoseLabel"),
});

/** What is asked, in a sentence: "Raise Faction X's influence to 40 %". */
export function goalSentence(o: BotObjective): string {
  const faction = o.faction;
  const state = o.state ? gameName(o.state) : "";
  switch (o.goal) {
    case "raiseInfluence":
      return o.target !== undefined
        ? t("objectives.goalRaiseTo", { faction, target: o.target })
        : t("objectives.goalRaise", { faction });
    case "lowerInfluence":
      return o.target !== undefined
        ? t("objectives.goalLowerUnder", { faction, target: o.target })
        : t("objectives.goalLower", { faction });
    case "reachState":
      return t("objectives.goalReachState", { faction, state });
    case "avoidState":
      return t("objectives.goalAvoidState", { faction, state });
    case "winConflict":
      return t("objectives.goalWin", { faction });
    case "loseConflict":
      return t("objectives.goalLose", { faction });
  }
}

/** The factions now in the objectives' systems, read from EDCN once per set of systems. */
let known: { signature: string; systems: Map<string, EliteBgsSystem> } | undefined;
let asking = "";

/** The Objectives card; null when no Discord server is linked. `redraw` runs when EDCN answered. */
export function objectivesCard(ctx: Ctx, redraw: () => void): HTMLElement | null {
  const sync = ctx.store.state.settings.sync;
  const servers = linkedServers(sync);
  if (!servers.length) return null;
  const primary = primaryServer(sync);
  const all = servers.flatMap((s) => s.status.objectives);
  const signature = [...new Set(all.filter((o) => !o.done).map((o) => o.system.toLowerCase()))].sort().join("|");
  if (signature && known?.signature !== signature && asking !== signature) {
    asking = signature;
    void objectiveSystems(all)
      .then((systems) => {
        known = { signature, systems };
        redraw();
      })
      .catch(() => undefined)
      .finally(() => (asking = ""));
  }
  const systems = known?.signature === signature ? known.systems : new Map<string, EliteBgsSystem>();
  return h(
    "section.card.bgs-objectives",
    null,
    h("h2", null, t("objectives.title")),
    h("p.sub", null, t("objectives.intro")),
    servers.map((server) => serverBlock(ctx, server, server.claims.guildId === primary && servers.length > 1, systems)),
  );
}

function serverBlock(
  ctx: Ctx,
  server: LinkedServer,
  primary: boolean,
  systems: Map<string, EliteBgsSystem>,
): HTMLElement {
  const { status } = server;
  const manager = managesObjectives(status.rank);
  const objectives = sortObjectives(status.objectives);
  return h(
    "div.objectives-server",
    null,
    h(
      "div.objectives-server-head",
      null,
      h("h3", null, primary ? "★ " : "", serverName(server)),
      h(`span.badge.rank-${status.rank}`, null, RANK_LABELS()[status.rank]),
      discordButton(status),
      updating(status),
      manager
        ? h(
            "button.ghost",
            {
              onclick: () =>
                void editObjective(
                  ctx,
                  server,
                  blankObjective(ctx.store.state.cmdr.location?.system ?? "", status.factions[0] ?? ""),
                ),
            },
            icon("plus"),
            " ",
            t("objectives.add"),
          )
        : null,
    ),
    objectives.length
      ? h(
          "ul.objectives",
          null,
          objectives.map((o) => objectiveRow(ctx, server, o, manager, systems)),
        )
      : h("p.sub", null, t("objectives.none")),
  );
}

function objectiveRow(
  ctx: Ctx,
  server: LinkedServer,
  o: BotObjective,
  manager: boolean,
  systems: Map<string, EliteBgsSystem>,
): HTMLElement {
  const now = o.done ? undefined : factionNow(o, systems);
  const late = !o.done && pastDeadline(o.deadline);
  const remaining = influenceTargetRemaining(o, systems.get(o.system.toLowerCase()));
  return h(
    "li.objective",
    { class: [o.done ? "done" : "", o.kind].join(" ") },
    h(
      "div.objective-head",
      null,
      h(
        `span.badge.objective-${o.kind}`,
        null,
        o.kind === "attack" ? t("objectives.kindAttack") : t("objectives.kindDefence"),
      ),
      systemLink(o.system),
      h("span.objective-goal", null, goalSentence(o)),
      now
        ? h(
            "span.sub",
            null,
            t("objectives.now", { influence: now.influence.toFixed(1) }),
            now.state && now.state !== "None" ? ` · ${gameName(now.state)}` : "",
            debugSource("EDCN"),
          )
        : null,
      remaining === undefined
        ? null
        : h(
            "span.sub",
            null,
            remaining === 0
              ? t("bgs.objectiveTargetObserved")
              : t("bgs.objectiveRemaining", { value: remaining.toFixed(2) }),
          ),
      o.priority === "high" && !o.done ? h("span.badge.objective-high", null, t("objectives.high")) : null,
      o.deadline ? h(late ? "span.bad" : "span.sub", null, t("objectives.deadlineShort", { date: o.deadline })) : null,
      o.done ? h("span.badge.objective-done", null, icon("check"), " ", t("objectives.doneBadge")) : null,
    ),
    o.description ? h("p.objective-description", null, o.description) : null,
    manager
      ? h(
          "div.row.objective-actions",
          null,
          h("button.inline-link", { onclick: () => void editObjective(ctx, server, o) }, t("objectives.edit")),
          h(
            "button.inline-link",
            { onclick: () => void save(ctx, server, { ...o, done: !o.done }) },
            o.done ? t("objectives.undone") : t("objectives.markDone"),
          ),
          h("button.inline-link", { onclick: () => void remove(ctx, server, o) }, t("objectives.delete")),
        )
      : null,
  );
}

/** Sends an objective to the bot; the error, if any, as a message. */
async function save(ctx: Ctx, server: LinkedServer, objective: BotObjective): Promise<boolean> {
  try {
    await saveObjective(ctx.store, server.claims.guildId, objective);
    toast(t("objectives.saved"));
    return true;
  } catch (error) {
    toast(t(`discordError.${error instanceof BotError ? error.code : "unavailable"}`));
    return false;
  }
}

async function remove(ctx: Ctx, server: LinkedServer, objective: BotObjective) {
  const answer = await dialog(
    t("objectives.delete"),
    [h("p", null, t("objectives.deleteConfirm", { system: objective.system }))],
    [
      { label: t("common.cancel"), value: "no" },
      { label: t("objectives.delete"), value: "yes", primary: true },
    ],
  );
  if (answer !== "yes") return;
  try {
    await removeObjective(ctx.store, server.claims.guildId, objective.id);
    toast(t("objectives.deleted"));
  } catch (error) {
    toast(t(`discordError.${error instanceof BotError ? error.code : "unavailable"}`));
  }
}

/** The form to add or change an objective, in a dialog. */
async function editObjective(ctx: Ctx, server: LinkedServer, objective: BotObjective) {
  const select = (values: readonly string[], selected: string | undefined, label: (v: string) => string) =>
    h(
      "select",
      null,
      values.map((v) => h("option", { value: v, selected: v === selected }, label(v))),
    ) as HTMLSelectElement;
  const system = h("input", {
    type: "text",
    value: objective.system,
    maxlength: "100",
    spellcheck: false,
  }) as HTMLInputElement;
  const factionList = `objective-factions-${server.claims.guildId}`;
  const faction = h("input", {
    type: "text",
    value: objective.faction,
    maxlength: "100",
    spellcheck: false,
    list: factionList,
  }) as HTMLInputElement;
  const kind = select(["defence", "attack"], objective.kind, (v) =>
    v === "attack" ? t("objectives.kindAttack") : t("objectives.kindDefence"),
  );
  const goal = select(OBJECTIVE_GOALS, objective.goal, (v) => GOAL_LABELS()[v as BotObjective["goal"]]);
  const state = select(OBJECTIVE_STATES, objective.state ?? "Boom", (v) => gameName(v));
  const target = h("input", {
    type: "number",
    min: "0",
    max: "100",
    step: "0.1",
    value: objective.target === undefined ? "" : String(objective.target),
  }) as HTMLInputElement;
  const priority = select(["normal", "high"], objective.priority, (v) =>
    v === "high" ? t("objectives.priorityHigh") : t("objectives.priorityNormal"),
  );
  const deadline = h("input", { type: "date", value: objective.deadline ?? "" }) as HTMLInputElement;
  const description = h(
    "textarea",
    { rows: "3", maxlength: String(OBJECTIVE_DESCRIPTION_MAX), placeholder: t("objectives.descriptionPlaceholder") },
    objective.description,
  ) as HTMLTextAreaElement;
  const stateField = h("label.field", null, h("span", null, t("objectives.state")), state);
  const targetField = h(
    "label.field",
    null,
    h("span", null, t("objectives.target")),
    target,
    h("small", null, t("objectives.targetHelp")),
  );
  /** The state for state goals, the target for influence goals. */
  const showFields = () => {
    stateField.hidden = goal.value !== "reachState" && goal.value !== "avoidState";
    targetField.hidden = goal.value !== "raiseInfluence" && goal.value !== "lowerInfluence";
  };
  goal.addEventListener("change", showFields);
  showFields();
  const answer = await dialog(
    objective.id ? t("objectives.edit") : t("objectives.add"),
    [
      h("p.sub", null, serverName(server)),
      h(
        "div.objective-form",
        null,
        h("label.field", null, h("span", null, t("objectives.system")), system),
        h(
          "label.field",
          null,
          h("span", null, t("objectives.faction")),
          faction,
          h(
            "datalist",
            { id: factionList },
            server.status.factions.map((f) => h("option", { value: f })),
          ),
        ),
        h("label.field", null, h("span", null, t("objectives.kind")), kind),
        h("label.field", null, h("span", null, t("objectives.goal")), goal),
        stateField,
        targetField,
        h("label.field", null, h("span", null, t("objectives.priority")), priority),
        h("label.field", null, h("span", null, t("objectives.deadline")), deadline),
        h("label.field.wide", null, h("span", null, t("objectives.description")), description),
      ),
    ],
    [
      { label: t("common.cancel"), value: "no" },
      { label: t("objectives.save"), value: "yes", primary: true },
    ],
  );
  if (answer !== "yes") return;
  if (!system.value.trim() || !faction.value.trim()) {
    toast(t("objectives.missing"));
    return;
  }
  const goalValue = goal.value as BotObjective["goal"];
  const targetValue = target.value.trim() === "" ? undefined : Number(target.value);
  await save(ctx, server, {
    ...objective,
    system: system.value.trim(),
    faction: faction.value.trim(),
    kind: kind.value === "attack" ? "attack" : "defence",
    goal: goalValue,
    state: goalValue === "reachState" || goalValue === "avoidState" ? state.value : undefined,
    target:
      (goalValue === "raiseInfluence" || goalValue === "lowerInfluence") &&
      targetValue !== undefined &&
      Number.isFinite(targetValue)
        ? Math.min(100, Math.max(0, targetValue))
        : undefined,
    priority: priority.value === "high" ? "high" : "normal",
    deadline: deadline.value || undefined,
    description: description.value.trim().slice(0, OBJECTIVE_DESCRIPTION_MAX),
  });
}
