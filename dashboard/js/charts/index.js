// Chart registry. To add a chart: write a definition (see any file in this folder), list it here and place it in
// a workspace in views.js.
//
// A chart definition:
//   id, name, group           registry key, display name, which question it belongs to
//   controls                  [{ key, label, options: [[value, label]], when?(opts), get?(), set?(v) }]
//                             (get/set: the control mirrors global state, e.g. the time-of-day band)
//   defaults                  default option values
//   title(opts), sub(opts)    card heading and one-line description
//   source                    which table(s) feed it (shown in the card's ⓘ tooltip)
//   render(body, opts, ctx)   draw into body; ctx = { width, height, legend (element) }. Charts fill ctx.height;
//                             lists and tables may be taller (their panel scrolls).
//   keep, bare                keep body between renders (maps) / draw without a card frame (KPI tiles)

import { kpis } from "./kpis.js";
import { trend, hourly, weekday, monthly, demandfacts } from "./time.js";
import { share, box, summary, heatmap, durdist, hourshare, monthmix } from "./riders.js";
import { map, toproutes, routehour, routegroup, routesummary, topstations } from "./routes.js";
import { netmap, netlist, stationprofile, netheat, stationfacts } from "./rebalance.js";
import { ovdemand, ovriders, ovrebal, ovroutes, ovhighlights } from "./overview.js";

export const CHARTS = Object.fromEntries([kpis, trend, hourly, weekday, monthly, demandfacts, share, summary, durdist, heatmap,
  hourshare, monthmix, box, map, toproutes, routehour, routegroup, routesummary, topstations,
  netmap, netlist, stationprofile, netheat, stationfacts, ovdemand, ovriders, ovrebal, ovroutes, ovhighlights].map(c => [c.id, c]));
