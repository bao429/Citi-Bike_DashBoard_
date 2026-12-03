// Chart registry. To add a chart: write a definition (see any file in this folder) and list it here.
//
// A chart definition:
//   id, name, group           registry key, name in the Explore picker, picker group
//   controls                  [{ key, label, options: [[value, label]], when?(opts), get?(), set?(v) }]
//   defaults                  default option values
//   title(opts), sub(opts)    card heading and one-line description
//   source                    which table(s) feed it (shown in the card footer)
//   render(body, opts, ctx)   draw into body; ctx = { width, legend (element) }
//   keep, bare                keep body between renders (maps) / draw without a card frame (KPI tiles)

import { kpis } from "./kpis.js";
import { trend, hourly, weekday, monthly } from "./time.js";
import { share, box, summary, heatmap, durdist, hourshare, monthmix } from "./riders.js";
import { map, toproutes, routehour, routegroup, routesummary, topstations } from "./routes.js";

export const CHARTS = Object.fromEntries([kpis, trend, hourly, weekday, monthly, share, summary, durdist, heatmap, hourshare, monthmix, box,
  map, toproutes, routehour, routegroup, routesummary, topstations].map(c => [c.id, c]));

/** Charts offered in the Explore picker, grouped by research question. */
export const PICKER = ["Time", "Riders", "Routes"].map(g => [g, Object.values(CHARTS).filter(c => c.group === g)]);
