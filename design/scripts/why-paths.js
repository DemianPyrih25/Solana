/**
 * @schema 2.11
 * @input price: number = 61.83
 * @input target: number = 70
 * @input floor: number = 58
 * @input n: number = 1000
 * @input seed: number = 36
 * @input upColor: color = #4E7A5D
 * @input downColor: color = #B5654A
 * @input inkColor: color = #161615
 * @input haloColor: color = #FBFBF9
 * @input lineWidth: number = 1
 * @input progress: number = 1
 * @input pathOpacity: number = 0.2
 * @input drawCount: number = 320
 * @input highlight: number = 2
 * @input originX: number = 28
 * @input padTop: number = 28
 * @input padBottom: number = 28
 * @input padRight: number = 12
 * @input stepsPerRange: number = 30
 * @input timeWarp: number = 0.75
 * @input sampleSpacing: number = 4
 * @input levels: boolean = true
 * @input nowLine: boolean = true
 * @input rug: boolean = true
 * @input origin: boolean = true
 */
// Before - "Why X%?" explainer. Deterministic seeded driftless random walks that start at
// the current price and stop at the first touch of the target (top) or floor (bottom).
// The share that touches the target first converges to b/(a+b), a = target - price, b = price - floor.
// Siegmund's continuity correction (0.5826 sigma) removes the discrete-step overshoot bias.
// Time axis: x = (t/S)^timeWarp up to 90% of the width (timeWarp < 1 opens the fan near the origin), then compressed so the slowest paths still end in frame.
// The last node's name reports the tally, e.g. "Stats 319 target / 681 floor / 0 open of 1000".
const W = pencil.width, H = pencil.height, I = pencil.input;
const T = Math.max(I.target, I.floor), F = Math.min(I.target, I.floor);
const P = Math.min(T - 1e-9, Math.max(F + 1e-9, I.price));
const N = Math.max(1, Math.min(4000, Math.floor(I.n)));
const D = Math.max(0, Math.min(N, Math.floor(I.drawCount)));
const range = T - F, sig = range / Math.max(6, I.stepsPerRange), corr = 0.5826 * sig;
const prog = Math.max(0, Math.min(1, I.progress));
const x0 = I.originX, x1 = W - I.padRight, span = Math.max(1, x1 - x0);
const yT = I.padTop, yF = H - I.padBottom;
const Y = p => yT + (T - p) / range * (yF - yT);
const hex = (c, a) => String(c).slice(0, 7) + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");
function rng(s) { return function () { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const walks = [];
for (let i = 0; i < N; i++) {
  const r = rng((I.seed * 100003 + i * 7919 + 1) | 0);
  let p = P, s = 0, hit = 0; const ys = [p];
  while (s < 20000) {
    const g = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
    p += g * sig; s++;
    if (p >= T - corr) { hit = 1; ys.push(T); break; }
    if (p <= F + corr) { hit = -1; ys.push(F); break; }
    ys.push(p);
  }
  walks.push({ ys, hit, t: s });
}
const times = walks.map(w => w.t).sort((a, b) => a - b);
const S = Math.max(4, times[Math.floor(times.length * 0.985)]);
const u0 = 0.9;
const gw = Math.max(0.3, Math.min(1.5, I.timeWarp));
const fx = s => { const u = s / S; return u <= u0 ? u0 * Math.pow(u / u0, gw) : u0 + (1 - u0) * (1 - Math.exp(-(u - u0) / (1 - u0))); };
const finv = q => q <= u0 ? u0 * Math.pow(q / u0, 1 / gw) * S : q >= 0.99999 ? Infinity : (u0 - (1 - u0) * Math.log(1 - (q - u0) / (1 - u0))) * S;
const tNow = finv(prog);
const X = s => x0 + span * fx(s);
const stride = Math.max(1, Math.round(Math.max(1, I.sampleSpacing) / (span / S)));
let up = 0, dn = 0;
for (const w of walks) { if (w.t <= tNow) { if (w.hit > 0) up++; else if (w.hit < 0) dn++; } }
const open = N - up - dn;
const f1 = v => Math.round(v * 10) / 10;
function geom(w) {
  const last = Math.min(w.t, Math.floor(tNow));
  let d = "M" + f1(X(0)) + " " + f1(Y(w.ys[0]));
  for (let s = stride; s < last; s += stride) d += "L" + f1(X(s)) + " " + f1(Y(w.ys[s]));
  if (last > 0) d += "L" + f1(X(last)) + " " + f1(Y(w.ys[last]));
  return d;
}
const out = [];
const P0 = { type: "path", x: 0, y: 0, width: W, height: H, viewBox: [0, 0, W, H] };
const B = 24;
const groups = { up: [], dn: [], open: [] };
for (let i = 0; i < D; i++) { const w = walks[i]; const k = w.t <= tNow ? (w.hit > 0 ? "up" : "dn") : "open"; groups[k].push(i); }
const col = { up: I.upColor, dn: I.downColor, open: I.inkColor };
const op = { up: I.pathOpacity, dn: I.pathOpacity, open: I.pathOpacity * 1.25 };
for (const k of ["open", "dn", "up"]) {
  const ids = groups[k]; const per = Math.ceil(ids.length / B) || 1;
  for (let b = 0; b * per < ids.length; b++) {
    const d = ids.slice(b * per, (b + 1) * per).map(i => geom(walks[i])).join("");
    out.push({ ...P0, name: "Paths " + k + " " + (b + 1), geometry: d, stroke: hex(col[k], op[k]), strokeWidth: I.lineWidth * 0.8, strokeLinejoin: "round", strokeLinecap: "round" });
  }
}
if (I.nowLine) out.push({ ...P0, name: "Now Price Line", geometry: "M" + f1(x0) + " " + f1(Y(P)) + "L" + f1(x1) + " " + f1(Y(P)), stroke: hex(I.inkColor, 0.28), strokeWidth: 1, strokeDash: [2, 4] });
if (I.levels) {
  out.push({ ...P0, name: "Target Line", geometry: "M0 " + f1(yT) + "L" + W + " " + f1(yT), stroke: I.upColor, strokeWidth: 1.5 });
  out.push({ ...P0, name: "Floor Line", geometry: "M0 " + f1(yF) + "L" + W + " " + f1(yF), stroke: I.downColor, strokeWidth: 1.5 });
}
if (I.rug) {
  let du = "", dd = "";
  for (const w of walks) { if (w.t > tNow || !w.hit) continue; const x = f1(X(w.t)); if (w.hit > 0) du += "M" + x + " " + f1(yT - 1) + "L" + x + " " + f1(yT - 7); else dd += "M" + x + " " + f1(yF + 1) + "L" + x + " " + f1(yF + 7); }
  if (du) out.push({ ...P0, name: "Touch Rug Target", geometry: du, stroke: hex(I.upColor, 0.55), strokeWidth: 1 });
  if (dd) out.push({ ...P0, name: "Touch Rug Floor", geometry: dd, stroke: hex(I.downColor, 0.55), strokeWidth: 1 });
}
if (prog < 0.999 && groups.open.length) {
  let dh = "";
  for (const i of groups.open) { const w = walks[i]; const s = Math.floor(tNow); const x = f1(X(s)), y = f1(Y(w.ys[s])); dh += "M" + f1(x - 1.2) + " " + y + "a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0"; }
  out.push({ ...P0, name: "Path Heads", geometry: dh, fill: hex(I.inkColor, 0.55) });
}
const hl = Math.max(0, Math.floor(I.highlight));
if (hl > 0) {
  const pick = (sign) => walks.map((w, i) => [w, i]).filter(([w]) => w.hit === sign && w.t > S * 0.25 && w.t < S * 0.7).slice(0, hl);
  for (const [w, i] of [...pick(1), ...pick(-1)]) {
    const done = w.t <= tNow; const c = done ? (w.hit > 0 ? I.upColor : I.downColor) : I.inkColor;
    out.push({ ...P0, name: "Highlight Path " + i, geometry: geom(w), stroke: hex(c, done ? 0.85 : 0.6), strokeWidth: I.lineWidth * 1.4, strokeLinejoin: "round", strokeLinecap: "round" });
    if (done) { const x = X(w.t), y = w.hit > 0 ? yT : yF; out.push({ type: "ellipse", name: "Highlight Touch " + i, x: x - 4.5, y: y - 4.5, width: 9, height: 9, fill: c, stroke: I.haloColor, strokeWidth: 2 }); }
  }
}
if (I.origin) {
  const oy = Y(P);
  out.push({ type: "ellipse", name: "Origin Halo", x: x0 - 12, y: oy - 12, width: 24, height: 24, fill: hex(I.inkColor, 0.07), stroke: hex(I.inkColor, 0.3), strokeWidth: 1 });
  out.push({ type: "ellipse", name: "Origin Dot", x: x0 - 5, y: oy - 5, width: 10, height: 10, fill: I.inkColor, stroke: I.haloColor, strokeWidth: 2 });
}
out.push({ type: "rectangle", name: "Stats " + up + " target / " + dn + " floor / " + open + " open of " + N + " (seed " + I.seed + ", S " + S + ")", x: 0, y: 0, width: 1, height: 1, opacity: 0 });
return out;
