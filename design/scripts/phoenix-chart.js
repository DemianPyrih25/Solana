/**
 * @schema 2.11
 * @input lo: number = 50
 * @input hi: number = 76
 * @input nowAt: number = 0.7
 * @input lineColor: color = #161615
 * @input lineWidth: number = 1.75
 * @input area: boolean = true
 * @input dot: boolean = true
 * @input areaColor: color = #16161512
 * @input ruleColor: color = #1616152E
 * @input haloColor: color = #16161514
 * @input dotStroke: color = #ECEBE7
 */
// PHOENIX-DATA-START
const DATA = [72.55,72.24,71.93,70.72,70.47,71.36,71.46,71.25,71.81,71.98,71.94,71.82,72.04,71.73,71.61,71.22,71.72,71,71.41,70.59,70.8,70.71,70.89,71,70.43,70.31,70.72,71.44,71.96,72.54,72.21,72.12,73.62,73.92,73.5,73.41,73.07,73.15,73.29,73.44,73.69,73.62,73.92,73.23,73.59,73.42,73.26,73.05,73.7,73.67,73.62,73.24,72.48,72.44,72.56,72.19,72.32,72.42,72.75,72.4,72.42,72.78,72.91,72.35,72.29,72.54,72.38,72.46,72.27,72.22,72.48,72.13,71.99,72.73,72.45,71.58,71.32,70.49,70.92,71.31,70.99,71.26,70.59,67.81,67.73,67.06,66.91,65.32,64.52,64.14,63.33,65.27,66.2,68.15,68.45,67.68,67.17,66.51,68.34,69.39,69.86,68.75,69.24,68.65,68.18,68.09,67.42,66.85,67.73,67,66.97,66.57,67.11,66.65,66.1,65.95,64.89,64.33,64.3,63.95,62.46,62.13,62.33,60.73,56.49,57.58,56.14,55.11,56.24,56.27,56.97,57.04,57.57,57.8,57.61,56.82,56.7,56.44,53.94,55.17,55.32,54.16,55.76,56.95,56.18,56.23,56.57,57.24,56.17,56.62,57.33,58.89,59.11,59.19,58.69,58.76,58.52,59.29,58.98,59.43,59.91,60,61.47,60.73,61.1,61.73,62.44,61.83];
const ASOF = "2026-12-06T17:00:00Z";
// PHOENIX-DATA-END
const W = pencil.width, H = pencil.height, I = pencil.input;
const xNow = W * I.nowAt;
const y = p => (I.hi - p) / (I.hi - I.lo) * H;
const pts = DATA.map((p, i) => [i / (DATA.length - 1) * xNow, y(p)]);
const d = "M" + pts.map(p => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L");
const last = pts[pts.length - 1];
const nodes = [];
if (I.area) nodes.push({ type: "path", name: "Price Area", x: 0, y: 0, width: W, height: H, viewBox: [0, 0, W, H], geometry: d + " L" + xNow.toFixed(1) + " " + H + " L0 " + H + " Z", fill: { type: "gradient", gradientType: "linear", rotation: 180, colors: [{ color: I.areaColor, position: 0 }, { color: I.areaColor.slice(0, 7) + "00", position: 1 }] } });
nodes.push({ type: "path", name: "Price Line (Phoenix mark, 1h)", x: 0, y: 0, width: W, height: H, viewBox: [0, 0, W, H], geometry: d, stroke: I.lineColor, strokeWidth: I.lineWidth, strokeLinejoin: "round", strokeLinecap: "round" });
if (I.dot) {
  nodes.push({ type: "path", name: "Now Rule", x: xNow, y: 0, width: 1, height: H, viewBox: [0, 0, 1, H], geometry: "M0.5 0 L0.5 " + H, stroke: I.ruleColor, strokeWidth: 1, strokeDash: [2, 5] });
  nodes.push({ type: "ellipse", name: "Now Pulse", x: last[0] - 14, y: last[1] - 14, width: 28, height: 28, fill: I.haloColor });
  nodes.push({ type: "ellipse", name: "Now Dot", x: last[0] - 5, y: last[1] - 5, width: 10, height: 10, fill: I.lineColor, stroke: I.dotStroke, strokeWidth: 2 });
}
return nodes;
