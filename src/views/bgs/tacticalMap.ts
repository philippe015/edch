// Optional X/Z overview of the known faction systems; use the existing system links.

import { t } from "../../platform/i18n.js";
import { h } from "../../ui/dom.js";
import type { BgsSystemRow } from "../../features/bgs/analysis.js";
import { tacticalPoints } from "../../features/bgs/tacticalMap.js";
import { systemLink } from "../shared/links.js";

/** Interactive markers select a system without changing game state or contacting a service. */
export function tacticalMapCard(rows: BgsSystemRow[]): HTMLElement | null {
  const points = tacticalPoints(rows);
  if (!points.length) return null;
  const selected = h("div", { "aria-live": "polite" });
  const choose = (row: BgsSystemRow) => {
    const status = row.alerts.includes("conflict")
      ? t("bgs.alertConflict")
      : row.controls
        ? t("bgs.controls")
        : t("bgs.system");
    selected.replaceChildren(systemLink(row.system), h("span.sub", null, " · ", status));
  };
  return h(
    "section.card",
    null,
    h("h3", null, t("bgs.tacticalMapTitle")),
    h("p.sub", null, t("bgs.tacticalMapHelp", { count: rows.length - points.length })),
    h(
      "div",
      { style: { position: "relative", aspectRatio: "1", maxWidth: "480px", border: "1px solid currentColor" } },
      points.map(({ row, x, y }) =>
        h(
          "button.ghost",
          {
            type: "button",
            title: row.system,
            "aria-label": row.system,
            onclick: () => choose(row),
            style: {
              position: "absolute",
              left: x + "%",
              top: y + "%",
              transform: "translate(-50%, -50%)",
              padding: "0",
              minWidth: "20px",
              minHeight: "20px",
            },
          },
          row.alerts.includes("conflict") ? "◆" : row.controls ? "●" : "○",
        ),
      ),
    ),
    h("p.sub", null, "◆ ", t("bgs.alertConflict"), " · ● ", t("bgs.controls"), " · ○ ", t("bgs.tacticalPresence")),
    h(
      "select",
      {
        "aria-label": t("bgs.system"),
        onchange: (event: Event) => {
          const index = Number((event.target as HTMLSelectElement).value);
          if (index >= 0 && points[index]) choose(points[index].row);
        },
      },
      h("option", { value: "-1" }, t("bgs.system")),
      points.map(({ row }, index) => h("option", { value: String(index) }, row.system)),
    ),
    selected,
  );
}
