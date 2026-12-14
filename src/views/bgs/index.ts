// BGS page: the objectives of the Discord servers linked (objectives.ts), and a minor faction to
// follow. Its systems (your own visits from the journal; Spansh's list and EDSM's influence history
// on request, kept between sessions), the trend and forecast of each, what needs attention and
// what to do there, what you did for it since the tick or over
// a day or a week, and a tour of the systems whose data is old. Nothing is sent from here: in
// BGS or Invisible mode, the tour reads fresh data but shares nothing (services/sync).

import { HISTORY_DAYS } from "../../game/activity/index.js";
import { gameName, t } from "../../platform/i18n.js";
import { log } from "../../platform/logger.js";
import { knownTick, refreshTick } from "../../services/bgsTick.js";
import { edsmFactions } from "../../services/edsm.js";
import { factionSystems, fmtLy } from "../../services/spansh.js";
import {
  type BgsHistory,
  HISTORY_KEEP_DAYS,
  loadBgsHistory,
  recordSystem,
  sampleOf,
  saveBgsHistory,
} from "../../state/bgsHistory.js";
import type { Ctx, View } from "../../state/context.js";
import { referenceOf } from "../../state/context.js";
import { eliteBgsFactionSystems } from "../../services/eliteBgs.js";
import { eliteBgsSnapshot } from "../../features/bgs/eliteBgsMerge.js";

import { callout, fmt, h, icon, replace } from "../../ui/dom.js";
import { debugSource } from "../../ui/debugSource.js";
import { credits, relTime } from "../../ui/format.js";
import {
  activityFor,
  adviceFor,
  FORECAST_DAYS,
  type BgsAlertKind,
  type BgsSystemRow,
  factionRows,
  refreshTour,
} from "../../features/bgs/analysis.js";
import { setBgsTourStops, startBgsTour } from "../../features/bgs/tourCopy.js";
import { systemLink } from "../shared/links.js";
import { factionField } from "../shared/factionField.js";
import { objectivesCard } from "./objectives.js";
import { bgsShared } from "../../state/bgsShared.js";
import { STALE_DAY_CHOICES } from "../../state/bgsSettings.js";

/** Site names shown next to public data (the same in every language). */
const PUBLIC_SOURCE_LABELS: Record<string, string> = { spansh: "Spansh", edsm: "EDSM", elitebgs: "EliteBGS" };

/** Data from a public site (Spansh, EDSM, EliteBGS), as opposed to your journal or your squadron. */
const isPublicSource = (source: string) => source === "spansh" || source === "edsm" || source === "elitebgs";

/** Periods of "what you did": since the last BGS tick (when known), the last 24 hours, 7 days. */
const PERIODS = { tick: 0, day: 86_400_000, week: 7 * 86_400_000 } as const;
type Period = keyof typeof PERIODS;

const ALERT_LABELS = (): Record<BgsAlertKind, string> => ({
  expansion: t("bgs.alertExpansion"),
  retreat: t("bgs.alertRetreat"),
  rivalClose: t("bgs.alertRivalClose"),
  conflict: t("bgs.alertConflict"),
  staleData: t("bgs.alertStaleData"),
  notVisited: t("bgs.alertNotVisited"),
  atRisk: t("bgs.alertAtRisk"),
});

const ADVICE_LABELS = (): Record<string, string> => ({
  conflictZones: t("bgs.adviceConflictZones"),
  election: t("bgs.adviceElection"),
  trade: t("bgs.adviceTrade"),
  food: t("bgs.adviceFood"),
  medicines: t("bgs.adviceMedicines"),
  bounties: t("bgs.adviceBounties"),
  supplies: t("bgs.adviceSupplies"),
  rescue: t("bgs.adviceRescue"),
  usual: t("bgs.adviceUsual"),
});

/** Alerts that make a row stand out (the others are informative). */
const SERIOUS: BgsAlertKind[] = ["retreat", "conflict", "rivalClose", "atRisk"];

/** EDSM is asked about this many systems at most per update, nearest to trouble first. */
const EDSM_MAX_PER_UPDATE = 40;
/** A system EDSM was asked about this recently is skipped (its data changes once a day). */
const EDSM_RECHECK_MS = 2 * 3_600_000;
/** Pause between two EDSM requests, to stay well under its rate limit. */
const EDSM_PAUSE_MS = 400;
/** EDSM failing this many times in a row ends the update. */
const EDSM_MAX_FAILURES = 3;

/** A compact age: "12 min", "5 h", "1 d 12 h" (the BGS moves by the day, so no seconds). */
function ageShort(at: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
  if (minutes < 60) return t("bgs.ageMinutes", { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("bgs.ageHours", { hours });
  return t("bgs.ageDays", { days: Math.floor(hours / 24), hours: hours % 24 });
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Where an update stands, and how it ended. */
type Progress = { step: "spansh"; found: number; total: number } | { step: "edsm"; done: number; total: number };
interface UpdateResult {
  spansh?: { count: number; total: number; partial: boolean };
  spanshFailed: boolean;
  /** EliteBGS's systems, and how many of them Spansh didn't have. */
  eliteBgs?: { count: number; added: number };
  edsm: number;
  edsmFailed: boolean;
}

/**
 * The BGS page: the followed faction's systems (influence, rival, states, private and public data,
 * what to do), the refresh tour (folded, under the overview), and what you did for the faction.
 */
export class BgsView implements View {
  private root?: HTMLElement;
  private period: Period = "tick";
  /** Whether the refresh tour is unfolded (folded at each start). */
  private tourOpen = false;
  /** What the overview's clicked figure keeps in the systems table (undefined: every system). */
  private shownOnly?: BgsAlertKind | "controlled";
  /** What Spansh and EDSM told, kept between sessions (state/bgsHistory.ts). */
  private known: BgsHistory = loadBgsHistory();
  private loading?: Progress;
  private result?: UpdateResult;

  constructor(private ctx: Ctx) {}

  mount(root: HTMLElement) {
    this.root = root;
    this.render();
  }

  /** The tick is asked only while this page is shown with a faction followed (not at start-up). */
  private checkTick() {
    if (!this.faction || !this.root?.isConnected) return;
    const before = knownTick();
    void refreshTick().then((tick) => {
      if (tick !== before) this.render();
    });
  }

  update() {
    // Typing the faction's name: don't redraw under the cursor.
    if (this.root?.contains(document.activeElement) && document.activeElement?.tagName === "INPUT") return;
    this.render();
  }

  private get faction() {
    return this.ctx.store.state.settings.bgs.faction;
  }

  private setFaction(faction: string) {
    const name = faction.trim().slice(0, 120);
    if (name === this.faction) return;
    this.ctx.store.updateSettings({ bgs: { ...this.ctx.store.state.settings.bgs, faction: name } });
    this.result = undefined;
    this.render();
  }

  /**
   * The update, on request only: Spansh's list of the faction's systems, then EDSM's influence
   * history for those that need it most. Everything read is kept (state/bgsHistory.ts); nothing
   * is sent about the commander.
   */
  private async updateSystems() {
    const faction = this.faction;
    if (!faction || this.loading) return;
    const result: UpdateResult = { spanshFailed: false, edsm: 0, edsmFailed: false };
    this.loading = { step: "spansh", found: 0, total: 0 };
    this.result = undefined;
    this.render();
    const spanshNames = new Set<string>();
    try {
      const list = await factionSystems(faction, referenceOf(this.ctx), (found, total) => {
        this.loading = { step: "spansh", found, total };
        this.render();
      });
      for (const system of list.systems) {
        spanshNames.add(system.name.toLowerCase());
        const sample = system.updatedAt ? sampleOf(system.updatedAt, system.factions) : null;
        recordSystem(this.known, system.name, {
          coords: system.coords,
          snapshot: system.updatedAt
            ? { at: system.updatedAt, source: "spansh", controlling: system.controlling, factions: system.factions }
            : undefined,
          samples: sample ? [sample] : [],
        });
      }
      result.spansh = { count: list.systems.length, total: list.total, partial: list.partial };
      saveBgsHistory(this.known);
    } catch (error) {
      log.warn("bgs", `Spansh faction search failed: ${(error as Error)?.message ?? error}`);
      result.spanshFailed = true;
    }

    // EliteBGS: systems Spansh missed, and more recent influence for those it has.
    const fromEliteBgs = await eliteBgsFactionSystems(faction);
    let added = 0;
    for (const system of fromEliteBgs) {
      const key = system.name.toLowerCase();
      if (!spanshNames.has(key)) added += 1;
      const snapshot = eliteBgsSnapshot(system, this.known[key]?.latest);
      const sample = snapshot ? sampleOf(snapshot.at, snapshot.factions) : null;
      recordSystem(this.known, system.name, { coords: system.coords, snapshot, samples: sample ? [sample] : [] });
    }
    result.eliteBgs = { count: fromEliteBgs.length, added };
    if (fromEliteBgs.length) saveBgsHistory(this.known);

    const now = Date.now();
    const tick = knownTick();
    const rows = factionRows(
      faction,
      this.known,
      this.ctx.store.state.activity.bgs.observed,
      now,
      undefined,
      bgsShared(),
    );
    const due = rows
      .filter((row) => {
        const checked = this.known[row.system.toLowerCase()]?.edsmCheckedAt;
        return !checked || now - Date.parse(checked) >= EDSM_RECHECK_MS;
      })
      .slice(0, EDSM_MAX_PER_UPDATE);
    const since = now - HISTORY_KEEP_DAYS * 86_400_000;
    let failures = 0;
    for (const [index, row] of due.entries()) {
      this.loading = { step: "edsm", done: index, total: due.length };
      this.render();
      try {
        const answer = await edsmFactions(row.system, since);
        recordSystem(this.known, row.system, {
          snapshot: answer?.updatedAt
            ? { at: answer.updatedAt, source: "edsm", controlling: answer.controlling, factions: answer.factions }
            : undefined,
          samples: answer?.history ?? [],
          edsmCheckedAt: new Date().toISOString(),
        });
        if (answer) result.edsm += 1;
        failures = 0;
      } catch (error) {
        log.warn("bgs", `EDSM factions failed: ${(error as Error)?.message ?? error}`);
        if (++failures >= EDSM_MAX_FAILURES) {
          result.edsmFailed = true;
          break;
        }
      }
      await pause(EDSM_PAUSE_MS);
    }
    saveBgsHistory(this.known);
    log.info(
      "bgs",
      `Update: Spansh ${result.spanshFailed ? "failed" : `${result.spansh?.count ?? 0} system(s)`}, EDSM ${result.edsm}/${due.length}${result.edsmFailed ? " (stopped after failures)" : ""}`,
    );
    this.loading = undefined;
    this.result = result;
    this.render();
  }

  private render() {
    if (!this.root) return;
    const { activity, settings, cmdr } = this.ctx.store.state;
    const faction = this.faction;
    const position = cmdr.location?.pos;
    const rows = factionRows(
      faction,
      this.known,
      activity.bgs.observed,
      Date.now(),
      position,
      bgsShared(),
      settings.bgs.staleDays,
      tick,
    );
    this.checkTick();
    const period: Period = this.period === "tick" && !tick ? "day" : this.period;
    const since = period === "tick" ? tick! : new Date(Date.now() - PERIODS[period]).toISOString();
    const done = faction ? activityFor(activity.bgs.actions, faction, since) : [];
    const tour = refreshTour(rows, position);
    setBgsTourStops(tour.map((row) => row.system));
    const shareMode = settings.sync.shareMode;

    replace(
      this.root,
      h("header.view-head", null, h("div", null, h("h1", null, t("bgs.title")), h("p.sub", null, t("bgs.subtitle")))),
      objectivesCard(this.ctx, () => this.render()),
      this.factionCard(faction, rows),
      faction ? this.alertsSummary(rows) : null,
      faction ? this.tourCard(tour, shareMode) : null,
      faction ? this.activityCard(done, period, tick) : null,
      faction ? this.systemsCard(this.filtered(rows), tick) : null,
    );
  }

  private factionCard(faction: string, rows: BgsSystemRow[]): HTMLElement {
    const input = h("input", {
      type: "text",
      value: faction,
      maxlength: "120",
      spellcheck: false,
      placeholder: t("bgs.factionPlaceholder"),
      onchange: (e: Event) => this.setFaction((e.target as HTMLInputElement).value),
      onkeydown: (e: KeyboardEvent) => e.key === "Enter" && this.setFaction((e.target as HTMLInputElement).value),
    }) as HTMLInputElement;
    // The journal's factions, then every faction of the game, suggested while typing.
    const field = factionField(this.ctx, input, (name) => this.setFaction(name));
    const status = this.loading
      ? h(
          "p.sub",
          null,
          h("span.spinner"),
          " ",
          this.loading.step === "spansh"
            ? [t("bgs.loading", { found: this.loading.found, total: this.loading.total || "…" }), debugSource("Spansh")]
            : [t("bgs.loadingHistory", { done: this.loading.done, total: this.loading.total }), debugSource("EDSM")],
        )
      : this.result
        ? h(
            "p.sub",
            null,
            this.result.spanshFailed
              ? h("span.bad", null, t("bgs.loadFailed"))
              : this.result.spansh?.partial
                ? t("bgs.loadedPartial", { count: this.result.spansh.count, total: this.result.spansh.total })
                : t("bgs.loaded", { count: this.result.spansh?.count ?? 0 }),
            debugSource("Spansh"),
            this.result.eliteBgs?.count
              ? debugSource("EliteBGS", `${this.result.eliteBgs.count} (+${this.result.eliteBgs.added})`)
              : null,
            " ",
            this.result.edsmFailed
              ? h("span.bad", null, t("bgs.historyFailed"))
              : t("bgs.historyUpdated", { count: this.result.edsm }),
            debugSource("EDSM"),
          )
        : faction
          ? h(
              "p.sub",
              null,
              rows.some((row) => isPublicSource(row.source) || this.known[row.system.toLowerCase()])
                ? t("bgs.keptData", { days: HISTORY_KEEP_DAYS })
                : t("bgs.journalOnly"),
            )
          : null;
    return h(
      "section.card",
      null,
      h("h3", null, t("bgs.followedFaction")),
      h(
        "div.row",
        null,
        field,
        h(
          "button.primary",
          { disabled: !faction || Boolean(this.loading), onclick: () => void this.updateSystems() },
          t("bgs.update"),
        ),
      ),
      status,
    );
  }

  /** The rows the overview's clicked figure keeps (all of them when none is chosen). */
  private filtered(rows: BgsSystemRow[]): BgsSystemRow[] {
    const only = this.shownOnly;
    if (!only) return rows;
    return rows.filter((row) => (only === "controlled" ? row.controls : row.alerts.includes(only)));
  }

  private alertsSummary(rows: BgsSystemRow[]): HTMLElement {
    const labels = ALERT_LABELS();
    const staleDays = this.ctx.store.state.settings.bgs.staleDays;
    /** A figure of the overview: clicking it keeps only those systems in the table (again: all). */
    const figure = (filter: BgsAlertKind | "controlled" | undefined, count: number, label: string) =>
      h(
        `button.stat.stat-filter${this.shownOnly === filter ? ".active" : ""}`,
        {
          title: filter ? t("bgs.showOnly") : t("bgs.showAll"),
          "aria-pressed": String(this.shownOnly === filter),
          onclick: () => {
            this.shownOnly = this.shownOnly === filter ? undefined : filter;
            this.render();
            document
              .querySelector(".bgs-table-wrap, .bgs-systems")
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          },
        },
        h("strong", null, fmt(count)),
        h("span.sub", null, label),
      );
    const count = (kind: BgsAlertKind) => rows.filter((row) => row.alerts.includes(kind)).length;
    return h(
      "section.card",
      null,
      h(
        "div.bgs-card-head",
        null,
        h("h3", null, t("bgs.overview")),
        h(
          "label.check",
          { title: t("bgs.staleDaysHelp") },
          t("bgs.staleAfter") + " ",
          h(
            "select",
            {
              onchange: (e: Event) => {
                const days = Number((e.target as HTMLSelectElement).value);
                this.ctx.store.updateSettings({ bgs: { ...this.ctx.store.state.settings.bgs, staleDays: days } });
              },
            },
            STALE_DAY_CHOICES.map((days) =>
              h("option", { value: String(days), selected: days === staleDays }, t("bgs.days", { count: days })),
            ),
          ),
        ),
      ),
      h(
        "div.stats",
        null,
        figure(undefined, rows.length, t("bgs.systems")),
        figure("controlled", rows.filter((row) => row.controls).length, t("bgs.controlled")),
        (["conflict", "atRisk", "retreat", "rivalClose", "expansion", "staleData"] as BgsAlertKind[]).map((kind) =>
          figure(
            kind,
            count(kind),
            kind === "staleData" ? t("bgs.staleOlderThan", { count: staleDays }) : labels[kind],
          ),
        ),
      ),
      this.shownOnly ? h("p.sub", null, t("bgs.filterHint")) : null,
    );
  }

  private activityCard(done: ReturnType<typeof activityFor>, shown: Period, tick?: string): HTMLElement {
    const periodButton = (period: Period, label: string) =>
      h(
        `button${shown === period ? ".active" : ""}`,
        {
          disabled: period === "tick" && !tick,
          title:
            period === "tick" ? (tick ? t("bgs.tickAt", { time: relTime(tick) }) : t("bgs.tickUnknown")) : undefined,
          onclick: () => {
            this.period = period;
            this.render();
          },
        },
        label,
      );
    const cr = (n: number) => (n ? credits(n) : "—");
    return h(
      "section.card",
      null,
      h(
        "div.bgs-card-head",
        null,
        h("h3", null, t("bgs.yourActivity")),
        h(
          "div.segmented",
          null,
          periodButton("tick", t("bgs.sinceTick")),
          periodButton("day", t("bgs.last24h")),
          periodButton("week", t("bgs.last7days")),
        ),
      ),
      h("p.sub", null, t("bgs.activityHelp", { days: HISTORY_DAYS })),
      done.length
        ? h(
            "div.bgs-table-wrap",
            null,
            h(
              "table.table.bgs-table",
              null,
              h(
                "thead",
                null,
                h(
                  "tr",
                  null,
                  [
                    t("bgs.system"),
                    t("bgs.missions"),
                    t("bgs.bounties"),
                    t("bgs.combatBonds"),
                    t("bgs.trade"),
                    t("bgs.exploration"),
                    t("bgs.against"),
                  ].map((label) => h("th", null, label)),
                ),
              ),
              h(
                "tbody",
                null,
                done.map((row) =>
                  h(
                    "tr",
                    null,
                    h("td", null, systemLink(row.system)),
                    h(
                      "td",
                      null,
                      row.missions
                        ? `${fmt(row.missions)} (${row.influence >= 0 ? "+" : ""}${fmt(row.influence)} ${t("bgs.influencePlus")})`
                        : "—",
                    ),
                    h("td", null, cr(row.bounties)),
                    h("td", null, cr(row.combatBonds)),
                    h("td", null, cr(row.tradeProfit + row.blackMarket)),
                    h("td", null, cr(row.exploration)),
                    h(`td${row.against ? ".bad" : ""}`, null, row.against ? fmt(row.against) : "—"),
                  ),
                ),
              ),
            ),
          )
        : h("p.sub", null, t("bgs.nothingDone")),
    );
  }

  private systemsCard(rows: BgsSystemRow[], tick?: string): HTMLElement {
    const labels = ALERT_LABELS();
    const advice = ADVICE_LABELS();
    const percent = (n?: number) => (n === undefined ? "?" : `${n.toFixed(1)} %`);
    /** The trend per day and the forecast, e.g. "▼ 1.2/d → 38.4 % in 3 d". */
    const trend = (row: BgsSystemRow) =>
      row.trend === undefined
        ? null
        : h(
            "div",
            { title: t("bgs.trendHelp", { days: FORECAST_DAYS }) },
            h(
              `div.bgs-line.${row.trend > 0 ? "ok" : row.trend < 0 ? "bad" : "sub"}`,
              null,
              `${row.trend > 0 ? "▲" : row.trend < 0 ? "▼" : "="} ${t("bgs.perDay", { value: Math.abs(row.trend).toFixed(1) })}`,
            ),
            row.forecast === undefined
              ? null
              : h("div.bgs-line.sub", null, `→ ${percent(row.forecast)} ${t("bgs.inDays", { days: FORECAST_DAYS })}`),
          );
    const states = (row: BgsSystemRow) =>
      [...new Set([row.state, ...row.active].filter((s) => s && s !== "None"))].map((s) => gameName(s));
    return h(
      "section.card",
      null,
      h(
        "h3.bgs-systems",
        null,
        this.shownOnly
          ? t("bgs.factionSystemsFiltered", {
              filter: this.shownOnly === "controlled" ? t("bgs.controlled") : ALERT_LABELS()[this.shownOnly],
              count: rows.length,
            })
          : t("bgs.factionSystems"),
      ),
      h("p.sub", null, t("bgs.systemsHelp"), tick ? ` ${t("bgs.lastTick", { time: relTime(tick) })}` : null),
      rows.length
        ? h(
            "div.bgs-table-wrap",
            null,
            h(
              "table.table.bgs-table",
              null,
              h(
                "thead",
                null,
                h(
                  "tr",
                  null,
                  [
                    t("bgs.system"),
                    t("bgs.influence"),
                    t("bgs.rival"),
                    t("bgs.states"),
                    t("bgs.privateData"),
                    t("bgs.publicData"),
                    t("bgs.toDo"),
                  ].map((label) => h("th", null, label)),
                ),
              ),
              h(
                "tbody",
                null,
                rows.map((row) =>
                  h(
                    `tr${row.alerts.some((a) => SERIOUS.includes(a)) ? ".bgs-attention" : ""}`,
                    null,
                    h(
                      "td",
                      null,
                      systemLink(row.system),
                      row.controls || row.distance !== undefined
                        ? h(
                            "div.bgs-line",
                            null,
                            row.controls
                              ? h("span.badge.hit", { title: t("bgs.controlsHelp") }, t("bgs.controls"))
                              : null,
                            row.distance !== undefined ? h("small.sub", null, fmtLy(row.distance)) : null,
                          )
                        : null,
                    ),
                    h(
                      "td",
                      null,
                      percent(row.influence),
                      trend(row),
                      row.tickComparison
                        ? h(
                            "div.bgs-line.sub",
                            {
                              title: t("bgs.tickComparisonHelp", {
                                before: relTime(row.tickComparison.beforeAt),
                                after: relTime(row.tickComparison.afterAt),
                              }),
                            },
                            t("bgs.tickComparison", {
                              value: (row.tickComparison.delta > 0 ? "+" : "") + row.tickComparison.delta.toFixed(1),
                            }),
                          )
                        : null,
                    ),
                    h(
                      "td",
                      null,
                      row.rival
                        ? h(
                            "span",
                            { title: row.rival.name },
                            `${row.rival.gap >= 0 ? "+" : ""}${row.rival.gap.toFixed(1)} · ${row.rival.name}`,
                            row.rival.forecastGap === undefined
                              ? null
                              : h(
                                  `div.bgs-line.${row.rival.forecastGap <= 0 ? "bad" : "sub"}`,
                                  null,
                                  `→ ${row.rival.forecastGap >= 0 ? "+" : ""}${row.rival.forecastGap.toFixed(1)} ${t("bgs.inDays", { days: FORECAST_DAYS })}`,
                                ),
                          )
                        : "—",
                    ),
                    h(
                      "td",
                      null,
                      states(row).map((s) => h("span.badge", null, s)),
                      row.pending.length
                        ? h("small.sub", null, ` ${t("bgs.pending")} ${row.pending.map((s) => gameName(s)).join(", ")}`)
                        : null,
                      row.alerts
                        .filter((a) => a !== "staleData" && a !== "notVisited")
                        .map((a) => h(`span.badge.${SERIOUS.includes(a) ? "warn" : "muted"}`, null, labels[a])),
                    ),
                    this.ageCell(row.privateAt, tick, {
                      bad: row.alerts.includes("notVisited"),
                      // Seen by a member of the squadron, received from its Discord bot.
                      note:
                        row.privateSource === "discord"
                          ? h("span", { title: t("bgs.fromDiscordHelp") }, icon("chat"), " Discord")
                          : undefined,
                    }),
                    this.ageCell(row.publicAt, tick, {
                      bad: row.alerts.includes("staleData") && isPublicSource(row.source),
                      note: row.publicSource ? PUBLIC_SOURCE_LABELS[row.publicSource] : undefined,
                      // The private data is newer: the public data doesn't show it yet.
                      behind: Boolean(row.privateAt && (!row.publicAt || row.publicAt < row.privateAt)),
                    }),
                    h(
                      "td",
                      null,
                      adviceFor(row)
                        .map((key) => advice[key])
                        .join(" · "),
                    ),
                  ),
                ),
              ),
            ),
          )
        : h("p.sub", null, t("bgs.noSystems")),
    );
  }

  /**
   * A data age cell, "1 d 12 h", with where it comes from, "before tick" when it was seen before
   * the last BGS tick, and for public data a note when your own visit is newer.
   */
  private ageCell(
    at: string | undefined,
    tick: string | undefined,
    options: { bad?: boolean; note?: string | Node; behind?: boolean },
  ): HTMLElement {
    return h(
      `td${options.bad ? ".bad" : ""}`,
      { "data-sort": at ?? "", title: at ? new Date(at).toLocaleString() : undefined },
      at ? ageShort(at) : "—",
      at && options.note
        ? h("div.bgs-line.sub", null, typeof options.note === "string" ? debugSource(options.note) : options.note)
        : null,
      at && tick && at < tick
        ? h("div.bgs-line", null, h("span.badge.muted", { title: t("bgs.beforeTickHelp") }, t("bgs.beforeTick")))
        : null,
      options.behind ? h("div.bgs-line.bgs-behind", { title: t("bgs.publicBehindHelp") }, t("bgs.publicBehind")) : null,
    );
  }

  /**
   * The refresh tour, right under the overview: folded by default (this session's choice is kept
   * while the page redraws), its head saying how many systems wait to be refreshed.
   */
  private tourCard(tour: BgsSystemRow[], shareMode: string): HTMLElement {
    const label = t("bgs.tourWaiting");
    return h(
      "details.card.bgs-tour-card",
      {
        open: this.tourOpen,
        ontoggle: (event: Event) => (this.tourOpen = (event.currentTarget as HTMLDetailsElement).open),
      },
      h(
        "summary",
        null,
        h("h3", null, t("bgs.refreshTour")),
        tour.length
          ? h(
              "span.badge.warn.bgs-tour-count",
              { title: label, "aria-label": `${tour.length} ${label}` },
              String(tour.length),
            )
          : null,
      ),
      h("p.sub", null, t("bgs.refreshTourHelp")),
      tour.length ? h("p.sub", null, t("bgs.tourAutoCopyHelp")) : null,
      shareMode === "normal" ? null : callout("info", t("shareMode.invisible"), t("bgs.tourInvisibleMode")),
      tour.length
        ? h(
            "ol.bgs-tour",
            null,
            tour.map((row) =>
              h(
                "li",
                // Clicking a stop starts the tour: arriving there copies the next one.
                { onclick: () => startBgsTour(row.system) },
                systemLink(row.system),
                h("small.sub", null, ` ${row.dataAt ? relTime(row.dataAt) : "?"}`),
              ),
            ),
          )
        : h("p.sub", null, t("bgs.nothingToRefresh")),
    );
  }
}
