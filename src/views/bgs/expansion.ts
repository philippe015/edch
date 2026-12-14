// An explicit, bounded nearby-system search. Results stay local to the current BGS view.

import { t } from "../../platform/i18n.js";
import { h } from "../../ui/dom.js";
import { relTime } from "../../ui/format.js";
import { fmtLy, nearbyFactionSystems } from "../../services/spansh.js";
import { expansionCandidates, type NearbyFactionSystem } from "../../features/bgs/expansion.js";
import type { BgsSystemRow } from "../../features/bgs/analysis.js";
import { systemLink } from "../shared/links.js";

/** Suggestions to investigate, not an automatic expansion prediction. */
export class ExpansionPanel {
  private key = "";
  private origin = "";
  private radius = 20;
  private loading = false;
  private failed = false;
  private results?: NearbyFactionSystem[];
  private generation = 0;

  render(rows: BgsSystemRow[], faction: string, redraw: () => void): HTMLElement | null {
    if (this.key !== faction) {
      this.key = faction;
      this.origin = "";
      this.reset();
    }
    const origins = rows.filter(
      (row) => row.alerts.includes("expansion") || [row.state, ...row.active, ...row.pending].includes("Expansion"),
    );
    if (!origins.length) return null;
    if (!origins.some((row) => row.system === this.origin)) {
      this.origin = origins[0].system;
      this.reset();
    }
    const candidates = this.results && expansionCandidates(this.results, faction, this.origin, this.radius);
    return h(
      "section.card",
      null,
      h("h3", null, t("bgs.expansionPlanner")),
      h("p.sub", null, t("bgs.expansionPlannerHelp")),
      h(
        "div.row",
        null,
        h(
          "select",
          {
            "aria-label": t("bgs.system"),
            onchange: (event: Event) => {
              this.origin = (event.target as HTMLSelectElement).value;
              this.reset();
              redraw();
            },
          },
          origins.map((row) => h("option", { value: row.system, selected: row.system === this.origin }, row.system)),
        ),
        h(
          "select",
          {
            "aria-label": t("bgs.expansionRadius"),
            onchange: (event: Event) => {
              this.radius = Number((event.target as HTMLSelectElement).value);
              this.reset();
              redraw();
            },
          },
          [10, 20, 30, 50].map((radius) =>
            h("option", { value: String(radius), selected: radius === this.radius }, fmtLy(radius)),
          ),
        ),
        h(
          "button.primary",
          { disabled: this.loading, onclick: () => void this.search(redraw) },
          this.loading ? t("common.searching") : t("bgs.expansionSearch"),
        ),
      ),
      this.failed ? h("p.bad", null, t("bgs.loadFailed")) : null,
      candidates
        ? candidates.length
          ? h(
              "ul",
              null,
              candidates.map((system) =>
                h(
                  "li",
                  null,
                  systemLink(system.name),
                  h("span.sub", null, " · ", fmtLy(system.distance!), " · ", relTime(system.updatedAt!)),
                ),
              ),
            )
          : h("p.sub", null, t("bgs.expansionNone"))
        : null,
    );
  }

  private reset() {
    this.generation += 1;
    this.results = undefined;
    this.failed = false;
    this.loading = false;
  }

  private async search(redraw: () => void) {
    const generation = ++this.generation;
    this.loading = true;
    this.failed = false;
    this.results = undefined;
    redraw();
    try {
      const systems = await nearbyFactionSystems(this.origin, this.radius);
      if (generation === this.generation) this.results = systems;
    } catch {
      if (generation === this.generation) this.failed = true;
    } finally {
      if (generation === this.generation) {
        this.loading = false;
        redraw();
      }
    }
  }
}
