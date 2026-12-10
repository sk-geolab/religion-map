/* 世界の宗教分布と歴史的伝播 — 描画とUI
 * データは data/history.js（伝播）と data/pew2020.js（現代の分布）にあります。 */
{
const H = window.RELIGION_HISTORY, PEW = window.PEW_2020, TOPO = window.WORLD_TOPO;
const RELS = H.religions;
const SECTS = window.SECTS || {}, SM = window.SECTS_MODERN || {};
for (const Rl of RELS) {
  const X = SECTS[Rl.id];
  if (!X || !X.sects) continue;
  Rl.sects = X.sects; Rl.sectById = Object.fromEntries(X.sects.map(x => [x.id, x]));
  for (const n of X.nodes || []) Rl.nodes.push({ ...n, so: 1 });
  for (const r of X.routes || []) Rl.routes.push({ ...r, so: 1 });
  Rl.sectEvents = X.events || []; Rl.sectNotes = X.notes || [];
  for (const n of Rl.nodes) {
    const sp = n.s || X.spec[n.id] || X.def;
    n.sp = sp.map(([t, v]) => ({ t, w: typeof v === "string" ? { [v]: 1 } : v }));
  }
}
const RMAP = Object.fromEntries(RELS.map(r => [r.id, r]));
const EXTRA = { una: { name: "無宗教", color: "#8b949e" }, oth: { name: "その他の宗教", color: "#a47551" } };
const CAT = ["chr", "isl", "bud", "hin", "jud", "una", "oth"];
const cName = id => (RMAP[id] || EXTRA[id]).name;
const cColor = id => (RMAP[id] || EXTRA[id]).color;
const T0 = H.timeline.start, T1 = H.timeline.end;
const YPS = 40; // 1倍速で1秒あたり何年進むか
const LAND = "#f6f3ea", SEA = "#cfe5ee", BORDER = "#a99f90", COAST = "#5f7f8c";
const S = { mode: "history", rel: "all", sect: null, T: 650, playing: false, speed: 1, sel: null, hover: null, dirty: true };
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = t => 1 - (1 - t) * (1 - t);
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- 年代の表示 ---------- */
function eraLabel(y) {
  if (y >= 1945) return "現代";
  if (y < 0) return `紀元前${Math.ceil(-y / 100)}世紀頃`;
  const c = Math.floor(y / 100) + 1;
  return c === 1 ? "紀元1世紀頃" : `${c}世紀頃`;
}
function yearText(y) {
  const r = Math.round(y / 10) * 10;
  if (y >= 2000) return `${Math.round(y)}年`;
  return r < 0 ? `前${-r}年` : r === 0 ? "紀元前後" : `${r}年`;
}

/* ---------- 地図データ ---------- */
const land = topojson.feature(TOPO, TOPO.objects.land);
const countries = topojson.feature(TOPO, TOPO.objects.countries).features.filter(f => f.properties.name !== "Antarctica");
const borders = topojson.mesh(TOPO, TOPO.objects.countries, (a, b) => a !== b);
const outline = d3.geoGraticule().extentMajor([[-180, -57], [180, 80]]).outline();
const grat = d3.geoGraticule().step([30, 30])();
for (const f of countries) { f.b = d3.geoBounds(f); f.d = PEW.countries[f.properties.name] || null; }

const wrap = $("#mapwrap"), cv = $("#map"), ctx = cv.getContext("2d");
let W = 0, Hh = 0, DPR = 1, k = 1, proj, proj0, path, base, mask, layer, lctx;
const V = { k: 1, x: 0, y: 0 };       // 拡大率と平行移動（全体表示が k=1）
const ZMAX = 12;
let snap = null, snapV = null, gesture = false, idleTimer = 0;
let modernCache = {};

function rng(str) {
  let h = 2166136261;
  for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function mkCanvas() { const c = document.createElement("canvas"); c.width = Math.round(W * DPR); c.height = Math.round(Hh * DPR); const x = c.getContext("2d"); x.setTransform(DPR, 0, 0, DPR, 0, 0); return [c, x]; }

/* ---------- 色のにじみ用スプライト ---------- */
const sprites = {};
function sprite(color) {
  if (sprites[color]) return sprites[color];
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d"); const rgb = d3.rgb(color);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},0.95)`);
  g.addColorStop(0.45, `rgba(${rgb.r},${rgb.g},${rgb.b},0.6)`);
  g.addColorStop(0.8, `rgba(${rgb.r},${rgb.g},${rgb.b},0.18)`);
  g.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return (sprites[color] = c);
}
function stripe(color, bg) {
  const c = document.createElement("canvas"); c.width = c.height = 12;
  const x = c.getContext("2d");
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, 12, 12); }
  x.strokeStyle = color; x.lineWidth = 3.2; x.beginPath();
  for (const o of [-12, 0, 12]) { x.moveTo(o, 12); x.lineTo(o + 12, 0); }
  x.stroke();
  return ctx.createPattern(c, "repeat");
}

/* ---------- レイアウト（サイズ変更時に再計算） ---------- */
function layout() {
  const r = wrap.getBoundingClientRect();
  W = Math.max(300, r.width); Hh = Math.max(240, r.height);
  DPR = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * DPR); cv.height = Math.round(Hh * DPR);
  k = clamp(Math.sqrt(W * Hh) / 900, 0.7, 1.7);
  proj0 = d3.geoNaturalEarth1().fitExtent([[6, 6], [W - 6, Hh - 6]], outline);
  [layer, lctx] = mkCanvas();
  clampView();
  rebuild();
}
/* 現在の拡大率で地図とデータの座標を作り直す */
function rebuild() {
  const t0 = proj0.translate();
  proj = d3.geoNaturalEarth1().scale(proj0.scale() * V.k).translate([t0[0] * V.k + V.x, t0[1] * V.k + V.y]);
  let bx; [base, bx] = mkCanvas();
  path = d3.geoPath(proj, bx);
  bx.fillStyle = "#e4eff3"; bx.fillRect(0, 0, W, Hh);
  bx.fillStyle = SEA; bx.beginPath(); path({ type: "Sphere" }); bx.fill();
  bx.strokeStyle = "rgba(255,255,255,.55)"; bx.lineWidth = 0.7; bx.beginPath(); path(grat); bx.stroke();
  bx.fillStyle = LAND; bx.beginPath(); path(land); bx.fill();
  bx.strokeStyle = BORDER; bx.lineWidth = 0.6; bx.beginPath(); path(borders); bx.stroke();
  bx.strokeStyle = COAST; bx.lineWidth = 0.9; bx.beginPath(); path(land); bx.stroke();
  let mx; [mask, mx] = mkCanvas();
  const mp = d3.geoPath(proj, mx);
  mx.fillStyle = "#000"; mx.strokeStyle = "#000"; mx.lineWidth = 2.5; mx.beginPath(); mp(land); mx.fill(); mx.stroke();
  modernCache = {};
  prepHistory();
  snap = null;
  S.dirty = true;
}

/* ---------- 伝播データの前処理 ---------- */
function prepHistory() {
  for (const R of RELS) {
    R.byId = {};
    R.first = Infinity;
    for (const n of R.nodes) {
      R.byId[n.id] = n;
      R.first = Math.min(R.first, n.t);
      const p = proj([n.lon, n.lat]), q = proj([n.lon, n.lat + 1]);
      n.x = p[0]; n.y = p[1];
      n.R = Math.max(6 * k, n.r / 111 * Math.hypot(q[0] - p[0], q[1] - p[1]) * 1.7); // 世界地図上で見やすいよう模式的に拡大
      n.tcE = n.tc != null ? n.tc : (n.m ? Infinity : n.t + 60);
      if (!n.blobs) {
        const r = rng(R.id + ":" + n.id);
        n.blobs = Array.from({ length: 12 }, () => ({ a: r() * 6.283, d: Math.pow(r(), 0.75), s: 0.35 + r() * 0.35, del: r() * 0.6, c: r() - 0.5, u: r() }));
        n.dots = Array.from({ length: Math.round(20 + n.r / 6) }, () => ({ a: r() * 6.283, d: Math.pow(r(), 0.6), z: 0.6 + r() * 0.8, del: r() * 0.85, u: r() }));
      }
    }
    for (const rt of R.routes) {
      const a = R.byId[rt.f], b = R.byId[rt.to];
      if (!a || !b) { console.warn("経路の拠点IDが見つかりません", R.id, rt); rt.bad = 1; continue; }
      rt.A = a; rt.B = b; rt.t1 = rt.at ?? b.t; rt.t0 = rt.from ?? Math.max(a.t, rt.t1 - (rt.d ?? 60));
      if (R.sects) rt.rs = rt.s || domSect(sectW(b, rt.t1));
      if (rt.t0 >= rt.t1) rt.t0 = rt.t1 - 1;
      buildRoute(rt, R.id);
    }
  }
}
function buildRoute(rt, rid) {
  const co = [[rt.A.lon, rt.A.lat], ...(rt.via || []), [rt.B.lon, rt.B.lat]];
  const raw = [];
  for (let i = 0; i < co.length - 1; i++) {
    const ip = d3.geoInterpolate(co[i], co[i + 1]);
    const n = Math.max(2, Math.ceil(d3.geoDistance(co[i], co[i + 1]) * 180 / Math.PI / 1.2));
    for (let j = i ? 1 : 0; j <= n; j++) raw.push(proj(ip(j / n)));
  }
  const P = []; let s = 0;
  raw.forEach(([x, y], i) => {
    let brk = false;
    if (i) { const dx = x - raw[i - 1][0]; if (Math.abs(dx) > W * V.k * 0.4) brk = true; else s += Math.hypot(dx, y - raw[i - 1][1]); }
    P.push({ x, y, s, brk });
  });
  for (let i = 0; i < P.length; i++) {
    const a = (i > 0 && !P[i].brk) ? P[i - 1] : P[i];
    const b = (i < P.length - 1 && !P[i + 1].brk) ? P[i + 1] : P[i];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    P[i].nx = -dy / l; P[i].ny = dx / l; P[i].tx = dx / l; P[i].ty = dy / l;
  }
  rt.P = P; rt.L = s;
  const r = rng(rid + rt.f + rt.to);
  rt.ph = [r() * 6, r() * 6, r() * 6, r() * 6];
  rt.br = [];
  if (rt.m !== "s") {
    const cnt = Math.floor(s / (34 * k));
    for (let i = 1; i < cnt; i++) rt.br.push({ s: i * 34 * k + (r() - 0.5) * 14 * k, side: r() < 0.5 ? -1 : 1, len: (8 + r() * 20) * k, ang: 0.6 + r() * 0.7, cv: (r() - 0.5) * 0.8 });
  }
}
function pointAt(P, L) {
  for (let i = 1; i < P.length; i++) {
    if (P[i].s >= L && !P[i].brk) {
      const a = P[i - 1], b = P[i], t = (L - a.s) / ((b.s - a.s) || 1);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx: b.nx, ny: b.ny, tx: b.tx, ty: b.ty };
    }
  }
  return P[P.length - 1];
}
function strokePartial(c, P, L, off) {
  c.beginPath(); let st = false;
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    if (p.s > L) {
      if (i > 0 && !p.brk) { const q = P[i - 1], t = (L - q.s) / ((p.s - q.s) || 1), o = off(L); c.lineTo(q.x + (p.x - q.x) * t + p.nx * o, q.y + (p.y - q.y) * t + p.ny * o); }
      break;
    }
    const o = off(p.s), x = p.x + p.nx * o, y = p.y + p.ny * o;
    if (!st || p.brk) { c.moveTo(x, y); st = true; } else c.lineTo(x, y);
  }
  c.stroke();
}

/* ---------- 拠点の状態 ---------- */
function fadeOf(n, T) {
  if (n.te == null || T < n.te) return 1;
  return 1 - (1 - (n.res ?? 0.1)) * clamp((T - n.te) / 150);
}
function growOf(n, T) {
  const dur = n.form ? Math.max(200, (n.form[1] - n.form[0]) * 0.6) : 120;
  return ease(clamp((T - n.t) / dur));
}

/* ---------- 宗派 ---------- */
function sectW(n, T) {
  const P = n.sp; if (!P) return null;
  let i = P.length - 1; while (i > 0 && P[i].t > T) i--;
  const cur = P[i].w;
  if (i === 0 || T - P[i].t >= 80) return cur;
  const a = (T - P[i].t) / 80, prev = P[i - 1].w, o = {};
  for (const k in prev) o[k] = (o[k] || 0) + prev[k] * (1 - a);
  for (const k in cur) o[k] = (o[k] || 0) + cur[k] * a;
  return o;
}
function domSect(w) { let b = null, m = -1; for (const k in w) if (w[k] > m) { m = w[k]; b = k; } return b; }
function pickSect(w, u) { let acc = 0, last = null; for (const k in w) { acc += w[k]; last = k; if (u <= acc) return k; } return last; }
function sectMode(R) { return S.sect != null && !!R.sects; }
function sectList(R, mode) { return (R.sects || []).filter(x => mode === "history" ? !x.now : !x.hist).map(x => mode === "modern" ? { ...x, name: x.nowName || x.name, desc: x.nowDesc || x.desc } : x); }
function sName(R, id) { const x = R.sectById[id]; return S.mode === "modern" && x.nowName ? x.nowName : x.name; }

/* ---------- 歴史モード：1宗教分のレイヤーを描く ---------- */
function drawReligion(R, T) {
  const c = lctx, spr0 = sprite(R.color);
  const sm = sectMode(R), only = sm && S.sect !== "all" ? S.sect : null;
  const sc = k => R.sectById[k].color;
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = "source-over"; c.globalAlpha = 1;
  c.clearRect(0, 0, layer.width, layer.height);
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  let any = false;
  for (const n of R.nodes) {
    if (T < n.t || (n.so && !sm)) continue;
    const f = fadeOf(n, T); if (f < 0.02) continue;
    const w = sm ? sectW(n, T) : null;
    if (only && !(w[only] > 0.01)) continue;
    const ds = sm ? domSect(w) : null;
    const spr = sm ? sprite(sc(only || ds)) : spr0;
    const bcol = b => sm ? pickSect(w, b.u) : null;
    any = true;
    const g = growOf(n, T);
    const core = n.tcE === Infinity ? 0 : clamp((T - n.tcE) / 130);
    const R0 = n.R * (0.25 + 0.75 * g);
    const forming = n.form && T < n.form[1];
    // 菌糸のような細い筋（拠点から周囲へ）
    c.strokeStyle = sm ? sc(only || ds) : R.color; c.lineWidth = 0.9 * k;
    for (const b of n.blobs) {
      const gi = clamp((g - b.del * 0.7) / (1 - b.del * 0.7));
      if (gi <= 0) continue;
      if (only && bcol(b) !== only) continue;
      const ex = n.x + Math.cos(b.a) * R0 * b.d * gi, ey = n.y + Math.sin(b.a) * R0 * b.d * gi;
      const mx = (n.x + ex) / 2 - Math.sin(b.a) * b.c * R0 * 0.5, my = (n.y + ey) / 2 + Math.cos(b.a) * b.c * R0 * 0.5;
      c.globalAlpha = 0.4 * f * (1 - core * 0.6) * (forming ? 0.6 : 1);
      c.beginPath(); c.moveTo(n.x, n.y); c.quadraticCurveTo(mx, my, ex, ey); c.stroke();
    }
    // 水彩のにじみ（地域に定着した段階）
    if (core > 0) {
      for (const b of n.blobs) {
        const gi = clamp((core - b.del) / (1 - b.del));
        if (gi <= 0) continue;
        const bs = bcol(b); if (only && bs !== only) continue;
        const x = n.x + Math.cos(b.a) * R0 * b.d * 0.85, y = n.y + Math.sin(b.a) * R0 * b.d * 0.85;
        const sz = R0 * b.s * (0.45 + 0.55 * gi);
        c.globalAlpha = 0.55 * gi * f;
        c.drawImage(sm ? sprite(sc(bs)) : spr, x - sz, y - sz, sz * 2, sz * 2);
      }
    }
    // 点描（伝来初期・少数派の共同体・形成期）
    const amt = 1 - core * 0.75;
    if (amt > 0.05) {
      c.globalAlpha = 0.13 * f * g * amt; c.drawImage(spr, n.x - R0, n.y - R0, R0 * 2, R0 * 2);
      c.fillStyle = sm ? sc(only || ds) : R.color;
      for (const d of n.dots) {
        const di = clamp((g - d.del) / (1 - d.del) * 1.5);
        if (di <= 0) continue;
        if (sm) { const ds2 = bcol(d); if (only && ds2 !== only) continue; c.fillStyle = sc(ds2); }
        const x = n.x + Math.cos(d.a) * R0 * d.d, y = n.y + Math.sin(d.a) * R0 * d.d;
        c.globalAlpha = 0.75 * f * amt * di * (forming ? 0.65 : 1);
        c.beginPath(); c.arc(x, y, 1.5 * k * d.z * (n.m ? 1.15 : 1) * Math.min(1.8, Math.sqrt(V.k)), 0, 6.283); c.fill();
      }
    }
    if (forming) {
      c.globalAlpha = 0.75; c.setLineDash([4 * k, 4 * k]); c.lineWidth = 1.4 * k;
      c.beginPath(); c.arc(n.x, n.y, R0, 0, 6.283); c.stroke(); c.setLineDash([]);
    }
  }
  if (!any) return false;
  // 陸地でクリップ（海上にはにじませない）
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "destination-in";
  c.drawImage(mask, 0, 0);
  c.globalCompositeOperation = "source-over"; c.setTransform(DPR, 0, 0, DPR, 0, 0);
  // 伝播経路（陸路は菌糸状、海路は破線）
  for (const rt of R.routes) drawRoute(c, R, rt, T);
  // 拠点の中心点
  c.fillStyle = R.color;
  for (const n of R.nodes) {
    if (T < n.t || (n.so && !sm)) continue;
    const f = fadeOf(n, T); if (f < 0.05) continue;
    if (sm) { const w = sectW(n, T); if (only && !(w[only] > 0.01)) continue; c.fillStyle = sc(only || domSect(w)); }
    c.globalAlpha = 0.9 * f; c.beginPath(); c.arc(n.x, n.y, 2.4 * k, 0, 6.283); c.fill();
  }
  c.globalAlpha = 1;
  return true;
}
function drawRoute(c, R, rt, T) {
  if (rt.bad || T < rt.t0) return;
  const sm = sectMode(R);
  if (rt.so && !sm) return;
  if (sm && S.sect !== "all" && rt.rs !== S.sect) return;
  const col = sm ? R.sectById[rt.rs].color : R.color;
  const p = clamp((T - rt.t0) / (rt.t1 - rt.t0));
  const L = rt.L * p;
  const f = Math.min(fadeOf(rt.A, T), fadeOf(rt.B, T));
  const settled = p >= 1 ? Math.max(0.3, 1 - (T - rt.t1) / 250) : 1;
  const a = f * settled; if (a < 0.03 || L <= 0) return;
  const thin = rt.B.m && rt.B.tc == null ? 0.7 : 1;
  const ph = rt.ph;
  c.strokeStyle = col; c.lineCap = "round"; c.lineJoin = "round";
  if (rt.m === "s") {
    c.setLineDash([3 * k, 6 * k]); c.lineWidth = 1.9 * k * thin; c.globalAlpha = 0.85 * a;
    strokePartial(c, rt.P, L, s => Math.sin(s * 0.02 + ph[0]) * 1.2 * k);
    c.setLineDash([]);
  } else {
    c.globalAlpha = 0.13 * a; c.lineWidth = 8 * k * thin;
    strokePartial(c, rt.P, L, () => 0);
    c.globalAlpha = 0.85 * a; c.lineWidth = 2.3 * k * thin;
    strokePartial(c, rt.P, L, s => k * (1.3 * Math.sin(s * 0.045 + ph[0]) + 0.8 * Math.sin(s * 0.11 + ph[1])));
    c.globalAlpha = 0.45 * a; c.lineWidth = 1 * k;
    strokePartial(c, rt.P, L, s => k * (3.2 + 2.2 * Math.sin(s * 0.03 + ph[2])));
    strokePartial(c, rt.P, L, s => -k * (3 + 2.4 * Math.sin(s * 0.037 + ph[3])));
    // 枝分かれ
    c.lineWidth = 1 * k;
    for (const b of rt.br) {
      if (b.s > L) break;
      const gb = clamp((L - b.s) / (b.len * 3));
      const q = pointAt(rt.P, b.s);
      const ca = Math.cos(b.ang), sa = Math.sin(b.ang) * b.side;
      const dx = q.tx * ca - q.ty * sa, dy = q.ty * ca + q.tx * sa;
      const ex = q.x + dx * b.len * gb, ey = q.y + dy * b.len * gb;
      const mx = (q.x + ex) / 2 + q.nx * b.cv * b.len * gb, my = (q.y + ey) / 2 + q.ny * b.cv * b.len * gb;
      c.globalAlpha = 0.5 * a;
      c.beginPath(); c.moveTo(q.x, q.y); c.quadraticCurveTo(mx, my, ex, ey); c.stroke();
      c.globalAlpha = 0.6 * a; c.fillStyle = col;
      c.beginPath(); c.arc(ex, ey, 1.1 * k, 0, 6.283); c.fill();
    }
  }
  if (p < 1) {
    const h = pointAt(rt.P, L);
    const pulse = S.playing && !reduce ? 0.75 + 0.25 * Math.sin(performance.now() / 160) : 1;
    c.globalAlpha = 0.25; c.fillStyle = col;
    c.beginPath(); c.arc(h.x, h.y, 7 * k * pulse, 0, 6.283); c.fill();
    c.globalAlpha = 0.95; c.beginPath(); c.arc(h.x, h.y, 3 * k, 0, 6.283); c.fill();
  }
  c.globalAlpha = 1;
}

/* ---------- 地図上の注記 ---------- */
function drawLabels(T, rels) {
  const items = [];
  for (const R of rels) {
    const sm = sectMode(R);
    const sev = sm ? R.sectEvents.filter(e => S.sect === "all" || e.s === S.sect) : [];
    const evs = sm ? [...R.events.filter(e => !R.sectEvents.some(x => x.t === e.t)), ...sev] : R.events;
    for (const e of evs) {
      const d = e.d || (e.t > 1700 ? 90 : 200);
      if (T < e.t || T > e.t + d) continue;
      const n = typeof e.at === "string" ? R.byId[e.at] : null;
      const p = n ? [n.x, n.y] : proj(e.at);
      const al = Math.min(clamp((T - e.t) / 15), clamp((e.t + d - T) / 40));
      items.push({ x: p[0], y: p[1], text: e.text, color: e.s ? R.sectById[e.s].color : R.color, al, big: true, t: e.t + (e.s ? 0.5 : 0) });
    }
    if (rels.length === 1) {
      for (const n of R.nodes) {
        if (T < n.t || T > n.t + 110 || (n.so && !sm)) continue;
        items.push({ x: n.x, y: n.y, text: n.name, color: sm ? R.sectById[domSect(sectW(n, n.t + 1))].color : R.color, al: Math.min(clamp((T - n.t) / 10), clamp((n.t + 110 - T) / 30)), big: false, t: n.t });
      }
    }
  }
  items.sort((a, b) => (b.big - a.big) || (b.t - a.t));
  const wr = wrap.getBoundingClientRect();
  const placed = ["#era", ".zoom", "#legend", "#mapnote"].map(q => document.querySelector(q)).filter(el => el && !el.hidden && el.offsetParent).map(el => { const r = el.getBoundingClientRect(); return { x: r.left - wr.left - 4, y: r.top - wr.top - 4, w: r.width + 8, h: r.height + 8 }; });
  const fsB = Math.round(clamp(15 * k, 13, 21)), fsS = Math.round(clamp(13 * k, 12, 18));
  ctx.textBaseline = "middle";
  for (const it of items) {
    if (it.x < 0 || it.x > W || it.y < 0 || it.y > Hh) continue;
    const fs = it.big ? fsB : fsS;
    ctx.font = `${it.big ? 700 : 400} ${fs}px "BIZ UDPGothic","Hiragino Kaku Gothic ProN","Meiryo",sans-serif`;
    const tw = ctx.measureText(it.text).width, pad = it.big ? 8 : 4, h = fs + pad * 1.2;
    let best = null;
    for (const [ox, oy] of [[12, -h - 6], [12, 6], [-tw - 2 * pad - 12, -h - 6], [-tw - 2 * pad - 12, 6], [-tw / 2 - pad, -h - 16]]) {
      let x = it.x + ox * (it.big ? 1 : 0.6), y = it.y + oy * (it.big ? 1 : 0.6);
      const w = tw + 2 * pad + (it.big ? 14 : 0);
      x = clamp(x, 4, W - w - 4); y = clamp(y, 70, Hh - h - 4);
      const r = { x, y, w, h };
      if (!placed.some(q => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y)) { best = r; break; }
    }
    if (!best) continue;
    placed.push(best);
    ctx.globalAlpha = it.al;
    if (it.big) {
      ctx.strokeStyle = it.color; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(it.x, it.y); ctx.lineTo(best.x + (best.x > it.x ? 0 : best.w), best.y + best.h / 2); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,.95)"; ctx.beginPath(); ctx.roundRect(best.x, best.y, best.w, best.h, 7); ctx.fill();
      ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(best.x + pad + 4, best.y + h / 2, 5, 0, 6.283); ctx.fill();
      ctx.fillStyle = "#13242e"; ctx.fillText(it.text, best.x + pad + 14, best.y + h / 2 + 1);
    } else {
      ctx.lineWidth = 3.5; ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.strokeText(it.text, best.x + pad, best.y + h / 2);
      ctx.fillStyle = "#13242e"; ctx.fillText(it.text, best.x + pad, best.y + h / 2);
    }
  }
  ctx.globalAlpha = 1;
}

/* ---------- 歴史モードの描画 ---------- */
function activeRels() { return S.rel === "all" ? RELS : [RMAP[S.rel]]; }
function renderHistory() {
  const T = S.T;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
  ctx.drawImage(base, 0, 0);
  const rels = activeRels();
  for (const R of rels) {
    if (!drawReligion(R, T)) continue;
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(layer, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawLabels(T, rels);
}

/* ---------- 現代モードの描画 ---------- */
function ranked(d) { return CAT.map(id => [id, d[id]]).sort((a, b) => b[1] - a[1]); }
const RAMP = [0, 0.16, 0.32, 0.52, 0.76, 1], BREAKS = [1, 5, 20, 50, 80];
function shareClass(v) { let i = 0; while (i < BREAKS.length && v >= BREAKS[i]) i++; return i; }
/* 宗派別（現代） */
function shiaMid(name) { const x = SM.isl[name]; return x ? (x.lo + x.hi) / 2 : 0; }
// 国ごとに、各宗派の「総人口に占める割合（%）」の目安を返す（仏教は系統の分類のみ）
function sectShares(f, rid) {
  const name = f.properties.name, d = f.d;
  if (rid === "chr") return SM.chr[name] || null;
  if (rid === "isl") { if (!d) return null; const m = d.isl, sh = shiaMid(name) / 100; return { sun: m * (1 - sh), shi: m * sh }; }
  if (rid === "bud") { const tr = SM.bud[name]; if (!tr || !d) return null; const o = {}; tr.forEach((t, i) => o[t] = i === 0 ? d.bud : d.bud * 0.3); return o; }
  return null;
}
function relTotal(f, rid) {
  if (rid === "chr") { const c = SM.chr[f.properties.name]; return c ? c.cat + c.pro + c.orth + c.oth : 0; }
  return f.d ? f.d[rid] : 0;
}
function sectFill(f) {
  const R = RMAP[S.rel], sh = sectShares(f, S.rel);
  if (!sh) return { fill: LAND };
  if (S.sect === "all") {
    const tot = relTotal(f, S.rel);
    if (tot < 1) return { fill: LAND };
    const r = Object.entries(sh).sort((a, b) => b[1] - a[1]);
    const lv = S.rel === "bud" ? (tot >= 50 ? 1 : tot >= 20 ? 0.8 : tot >= 5 ? 0.6 : 0.42) : tot >= 80 ? 1 : tot >= 50 ? 0.75 : tot >= 20 ? 0.52 : tot >= 5 ? 0.34 : 0.2;
    const sec = r[1] && (S.rel === "bud" ? r[1][1] > 0 : r[1][1] >= 15) ? R.sectById[r[1][0]].color : null;
    return { fill: d3.interpolateRgb(LAND, R.sectById[r[0][0]].color)(lv), stripe: sec };
  }
  const col = R.sectById[S.sect].color;
  if (S.rel === "bud") { const v = sh[S.sect] != null ? f.d.bud : 0; return { fill: d3.interpolateRgb(LAND, col)(RAMP[shareClass(v)]) }; }
  return { fill: d3.interpolateRgb(LAND, col)(RAMP[shareClass(sh[S.sect] || 0)]) };
}
function sectDetail(f) {
  const R = RMAP[S.rel], name = f.properties.name;
  if (S.rel === "chr") {
    const c = SM.chr[name]; if (!c) return `<div class="empty">教派別の統計なし</div>`;
    return `<div class="sub">教派別（総人口比・2010年）</div>` + ["cat", "pro", "orth", "oth"].map(id => { const v = c[id]; return `<div class="bar"><span>${esc(sName(R, id))}</span><span class="tr"><i style="width:${v}%;background:${R.sectById[id].color}"></i></span><span class="v">${v < 0.1 ? "0.1%未満" : v.toFixed(1) + "%"}</span></div>`; }).join("");
  }
  if (S.rel === "isl") {
    const x = SM.isl[name];
    return `<div class="sub">ムスリムに占めるシーア派（2009年推計）</div><div style="font-size:15px">${x ? esc(x.txt) : "ごくわずか（推計表で数%未満など）"}</div>`;
  }
  if (S.rel === "bud") {
    const tr = SM.bud[name];
    return `<div class="sub">主な仏教の系統</div><div style="font-size:15px">${tr ? tr.map(t => esc(R.sectById[t].name)).join("・") : "—"}</div>`;
  }
  return "";
}
function fillFor(d, f) {
  if (S.rel !== "all" && S.sect != null && RMAP[S.rel].sects) return sectFill(f);
  if (S.rel === "all") {
    const r = ranked(d), [top, v] = r[0];
    const lv = v >= 80 ? 1 : v >= 50 ? 0.72 : 0.45;
    const second = r.slice(1).find(([id, x]) => RMAP[id] && x >= 15);
    return { fill: d3.interpolateRgb(LAND, cColor(top))(lv), stripe: second ? cColor(second[0]) : null };
  }
  return { fill: d3.interpolateRgb(LAND, cColor(S.rel))(RAMP[shareClass(d[S.rel])]) };
}
function renderModernBase() {
  const key = S.rel + "|" + S.sect;
  if (modernCache[key]) return modernCache[key];
  const [c, x] = mkCanvas();
  const p = d3.geoPath(proj, x);
  x.fillStyle = "#e4eff3"; x.fillRect(0, 0, W, Hh);
  x.fillStyle = SEA; x.beginPath(); p({ type: "Sphere" }); x.fill();
  x.strokeStyle = "rgba(255,255,255,.55)"; x.lineWidth = 0.7; x.beginPath(); p(grat); x.stroke();
  const nodata = stripe("#c9c4bb", "#ece8e0");
  const pats = {};
  for (const f of countries) {
    x.beginPath(); p(f);
    if (!f.d) { x.fillStyle = nodata; x.fill(); continue; }
    const s = fillFor(f.d, f);
    x.fillStyle = s.fill; x.fill();
    if (s.stripe) { x.fillStyle = pats[s.stripe] || (pats[s.stripe] = stripe(s.stripe)); x.globalAlpha = 0.85; x.fill(); x.globalAlpha = 1; }
  }
  x.strokeStyle = "#7d7466"; x.lineWidth = 0.6; x.beginPath(); p(borders); x.stroke();
  x.strokeStyle = COAST; x.lineWidth = 0.9; x.beginPath(); p(land); x.stroke();
  return (modernCache[key] = c);
}
function renderModern() {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
  ctx.drawImage(renderModernBase(), 0, 0);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const p = d3.geoPath(proj, ctx);
  for (const [f, col, w] of [[S.sel, "#e11d48", 3], [S.hover, "#13242e", 2]]) {
    if (!f) continue;
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); p(f); ctx.stroke();
  }
}
function featureAt(mx, my) {
  const ll = proj.invert([mx, my]);
  if (!ll || !isFinite(ll[0])) return null;
  const [lon, lat] = ll;
  for (const f of countries) {
    const [[x0, y0], [x1, y1]] = f.b;
    if (lat < y0 || lat > y1) continue;
    if (x0 <= x1 ? (lon < x0 || lon > x1) : (lon < x0 && lon > x1)) continue;
    if (d3.geoContains(f, ll)) return f;
  }
  return null;
}

/* ---------- パネル・凡例 ---------- */
function bars(d) {
  return ranked(d).map(([id, v]) => `<div class="bar"><span>${esc(cName(id))}</span><span class="tr"><i style="width:${v}%;background:${cColor(id)}"></i></span><span class="v">${v < 0.1 ? "0.1%未満" : v.toFixed(1) + "%"}</span></div>`).join("");
}
const CLS_NOTE = `<div class="cls">世界宗教（キリスト教・イスラーム・仏教）と民族宗教（ヒンドゥー教・ユダヤ教）の区分は、高校地理における<b>学習上の分類</b>です。</div>`;
let lastPanelKey = "";
function panelHistory() {
  const T = S.T, rels = activeRels();
  const notes = H.notes.filter(n => T >= n.t0 && T <= n.t1 && (n.r === "all" || S.rel === "all" || n.r === S.rel));
  const statuses = RELS.map(R => {
    let st;
    const form = R.nodes.find(n => n.form && T >= n.t && T < n.form[1]);
    if (T < R.first) st = "成立前";
    else if (form) st = "形成期";
    else st = "伝播・定着";
    return [R, st];
  });
  const SR = S.rel !== "all" ? RMAP[S.rel] : null, sm = SR && sectMode(SR);
  const snotes = sm ? SR.sectNotes.filter(n => T >= n.t0 && T <= n.t1 && (S.sect === "all" || n.s === S.sect)) : [];
  const key = S.rel + "|" + S.sect + "|" + snotes.map(n => n.t0 + n.title).join() + notes.map(n => n.t0 + n.title).join() + "|" + statuses.map(s => s[1]).join();
  if (key === lastPanelKey) return;
  lastPanelKey = key;
  const cards = notes.sort((a, b) => b.t0 - a.t0).slice(0, 4).map(n => {
    const R = RMAP[n.r];
    const col = R ? R.color : "#13242e";
    return `<article class="card" style="--c:${col}"><div class="rtag"><i style="background:${col}"></i>${esc(R ? R.name : "全体")}</div><h4>${esc(n.title)}</h4><p>${esc(n.body)}</p>${n.k.map(t => `<span class="tag">${esc(t)}</span>`).join("")}</article>`;
  }).join("");
  const scards = snotes.sort((a, b) => b.t0 - a.t0).map(n => { const x = SR.sectById[n.s]; return `<article class="card" style="--c:${x.color}"><div class="rtag"><i style="background:${x.color}"></i>${esc(SR.name)}・${esc(x.name)}</div><h4>${esc(n.title)}</h4><p>${esc(n.body)}</p></article>`; }).join("");
  const sectInfo = sm ? `<h3>${esc(SR.name)}の宗派</h3>${sectList(SR, "history").map(x => `<p style="font-size:15px;margin:0 0 8px"><b style="color:${x.color}">■ ${esc(x.name)}</b>：${esc(x.desc)}</p>`).join("")}` : "";
  $("#panel").innerHTML = `
    <h2>この時代の動き</h2>
    ${scards}
    ${(cards || scards) ? "" : `<p class="empty">この時代の解説はありません。タイムラインを動かすか、「主要な時代へ」から選んでください。</p>`}
    ${cards}
    ${sectInfo}
    <h3>この時代の各宗教</h3>
    <div class="status">${statuses.map(([R, st]) => `<div><i style="background:${R.color}"></i><b>${esc(R.name)}</b><span>${st}${st === "成立前" ? "" : ""}</span></div>`).join("")}</div>
    <h3>成立について</h3>
    ${rels.map(R => `<p style="font-size:15px;margin:0 0 8px"><b style="color:${R.color}">${esc(R.name)}</b>（${esc(R.cls)}）：${esc(R.origin)}</p>`).join("")}
    ${CLS_NOTE}`;
}
function panelModern() {
  const key = "m|" + S.rel + "|" + S.sect + "|" + (S.sel ? S.sel.properties.name : "");
  if (key === lastPanelKey) return;
  lastPanelKey = key;
  const w = PEW.world;
  const data = countries.filter(f => f.d && !["Somaliland", "Guernsey", "Jersey"].includes(f.properties.name));
  let body = "";
  if (S.rel === "all") {
    const counts = RELS.map(R => [R, data.filter(f => f.d[R.id] > 50).length]);
    body = `<h3>多数派（50%超）となっている国・地域の数</h3>
      ${counts.map(([R, c]) => `<div class="bar"><span>${esc(R.name)}</span><span class="tr"><i style="width:${c / 1.4}%;background:${R.color}"></i></span><span class="v">${c}</span></div>`).join("")}
      <p style="font-size:13px;color:#4a5a63;margin:4px 0 0">地図に表示している${data.length}の国・地域で集計</p>`;
  } else if (S.sect != null && RMAP[S.rel].sects) {
    const R = RMAP[S.rel], list = sectList(R, "modern").filter(x => x.id !== "mix");
    const src = { chr: "教派別の値：Pew Research Center (2011) Global Christianity（2010年推計、総人口に占める割合）。正教会には東方諸教会を含む。", isl: "シーア派の割合：Pew Research Center (2009) Mapping the Global Muslim Population の推計幅の中央値を、2020年のムスリム人口割合にかけた目安。", bud: "仏教の系統は統計ではなく、概説書による国ごとの主な系統の分類。色の濃さは2020年の仏教徒の人口割合。" }[S.rel];
    let topHtml = "";
    if (S.sect !== "all") {
      const x = { ...R.sectById[S.sect], name: sName(R, S.sect) };
      const val = f => S.rel === "bud" ? ((SM.bud[f.properties.name] || []).includes(S.sect) ? f.d.bud : 0) : ((sectShares(f, S.rel) || {})[S.sect] || 0);
      const top = data.filter(f => val(f) > 0).sort((a, b) => val(b) - val(a)).slice(0, 10);
      topHtml = `<h3>${esc(x.name)}${S.rel === "bud" ? "が主な系統の国（仏教徒の割合順）" : "の割合が高い国・地域"}</h3>
        <ol class="top10">${top.map((f, i) => `<li><span>${i + 1}</span><span>${esc(f.d.ja)}</span><b>${val(f).toFixed(1)}%</b></li>`).join("")}</ol>`;
    }
    body = `<h3>${esc(R.name)}の宗派</h3>${list.map(x => `<p style="font-size:15px;margin:0 0 8px"><b style="color:${x.color}">■ ${esc(x.name)}</b>：${esc(x.desc)}</p>`).join("")}${topHtml}
      <p style="font-size:13px;color:#4a5a63;margin:8px 0 0">${esc(src)}</p>`;
  } else {
    const R = RMAP[S.rel];
    const top = data.slice().sort((a, b) => b.d[S.rel] - a.d[S.rel]).slice(0, 10);
    body = `<h3>${esc(R.name)}の割合が高い国・地域</h3>
      <ol class="top10">${top.map((f, i) => `<li><span>${i + 1}</span><span>${esc(f.d.ja)}</span><b>${f.d[S.rel].toFixed(1)}%</b></li>`).join("")}</ol>
      <p style="font-size:15px;margin:10px 0 0">世界人口に占める割合：<b style="color:${R.color}">${w[S.rel].toFixed(1)}%</b></p>`;
  }
  const smode = S.rel !== "all" && S.sect != null && RMAP[S.rel].sects;
  const sel = S.sel && S.sel.d ? `<h3>選択した国・地域</h3><article class="card" style="--c:#e11d48"><h4>${esc(S.sel.d.ja)}</h4>${smode ? sectDetail(S.sel) + `<div class="sub">宗教別（2020年）</div>` : ""}${bars(S.sel.d)}</article>` : `<p class="empty" style="margin-top:14px">地図上の国をクリックすると、宗教別の割合が表示されます。</p>`;
  $("#panel").innerHTML = `
    <h2>現代の宗教分布（2020年）</h2>
    <h3>世界全体の構成</h3>
    <div class="stack">${ranked(w).map(([id, v]) => `<span style="width:${v}%;background:${cColor(id)}" title="${esc(cName(id))} ${v}%"></span>`).join("")}</div>
    ${bars(w)}
    ${sel}
    ${body}
    <p style="font-size:13px;color:#4a5a63;margin-top:12px">出典：Pew Research Center（2025, 2026）。2020年の推計値。</p>
    ${CLS_NOTE}`;
}
function renderLegend() {
  const L = $("#legend"), N = $("#mapnote");
  const SR = S.rel !== "all" ? RMAP[S.rel] : null, sm = SR && sectMode(SR);
  if (S.mode === "history") {
    const rels = activeRels();
    const head = sm ? sectList(SR, "history").filter(x => S.sect === "all" || x.id === S.sect).map(x => `<div class="row"><span class="sw" style="background:${x.color}"></span>${esc(SR.name)}：${esc(x.name)}</div>`).join("")
      : rels.map(R => `<div class="row"><span class="sw" style="background:${R.color}"></span>${esc(R.name)}<small style="color:#4a5a63">（${esc(R.cls)}）</small></div>`).join("");
    L.innerHTML = `<div class="t">凡例<span class="lt">（タップで開閉）</span></div>
      ${head}${sm ? `<div class="row" style="font-size:12px;color:#4a5a63">点の色の混ざり＝宗派の共存</div>` : ""}
      <div class="row"><svg width="26" height="14" aria-hidden="true"><circle cx="13" cy="7" r="7" fill="#777" opacity=".55"/></svg>にじみ＝地域に広く定着</div>
      <div class="row"><svg width="26" height="14" aria-hidden="true"><g fill="#555"><circle cx="5" cy="5" r="1.6"/><circle cx="12" cy="9" r="1.6"/><circle cx="19" cy="4" r="1.6"/><circle cx="22" cy="10" r="1.6"/><circle cx="9" cy="12" r="1.3"/></g></svg>点描＝伝来初期・少数派の共同体</div>
      <div class="row"><svg width="26" height="14" aria-hidden="true"><circle cx="13" cy="7" r="6" fill="none" stroke="#555" stroke-dasharray="2 2"/></svg>点線の輪＝形成期</div>
      <div class="row"><svg width="26" height="14" aria-hidden="true"><path d="M1 7 Q7 3 13 7 T25 7" stroke="#555" stroke-width="2" fill="none"/></svg>陸路での伝播　<svg width="26" height="14" aria-hidden="true"><path d="M1 7 H25" stroke="#555" stroke-width="2" stroke-dasharray="3 4"/></svg>海路</div>`;
    N.textContent = "色の広がりは史料に基づく模式図です。当時の人口割合や国家の支配領域を示すものではありません。薄れた色は衰退・移動を表します。";
    N.hidden = false;
  } else if (sm && S.sect === "all") {
    const list = sectList(SR, "modern");
    L.innerHTML = `<div class="t">${esc(SR.name)}：${SR.id === "bud" ? "主な系統" : "最も多い宗派"}（濃さ＝${esc(SR.name)}の人口割合）<span class="lt">（タップで開閉）</span></div>
      ${list.map(x => `<div class="row"><span class="sw" style="background:${x.color}"></span>${esc(x.name)}</div>`).join("")}
      <div class="row"><span class="sw" style="background:repeating-linear-gradient(135deg,${list[1].color} 0 3px,#f6f3ea 3px 7px)"></span>斜線＝${SR.id === "bud" ? "ほかの系統も多い" : "2番目の宗派が人口の15%以上"}</div>
      <div class="rl">${SR.id === "bud" ? "<span>淡：5%未満</span><span>20〜50%</span><span>濃：50%以上</span>" : "<span>淡：5%未満</span><span>20〜50%</span><span>濃：80%以上</span>"}</div>`;
    N.hidden = true;
  } else if (sm) {
    const x = { ...SR.sectById[S.sect], name: sName(SR, S.sect) };
    const labs = ["1%未満", "1〜5", "5〜20", "20〜50", "50〜80", "80%以上"];
    L.innerHTML = `<div class="t">${esc(x.name)}：${SR.id === "bud" ? "主な系統の国の仏教徒割合" : SR.id === "isl" ? "人口に占める割合（目安）" : "人口に占める割合（2010年）"}<span class="lt">（タップで開閉）</span></div>
      <div class="ramp">${RAMP.map(v => `<span style="background:${d3.interpolateRgb(LAND, x.color)(v)}"></span>`).join("")}</div>
      <div class="rl">${labs.map(l => `<span>${l}</span>`).join("")}</div>`;
    N.hidden = true;
  } else if (S.rel === "all") {
    L.innerHTML = `<div class="t">最も多い宗教（色の濃さ＝その割合）</div>
      ${CAT.map(id => `<div class="row"><span class="sw" style="background:${cColor(id)}"></span>${esc(cName(id))}</div>`).join("")}
      <div class="row"><span class="sw" style="background:repeating-linear-gradient(135deg,#2563d6 0 3px,#f6f3ea 3px 7px)"></span>斜線＝2番目の宗教が15%以上</div>
      <div class="rl"><span>淡：50%未満</span><span>中：50〜80%</span><span>濃：80%以上</span></div>`;
    N.hidden = true;
  } else {
    const R = RMAP[S.rel];
    const labs = ["1%未満", "1〜5", "5〜20", "20〜50", "50〜80", "80%以上"];
    L.innerHTML = `<div class="t">${esc(R.name)}の人口割合（%）</div>
      <div class="ramp">${RAMP.map(v => `<span style="background:${d3.interpolateRgb(LAND, R.color)(v)}"></span>`).join("")}</div>
      <div class="rl">${labs.map(l => `<span>${l}</span>`).join("")}</div>
      <div class="row" style="margin-top:4px"><span class="sw" style="background:repeating-linear-gradient(135deg,#c9c4bb 0 3px,#ece8e0 3px 7px)"></span>統計なし</div>`;
    N.hidden = true;
  }
}

/* ---------- 年代表示・タイムライン ---------- */
const tl = $("#tl");
function tx(t) { return (t - T0) / (T1 - T0) * 100; }
function buildTimeline() {
  let h = "";
  RELS.forEach((R, i) => {
    const top = 2 + i * 7.2;
    const form = R.nodes.find(n => n.form);
    let seg = "";
    if (form) seg += `<span class="f" style="left:${tx(form.form[0])}%;width:${tx(form.form[1]) - tx(form.form[0])}%;color:${R.color}"></span><span style="left:${tx(form.form[1])}%;right:0;background:${R.color}"></span>`;
    else seg += `<span style="left:${tx(R.first)}%;right:0;background:${R.color}"></span>`;
    h += `<div class="lane" style="top:${top}px" title="${esc(R.name)}">${seg}</div>`;
  });
  h += `<div class="axis"></div>`;
  for (let y = -1500; y <= 2000; y += 500) h += `<div class="tick" style="left:${tx(y)}%"><b>${y < 0 ? "前" + -y : y === 0 ? "紀元" : y}</b></div>`;
  h += `<div class="thumb" id="thumb"></div>`;
  tl.innerHTML = h;
  let drag = false;
  const setFromX = e => { const r = tl.getBoundingClientRect(); setT(T0 + clamp((e.clientX - r.left) / r.width) * (T1 - T0)); };
  tl.addEventListener("pointerdown", e => { drag = true; tl.setPointerCapture(e.pointerId); setFromX(e); });
  tl.addEventListener("pointermove", e => { if (drag) setFromX(e); });
  tl.addEventListener("pointerup", () => { drag = false; });
  tl.addEventListener("pointercancel", () => { drag = false; });
  tl.addEventListener("keydown", e => {
    if (e.key === "ArrowRight") { setT(S.T + 25); e.preventDefault(); }
    if (e.key === "ArrowLeft") { setT(S.T - 25); e.preventDefault(); }
  });
  const J = $("#jumps");
  J.insertAdjacentHTML("beforeend", H.jumps.map(j => `<button data-t="${j.t}">${esc(j.label)}</button>`).join(""));
  J.addEventListener("click", e => { const b = e.target.closest("button"); if (b) setT(+b.dataset.t); });
  $("#spd").innerHTML = [0.5, 1, 2, 4].map(s => `<button data-s="${s}" aria-pressed="${s === S.speed}">${s}×</button>`).join("");
  $("#spd").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    S.speed = +b.dataset.s;
    for (const x of $("#spd").children) x.setAttribute("aria-pressed", x === b);
  });
}
let lastEra = "";
function updateEra() {
  const main = S.mode === "history" ? eraLabel(S.T) : "2020年";
  const sub = S.mode === "history" ? `年代の目安：${yearText(S.T)}` : "Pew Research Center の推計";
  if (main + sub !== lastEra) { $("#eraMain").textContent = main; $("#eraSub").textContent = sub; lastEra = main + sub; }
  $("#thumb").style.left = tx(S.T) + "%";
  tl.setAttribute("aria-valuenow", Math.round(S.T));
  tl.setAttribute("aria-valuetext", eraLabel(S.T));
}
function setT(t) { S.T = clamp(t, T0, T1); S.dirty = true; }
function setPlaying(p) {
  S.playing = p;
  if (p && S.T >= T1) S.T = T0;
  $("#play").textContent = p ? "❚❚ 一時停止" : "▶ 再生";
  $("#play").setAttribute("aria-label", p ? "一時停止" : "再生");
}

/* ---------- モード・宗教の切り替え ---------- */
function buildChips() {
  const items = [{ id: "all", name: "全宗教を比較", color: null }, ...RELS];
  $("#rels").innerHTML = items.map(r => `<button class="chip" data-r="${r.id}" aria-pressed="${r.id === S.rel}">${r.color ? `<i style="background:${r.color}"></i>` : ""}${esc(r.name)}${r.cls ? `<em>${esc(r.cls)}</em>` : ""}</button>`).join("");
  $("#rels").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    S.rel = b.dataset.r; S.sect = null;
    for (const x of $("#rels").children) x.setAttribute("aria-pressed", x === b);
    refresh();
  });
}
function renderSects() {
  const box = $("#sects");
  const R = S.rel !== "all" ? RMAP[S.rel] : null;
  if (!R) { box.hidden = true; return; }
  box.hidden = false;
  if (!R.sects) { box.innerHTML = `<span class="sl">宗派：</span><span class="none">${esc(SECTS[R.id] && SECTS[R.id].none || "宗派別の表示はありません。")}</span>`; return; }
  const list = sectList(R, S.mode).filter(x => x.id !== "mix");
  if (S.sect && S.sect !== "all" && !list.some(x => x.id === S.sect)) S.sect = "all";
  const items = [{ id: "", name: "宗派を区別しない" }, { id: "all", name: "宗派で色分け" }, ...list];
  box.innerHTML = `<span class="sl">${esc(R.name)}の宗派：</span>` + items.map(x => `<button class="schip" data-s="${x.id}" aria-pressed="${(S.sect || "") === x.id}">${x.color ? `<i style="background:${x.color}"></i>` : ""}${esc(x.name)}</button>`).join("");
}
$("#sects").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  S.sect = b.dataset.s || null; S.sel = S.sel; renderSects(); refresh();
});
function setMode(m) {
  S.mode = m;
  $("#mHist").setAttribute("aria-pressed", m === "history");
  $("#mNow").setAttribute("aria-pressed", m === "modern");
  $("#ctrl").hidden = m !== "history";
  if (m !== "history") setPlaying(false);
  $("#tip").hidden = true; S.hover = null;
  requestAnimationFrame(() => { layout(); refresh(); });
}
function refresh() { lastPanelKey = ""; renderSects(); renderLegend(); S.dirty = true; }
$("#mHist").onclick = () => setMode("history");
$("#mNow").onclick = () => setMode("modern");
$("#play").onclick = () => setPlaying(!S.playing);
$("#reset").onclick = () => { setT(T0); setPlaying(false); };
$("#fsBtn").onclick = async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
  catch (e) { $("#fsBtn").textContent = "全画面は使用不可"; }
};
document.addEventListener("fullscreenchange", () => { $("#fsBtn").textContent = document.fullscreenElement ? "全画面を終了" : "全画面"; });
$("#legend").addEventListener("click", () => $("#legend").classList.toggle("open"));
$("#aboutBtn").onclick = () => { $("#about").hidden = false; $("#aboutClose").focus(); };
$("#aboutClose").onclick = () => { $("#about").hidden = true; };
$("#about").addEventListener("click", e => { if (e.target.id === "about") $("#about").hidden = true; });
$("#srcList").innerHTML = H.sources.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join("");
document.addEventListener("keydown", e => {
  if (e.key === "Escape") $("#about").hidden = true;
  if (S.mode !== "history" || !$("#about").hidden) return;
  if (e.key === " " && !e.target.closest("button,input,[role=slider]")) { setPlaying(!S.playing); e.preventDefault(); }
});

/* 現代モード：ホバーとクリック */
let hoverRaf = 0;
cv.addEventListener("pointermove", e => {
  if (S.mode !== "modern" || gesture || ptrs.size) return;
  const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  cancelAnimationFrame(hoverRaf);
  hoverRaf = requestAnimationFrame(() => {
    const f = featureAt(mx, my);
    if (f !== S.hover) { S.hover = f; S.dirty = true; }
    const tip = $("#tip");
    if (!f) { tip.hidden = true; return; }
    const smode = S.rel !== "all" && S.sect != null && RMAP[S.rel].sects;
    tip.innerHTML = f.d ? `<h4>${esc(f.d.ja)}</h4>${smode ? sectDetail(f) + `<div class="sub">宗教別（2020年）</div>` : ""}${bars(f.d)}` : `<h4>${esc(f.properties.name)}</h4><div class="empty">統計なし</div>`;
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = (mx + 16 + tw > W ? mx - tw - 12 : mx + 16) + "px";
    tip.style.top = clamp(my - th / 2, 4, Hh - th - 4) + "px";
  });
});
cv.addEventListener("pointerleave", () => { $("#tip").hidden = true; if (S.hover) { S.hover = null; S.dirty = true; } });
cv.addEventListener("click", e => {
  if (S.mode !== "modern" || dragged) return;
  const r = cv.getBoundingClientRect();
  const f = featureAt(e.clientX - r.left, e.clientY - r.top);
  S.sel = f && f.d ? f : null; S.dirty = true;
});

/* ---------- 拡大・縮小と移動 ---------- */
function clampView() {
  V.k = clamp(V.k, 1, ZMAX);
  V.x = clamp(V.x, W - W * V.k, 0);
  V.y = clamp(V.y, Hh - Hh * V.k, 0);
}
function beginGesture() {
  if (!snap) {
    snap = document.createElement("canvas"); snap.width = cv.width; snap.height = cv.height;
    snap.getContext("2d").drawImage(cv, 0, 0); snapV = { ...V };
  }
  gesture = true; $("#tip").hidden = true;
  clearTimeout(idleTimer);
}
function endGestureSoon(ms = 140) {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { gesture = false; rebuild(); updateZoomUI(); }, ms);
}
function drawSnap() {
  const s = V.k / snapV.k;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
  ctx.fillStyle = "#e4eff3"; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.drawImage(snap, V.x - snapV.x * s, V.y - snapV.y * s, W * s, Hh * s);
}
function zoomAt(mx, my, f) {
  const nk = clamp(V.k * f, 1, ZMAX); f = nk / V.k;
  if (f === 1) return;
  beginGesture();
  V.x = mx - (mx - V.x) * f; V.y = my - (my - V.y) * f; V.k = nk;
  clampView(); endGestureSoon();
}
let anim = null;
function animateTo(tk, tx, ty) {
  beginGesture();
  const from = { ...V }, t0 = performance.now(), dur = reduce ? 1 : 450;
  anim = now => {
    const p = clamp((now - t0) / dur), e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    const lk = Math.exp(Math.log(from.k) + (Math.log(tk) - Math.log(from.k)) * e);
    V.k = lk; V.x = from.x + (tx - from.x) * e; V.y = from.y + (ty - from.y) * e;
    clampView();
    if (p >= 1) { anim = null; endGestureSoon(0); }
  };
}
function zoomBtn(f) { const nk = clamp(V.k * f, 1, ZMAX), g = nk / V.k; animateTo(nk, W / 2 - (W / 2 - V.x) * g, Hh / 2 - (Hh / 2 - V.y) * g); }
function zoomRegion(b) {
  const pts = [];
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) pts.push(proj0([b[0][0] + (b[1][0] - b[0][0]) * i / 8, b[0][1] + (b[1][1] - b[0][1]) * j / 8]));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const nk = clamp(Math.min(W / (x1 - x0), (Hh - 90) / (y1 - y0)) * 0.92, 1, ZMAX);
  animateTo(nk, W / 2 - (x0 + x1) / 2 * nk, (Hh + 70) / 2 - (y0 + y1) / 2 * nk);
}
const REGIONS = [
  ["世界全体", null], ["ヨーロッパ", [[-12, 35], [45, 66]]], ["西アジア・北アフリカ", [[-12, 12], [65, 43]]],
  ["南アジア", [[60, 5], [98, 37]]], ["東アジア", [[95, 20], [146, 50]]], ["東南アジア", [[92, -11], [142, 24]]],
  ["アフリカ", [[-20, -36], [52, 38]]], ["南北アメリカ", [[-130, -56], [-30, 60]]], ["オセアニア", [[110, -48], [180, 0]]]
];
function updateZoomUI() {
  $("#zIn").disabled = V.k >= ZMAX - 0.01; $("#zOut").disabled = V.k <= 1.001;
  $("#zLv").textContent = V.k < 1.05 ? "全体" : `×${V.k.toFixed(1)}`;
}
$("#zIn").onclick = () => zoomBtn(1.6);
$("#zOut").onclick = () => zoomBtn(1 / 1.6);
$("#zHome").onclick = () => { $("#zReg").value = "0"; animateTo(1, 0, 0); };
$("#zReg").innerHTML = REGIONS.map((r, i) => `<option value="${i}">${r[0]}</option>`).join("");
$("#zReg").onchange = e => { const r = REGIONS[+e.target.value][1]; if (r) zoomRegion(r); else animateTo(1, 0, 0); };
cv.addEventListener("wheel", e => {
  e.preventDefault();
  const r = cv.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)));
  updateZoomUI();
}, { passive: false });
cv.addEventListener("dblclick", e => { const r = cv.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top, nk = clamp(V.k * 2, 1, ZMAX), g = nk / V.k; animateTo(nk, mx - (mx - V.x) * g, my - (my - V.y) * g); });
const ptrs = new Map(); let dragged = false, pinch = null;
cv.addEventListener("pointerdown", e => {
  cv.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 1) dragged = false;
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; }
});
cv.addEventListener("pointermove", e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const r = cv.getBoundingClientRect();
  if (ptrs.size === 2 && pinch) {
    p.x = e.clientX; p.y = e.clientY;
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d / pinch.d); pinch.d = d; dragged = true; updateZoomUI();
    return;
  }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (!dragged && Math.hypot(dx, dy) < 5) return;
  dragged = true; p.x = e.clientX; p.y = e.clientY;
  if (V.k <= 1.001) return;
  beginGesture(); V.x += dx; V.y += dy; clampView(); endGestureSoon(); cv.style.cursor = "grabbing";
});
const ptrEnd = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; cv.style.cursor = ""; };
cv.addEventListener("pointerup", ptrEnd); cv.addEventListener("pointercancel", ptrEnd);
document.addEventListener("keydown", e => {
  if (e.target.closest("input,select")) return;
  if (e.key === "+" || e.key === "=") zoomBtn(1.6);
  if (e.key === "-") zoomBtn(1 / 1.6);
  if (e.key === "0") $("#zHome").click();
});

/* ---------- ループ ---------- */
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (S.playing) {
    S.T += dt * YPS * S.speed;
    if (S.T >= T1) { S.T = T1; setPlaying(false); }
    S.dirty = true;
  }
  if (anim) anim(now);
  if (gesture && snap) { drawSnap(); }
  else if (S.dirty) {
    S.dirty = false;
    if (S.mode === "history") { renderHistory(); panelHistory(); }
    else { renderModern(); panelModern(); }
    updateEra();
  }
  requestAnimationFrame(loop);
}
const ro = new ResizeObserver(() => { layout(); });
ro.observe(wrap);
buildChips();
layout();
updateZoomUI();
buildTimeline();
refresh();
setPlaying(false);
requestAnimationFrame(loop);
if (document.fonts) document.fonts.ready.then(() => { S.dirty = true; });
}
