// The Fridge at 3 A.M. — one image, drawn from code.
// Story: the milk is on night watch, flashlight up. Caught in the beam is the
// cake: one wedge missing, crumbs everywhere, a fallen cherry, a fork it forgot
// to hide. On the lower shelf the pickle jar is wide awake and watching.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const OUT = 1024;
const SS = 2;
const W = OUT * SS;
const H = OUT * SS;
const alb = new Float32Array(W * H * 3); // linear-ish albedo, 0..1

type C3 = [number, number, number];
const hex = (h: string): C3 => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const mix = (a: C3, b: C3, t: number): C3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// ---------------------------------------------------------------- raster core
const cov = new Float32Array(W + 2);

function blend(x: number, y: number, c: C3, a: number) {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 3;
  const k = a > 1 ? 1 : a;
  alb[i] += (c[0] - alb[i]) * k;
  alb[i + 1] += (c[1] - alb[i + 1]) * k;
  alb[i + 2] += (c[2] - alb[i + 2]) * k;
}

// one horizontal sub-scanline: xa..xb covered fully, fractional at the ends
function span(y: number, xa: number, xb: number, w: number) {
  if (xb <= xa) return;
  const y0 = Math.floor(y);
  const r = y - y0; // weight split between rows y0 and y0+1? keep single row (4 sub-rows give AA)
  void r;
  if (y0 < 0 || y0 >= H) return;
  let a = Math.max(0, xa);
  let b = Math.min(W, xb);
  if (b <= a) return;
  const ia = Math.floor(a);
  const ib = Math.floor(b);
  if (ia === ib) {
    cov[ia] += (b - a) * w;
    return;
  }
  cov[ia] += (ia + 1 - a) * w;
  for (let x = ia + 1; x < ib; x++) cov[x] += w;
  if (ib < W) cov[ib] += (b - ib) * w;
}

function flushRow(y: number, c: C3, alpha: number, xs: number, xe: number) {
  const y0 = y;
  if (y0 < 0 || y0 >= H) return;
  for (let x = Math.max(0, xs); x < Math.min(W, xe); x++) {
    const k = cov[x];
    if (k > 0.002) blend(x, y0, c, Math.min(1, k) * alpha);
  }
}

// even-odd polygon with 4 sub-row samples for anti-aliasing
function poly(pts: number[][], c: C3, alpha = 1) {
  let ymin = Infinity, ymax = -Infinity, xmin = Infinity, xmax = -Infinity;
  for (const p of pts) {
    ymin = Math.min(ymin, p[1]); ymax = Math.max(ymax, p[1]);
    xmin = Math.min(xmin, p[0]); xmax = Math.max(xmax, p[0]);
  }
  if (!isFinite(ymin)) return;
  const ys = Math.max(0, Math.floor(ymin));
  const ye = Math.min(H - 1, Math.ceil(ymax));
  const n = pts.length;
  for (let y = ys; y <= ye; y++) {
    cov.fill(0);
    for (let s = 0; s < 4; s++) {
      const sy = y + (s + 0.5) / 4;
      const xs: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) {
          xs.push(a[0] + ((sy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
        }
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) span(sy, xs[i], xs[i + 1], 0.25);
    }
    flushRow(y, c, alpha, Math.max(0, Math.floor(xmin) - 1), Math.min(W, Math.ceil(xmax) + 1));
  }
}

function rect(x: number, y: number, w: number, h: number, c: C3, alpha = 1) {
  poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], c, alpha);
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: C3, alpha = 1) {
  const ys = Math.max(0, Math.floor(cy - ry));
  const ye = Math.min(H - 1, Math.ceil(cy + ry));
  for (let y = ys; y <= ye; y++) {
    cov.fill(0);
    for (let s = 0; s < 4; s++) {
      const sy = y + (s + 0.5) / 4;
      const d = (sy - cy) / ry;
      if (Math.abs(d) >= 1) continue;
      const dx = rx * Math.sqrt(1 - d * d);
      span(sy, cx - dx, cx + dx, 0.25);
    }
    flushRow(y, c, alpha, Math.max(0, Math.floor(cx - rx) - 1), Math.min(W, Math.ceil(cx + rx) + 1));
  }
}

function circle(cx: number, cy: number, r: number, c: C3, alpha = 1) {
  ellipse(cx, cy, r, r, c, alpha);
}

function rrect(x: number, y: number, w: number, h: number, r: number, c: C3, alpha = 1) {
  r = Math.min(r, w / 2, h / 2);
  rect(x + r, y, w - 2 * r, h, c, alpha);
  rect(x, y + r, r, h - 2 * r, c, alpha);
  rect(x + w - r, y + r, r, h - 2 * r, c, alpha);
  circle(x + r, y + r, r, c, alpha);
  circle(x + w - r, y + r, r, c, alpha);
  circle(x + r, y + h - r, r, c, alpha);
  circle(x + w - r, y + h - r, r, c, alpha);
}

function line(x1: number, y1: number, x2: number, y2: number, w: number, c: C3, alpha = 1) {
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (w / 2), ny = (dx / len) * (w / 2);
  poly([[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]], c, alpha);
}

function vgrad(x: number, y: number, w: number, h: number, a: C3, b: C3) {
  for (let j = 0; j < h; j++) {
    const c = mix(a, b, j / Math.max(1, h - 1));
    rect(x, y + j, w, 1, c);
  }
}

// scale a design coordinate (1024 space) into the supersampled raster
const s = (v: number) => v * SS;

// ------------------------------------------------------------------- the scene
// back wall of the fridge, cold and blue
vgrad(0, 0, W, H, hex("#18313b"), hex("#0a1a21"));

// side walls catch a little less light, with a soft rounded gradient
for (let x = 0; x < W; x++) {
  const t = Math.min(1, Math.abs(x / W - 0.5) * 2);
  const d = Math.pow(t, 3);
  rect(x, 0, 1, H, hex("#050c10"), 0.55 * d);
}
rect(0, 0, W, s(36), hex("#04090c"), 0.5);
// inner corner highlight where the back wall meets the right wall
rect(s(946), s(36), s(4), s(954), hex("#9fd0dc"), 0.14);
rect(s(74), s(36), s(4), s(954), hex("#9fd0dc"), 0.10);

// two glass shelves
function shelf(y: number) {
  vgrad(s(52), s(y), s(920), s(10), hex("#9fd7de"), hex("#4b8189"));
  rect(s(52), s(y + 10), s(920), s(4), hex("#cfeff2"), 0.35);
  rect(s(52), s(y + 14), s(920), s(9), hex("#02080b"), 0.45); // underside shadow
  rect(s(52), s(y), s(920), s(2), hex("#eafbff"), 0.5); // front lip light
  // shelf brackets
  rect(s(110), s(y + 12), s(10), s(26), hex("#0b171c"), 0.7);
  rect(s(890), s(y + 12), s(10), s(26), hex("#0b171c"), 0.7);
}
const YA = 690; // upper shelf (the crime scene)
const YB = 906; // lower shelf (the witness)
shelf(YA);
shelf(YB);

// shadows under everything, laid down before the objects
ellipse(s(600), s(YA), s(230), s(16), hex("#000000"), 0.35);
ellipse(s(240), s(YA), s(120), s(12), hex("#000000"), 0.35);
ellipse(s(190), s(YB), s(110), s(12), hex("#000000"), 0.35);

// ---------------------------------------------------------------- milk carton
const m = {
  x0: 150, x1: 322, top: 380, base: YA,
};
// carton body
vgrad(s(m.x0), s(m.top), s(m.x1 - m.x0), s(m.base - m.top), hex("#eef6fb"), hex("#cfe2f0"));
rect(s(m.x0), s(m.top), s(m.x1 - m.x0), s(6), hex("#ffffff"), 0.7);
// side shade
rect(s(m.x1 - 22), s(m.top), s(22), s(m.base - m.top), hex("#8fb0b8"), 0.45);
// gable roof
poly([[s(m.x0), s(m.top)], [s(m.x1), s(m.top)], [s(236), s(330)]], hex("#eaf2f4"));
poly([[s(236), s(330)], [s(m.x1), s(m.top)], [s(300), s(m.top)], [s(236), s(372)]], hex("#a9c4cb"), 0.85);
// gable fold seam
line(s(236), s(330), s(236), s(m.top), s(3), hex("#b8ccd2"), 0.8);
// blue label band + milk drop
rect(s(m.x0), s(500), s(m.x1 - m.x0), s(96), hex("#2f6ea8"));
rect(s(m.x0), s(500), s(m.x1 - m.x0), s(4), hex("#79aede"), 0.8);
ellipse(s(236), s(548), s(22), s(28), hex("#f7fbfc"));
poly([[s(236), s(510)], [s(250), s(538)], [s(236), s(566)], [s(222), s(538)]], hex("#f7fbfc"));
// tiny stern eyes and brows: this carton is on duty
ellipse(s(206), s(462), s(11), s(15), hex("#12242c"));
ellipse(s(266), s(462), s(11), s(15), hex("#12242c"));
ellipse(s(203), s(457), s(4), s(5), hex("#ffffff"), 0.9);
ellipse(s(263), s(457), s(4), s(5), hex("#ffffff"), 0.9);
line(s(190), s(438), s(218), s(444), s(5), hex("#1b3540"));
line(s(282), s(438), s(254), s(444), s(5), hex("#1b3540"));
// night-guard cap on the ridge
ellipse(s(236), s(338), s(62), s(14), hex("#1d3a5c"));
poly([[s(196), s(338)], [s(276), s(338)], [s(300), s(322)], [s(212), s(316)]], hex("#16304d"));
ellipse(s(236), s(352), s(66), s(11), hex("#0f2338"));
circle(s(236), s(318), s(9), hex("#d8b25a"));

// ------------------------------------------------------------- torch + its beam
const lens = { x: 386, y: 496 };
const torchAng = -0.10;
{
  const cx = 344, cy = 504;
  const dx = Math.cos(torchAng), dy = Math.sin(torchAng);
  // body
  const p = (t: number, o: number): number[] => [s(cx + dx * t - dy * o), s(cy + dy * t + dx * o)];
  poly([p(-34, -15), p(30, -15), p(30, 15), p(-34, 15)], hex("#2b3c46"));
  poly([p(-34, -15), p(-34, 15), p(-40, 11), p(-40, -11)], hex("#1b272e"));
  // bezel + lens
  poly([p(30, -19), p(40, -21), p(40, 21), p(30, 19)], hex("#c9d6db"));
  ellipse(s(lens.x), s(lens.y), s(7), s(15), hex("#ffe9a8"));
  // a mitten holding it
  circle(s(330), s(518), s(17), hex("#f4fafb"));
  circle(s(340), s(508), s(10), hex("#f4fafb"));
}

// ------------------------------------------------------------------ the cake
const cake = { x0: 548, x1: 900, top: 428, base: YA };
// a plate it is not supposed to be off
ellipse(s(724), s(cake.base + 4), s(196), s(18), hex("#dbe9ee"), 0.55);
ellipse(s(724), s(cake.base + 2), s(178), s(13), hex("#f2fafc"), 0.5);
// frosted body, shaded so it reads as a solid, not a slab
rrect(s(cake.x0), s(cake.top), s(cake.x1 - cake.x0), s(cake.base - cake.top), s(8), hex("#a87867"));
for (let i = 0; i < 12; i++) {
  rect(s(cake.x0), s(cake.top + 10 + i * 20), s(cake.x1 - cake.x0), s(20), hex("#a3745f"), 0.10 + i * 0.012);
}
rect(s(cake.x1 - 26), s(cake.top), s(26), s(cake.base - cake.top), hex("#b07f6f"), 0.40);
rect(s(cake.x0), s(cake.base - 16), s(cake.x1 - cake.x0), s(16), hex("#9d7061"), 0.35);
// frosting on top, drips coming down over the rim
rrect(s(cake.x0 - 8), s(cake.top - 14), s(cake.x1 - cake.x0 + 16), s(30), s(11), hex("#e8cfc1"));
const drips: number[][] = [[572, 34], [606, 62], [642, 26], [676, 48], [706, 20], [866, 40], [894, 24]];
for (const [x, len] of drips) {
  rrect(s(x - 11), s(cake.top + 6), s(22), s(len), s(11), hex("#e8cfc1"));
  circle(s(x), s(cake.top + 6 + len), s(11), hex("#e8cfc1"));
  ellipse(s(x - 3), s(cake.top + 16 + len * 0.4), s(3.5), s(len * 0.28), hex("#b98d7e"), 0.45);
}
// sprinkles
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const sprinkleCols = [hex("#f2c53d"), hex("#4fc3d9"), hex("#e05b6a"), hex("#9bd36a")];
for (let i = 0; i < 22; i++) {
  const x = 566 + rnd() * 310;
  const y = cake.top - 8 + rnd() * 16;
  line(s(x), s(y), s(x + 12), s(y + 6), s(3.6), sprinkleCols[i % 4]);
}
// the wedge is simply gone: a dark bite straight through the top
const cav: number[][] = [[700, cake.top], [858, cake.top], [788, 600]];
poly(cav.map(([x, y]) => [s(x), s(y)]), hex("#1a100c"));
poly([[s(700), s(cake.top)], [s(858), s(cake.top)], [s(824), s(cake.top + 70)]], hex("#080404"), 0.55);
// pale cut rims, and the sponge layers seen edge-on
line(s(700), s(cake.top - 4), s(788), s(600), s(11), hex("#f9e6c6"));
line(s(858), s(cake.top - 4), s(788), s(600), s(11), hex("#f9e6c6"));
line(s(700), s(cake.top - 6), s(788), s(600), s(4), hex("#fff6e2"), 0.85);
line(s(712), s(cake.top + 26), s(806), s(cake.top + 26), s(7), hex("#f7e6cf"));
line(s(726), s(cake.top + 52), s(824), s(cake.top + 52), s(6), hex("#bb3b4e"));
line(s(740), s(cake.top + 80), s(800), s(cake.top + 80), s(5), hex("#f7e6cf"));
// guilty eyes, brows, sweat
ellipse(s(612), s(512), s(15), s(19), hex("#fdf7e8"));
ellipse(s(684), s(512), s(15), s(19), hex("#fdf7e8"));
ellipse(s(608), s(516), s(8), s(11), hex("#241c16"));
ellipse(s(676), s(516), s(8), s(11), hex("#241c16"));
ellipse(s(605), s(510), s(3.2), s(4.4), hex("#ffffff"), 0.9);
ellipse(s(673), s(510), s(3.2), s(4.4), hex("#ffffff"), 0.9);
line(s(588), s(484), s(626), s(492), s(6), hex("#2a1b13"));
line(s(712), s(484), s(674), s(492), s(6), hex("#2a1b13"));
// frosting moustache it forgot to wipe
poly([[s(634), s(558)], [s(670), s(554)], [s(664), s(572)], [s(640), s(574)]], hex("#fbe9dc"), 0.95);
// sweat drop, left cheek
ellipse(s(566), s(530), s(10), s(14), hex("#86dcea"), 0.85);
poly([[s(566), s(504)], [s(576), s(524)], [s(556), s(524)]], hex("#86dcea"), 0.85);
// cherry still on top, unimpressed
line(s(596), s(cake.top - 24), s(582), s(cake.top - 52), s(3.5), hex("#5c6b2f"));
circle(s(596), s(cake.top - 22), s(13), hex("#c02a3c"));
circle(s(591), s(cake.top - 27), s(4), hex("#ff8f9c"), 0.9);

// the fork it forgot to hide, and the crumbs
{
  const fy = YA - 16, fx = 690;
  line(s(fx), s(fy - 4), s(fx + 74), s(fy - 8), s(7), hex("#cfdae0"));
  line(s(fx), s(fy - 4), s(fx - 26), s(fy - 2), s(9), hex("#b9c7ce"));
  for (let i = 0; i < 3; i++) line(s(fx + 74), s(fy - 8 + i * 5 - 5), s(fx + 104), s(fy - 12 + i * 6 - 5), s(5), hex("#dbe6ea"));
  ellipse(s(fx + 20), s(fy + 6), s(28), s(5), hex("#000000"), 0.3);
}
const crumbs: number[][] = [[762, 646, 7], [790, 632, 5], [816, 650, 8], [846, 636, 6], [866, 652, 5], [888, 640, 7], [906, 654, 4], [930, 626, 6]];
for (const [x, y, r] of crumbs) {
  circle(s(x), s(y), s(r), hex("#c99a68"));
  circle(s(x - r * 0.3), s(y - r * 0.35), s(r * 0.35), hex("#e6c39a"), 0.8);
}
// the cherry that got away
circle(s(944), s(634), s(14), hex("#bf2b3d"));
circle(s(939), s(629), s(4.5), hex("#ff97a3"), 0.9);
line(s(944), s(620), s(956), s(606), s(3), hex("#57642c"));

// ------------------------------------------------------- lower shelf: witness
{
  const jx = 128, jy = 742, jw = 132, jh = YB - jy;
  // glass jar
  rrect(s(jx), s(jy + 26), s(jw), s(jh - 26), s(20), hex("#a8d3d4"), 0.45);
  // pickles inside
  const pk: number[][] = [[168, 812, 15], [206, 834, 16], [176, 860, 14], [216, 798, 13]];
  for (const [x, y, r] of pk) {
    ellipse(s(x), s(y), s(r), s(r * 0.8), hex("#a3bd4d"));
    ellipse(s(x - r * 0.3), s(y - r * 0.3), s(r * 0.4), s(r * 0.3), hex("#b6cc60"), 0.8);
  }
  // brine
  rrect(s(jx + 6), s(jy + 60), s(jw - 12), s(jh - 70), s(14), hex("#b6d158"), 0.34);
  // one pickle awake and pressed to the glass
  ellipse(s(238), s(822), s(17), s(13), hex("#b2c960"));
  ellipse(s(233), s(815), s(5), s(6), hex("#0e1a12"));
  ellipse(s(246), s(815), s(5), s(6), hex("#0e1a12"));
  ellipse(s(232), s(814), s(2), s(2.4), hex("#ffffff"), 0.9);
  ellipse(s(245), s(814), s(2), s(2.4), hex("#ffffff"), 0.9);
  ellipse(s(233), s(829), s(6), s(3), hex("#41501a"), 0.7); // little open mouth
  // jar glass highlight + lid
  rrect(s(jx + 10), s(jy + 34), s(14), s(jh - 56), s(7), hex("#eafbff"), 0.28);
  rrect(s(jx - 4), s(jy + 6), s(jw + 8), s(22), s(9), hex("#cc4a34"));
  rect(s(jx - 4), s(jy + 14), s(jw + 8), s(5), hex("#7d2a20"), 0.8);
  // lid ring on top
  ellipse(s(jx + jw / 2), s(jy + 6), s(jw / 2 + 4), s(8), hex("#e2604a"));
}

// the ketchup, asleep through all of it
{
  const kx = 764, kb = YB, kh = 150, kw = 78;
  const kt = kb - kh;
  ellipse(s(kx + kw / 2), s(kb), s(48), s(9), hex("#000000"), 0.3);
  rrect(s(kx), s(kt + 26), s(kw), s(kh - 26), s(16), hex("#c44334"));
  rect(s(kx + kw - 16), s(kt + 26), s(16), s(kh - 26), hex("#6f1f18"), 0.5);
  rect(s(kx + 8), s(kt + 34), s(9), s(kh - 54), hex("#e08a7e"), 0.35);
  // neck + cap
  rrect(s(kx + 22), s(kt + 4), s(34), s(30), s(6), hex("#a82f24"));
  rrect(s(kx + 18), s(kt - 12), s(42), s(20), s(6), hex("#e8e2d4"));
  // label + shut eyes: it is not getting involved
  rrect(s(kx + 6), s(kt + 62), s(kw - 12), s(38), s(6), hex("#f0e6cf"));
  line(s(kx + 20), s(kt + 78), s(kx + 34), s(kt + 84), s(3.4), hex("#3a2419"));
  line(s(kx + 58), s(kt + 78), s(kx + 44), s(kt + 84), s(3.4), hex("#3a2419"));
}

// ------------------------------------------------------------------- lighting
function smooth(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const bulb = { x: s(512), y: s(96) };
// bulb fixture
ellipse(bulb.x, bulb.y, s(46), s(20), hex("#c8dbe2"), 0.0); // placeholder for glow pass
const ballast = hex("#0d1a20");
rect(bulb.x - s(30), bulb.y - s(70), s(60), s(46), ballast);
rect(bulb.x - s(30), bulb.y + s(18), s(60), s(26), ballast, 0.85);
ellipse(bulb.x, bulb.y + s(8), s(32), s(30), hex("#fffdf0"));

const out = new Uint8Array((OUT * OUT) * 3);
const inv = 1 / (SS * SS);
const coneAng = Math.atan2(s(620) - s(496), s(742) - s(386)); // torch axis
const coneDir = { x: Math.cos(coneAng), y: Math.sin(coneAng) };
const halfTan = Math.tan(0.36);

for (let y = 0; y < OUT; y++) {
  for (let x = 0; x < OUT; x++) {
    // average the 2x2 supersampled block
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * W + (x * SS + dx)) * 3;
        r += alb[i]; g += alb[i + 1]; b += alb[i + 2];
      }
    }
    r *= inv; g *= inv; b *= inv;

    const px = x * SS + 0.5, py = y * SS + 0.5;
    // bulb glow
    const db = Math.hypot(px - bulb.x, py - bulb.y);
    const glow = Math.exp(-(db * db) / (2 * Math.pow(s(430), 2)));
    const warm = Math.exp(-(db * db) / (2 * Math.pow(s(150), 2)));
    // flashlight cone
    const vx = px - s(lens.x), vy = py - s(lens.y);
    const along = vx * coneDir.x + vy * coneDir.y;
    const perp = Math.abs(-vx * coneDir.y + vy * coneDir.x);
    let cone = 0;
    if (along > 0) {
      const half = along * halfTan + s(6);
      const edge = 1 - smooth(half * 0.55, half, perp);
      const fade = smooth(0, s(40), along) * (1 - smooth(s(300), s(760), along));
      cone = edge * fade;
    }
    // ambient in the box, plus a cold bounce from the shelves
    const amb = 0.13;
    const lr = amb * 0.70 + glow * 1.45 + warm * 0.35 + cone * 0.45;
    const lg = amb * 0.90 + glow * 1.30 + warm * 0.30 + cone * 0.40;
    const lb = amb * 1.05 + glow * 1.05 + warm * 0.20 + cone * 0.28;

    // specular-ish sheen on the front glass shelf under the beam
    const sheen = Math.max(0, 1 - Math.abs(py - s(YA)) / s(14)) * cone * 0.5;

    const tm = (v: number) => {
      const e = 1 - Math.exp(-v * 2.4); // filmic-ish shoulder, no flat clipping
      return Math.max(0, Math.min(255, Math.round(e * 258)));
    };
    const o = (y * OUT + x) * 3;
    const haze = cone * cone * 16;
    out[o] = Math.min(255, tm(r * lr + sheen * 0.9) + haze * 1.2);
    out[o + 1] = Math.min(255, tm(g * lg + sheen * 0.95) + haze * 0.8);
    out[o + 2] = Math.min(255, tm(b * lb + sheen) + haze * 0.3);
  }
}

// vignette: the fridge door frame eats the corners
for (let y = 0; y < OUT; y++) {
  for (let x = 0; x < OUT; x++) {
    const dx = (x / OUT - 0.5) * 2, dy = (y / OUT - 0.5) * 2;
    const d = Math.pow(Math.min(1, Math.hypot(dx, dy) / 1.25), 2.2);
    const k = 1 - 0.38 * d;
    const o = (y * OUT + x) * 3;
    out[o] *= k; out[o + 1] *= k; out[o + 2] *= k;
  }
}

// ------------------------------------------------------------------- PNG out
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const raw = Buffer.alloc((OUT * 3 + 1) * OUT);
for (let y = 0; y < OUT; y++) {
  raw[y * (OUT * 3 + 1)] = 0;
  Buffer.from(out.buffer, y * OUT * 3, OUT * 3).copy(raw, y * (OUT * 3 + 1) + 1);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(OUT, 0);
ihdr.writeUInt32BE(OUT, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // truecolor RGB
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);

mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", png);
console.log(`wrote /output/entry.png ${png.length} bytes`);
writeFileSync("/tmp/fridge-preview.png", png);
