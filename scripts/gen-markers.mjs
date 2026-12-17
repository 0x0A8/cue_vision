// Generates the printable calibration marker sheets (US Letter + A4 PDFs) into public/markers/.
// Marker bit patterns come from OpenCV's own DICT_4X4_50 so they match the detector exactly.
// Run manually after changing the layout: `node scripts/gen-markers.mjs` (needs the
// preinstalled Playwright Chromium; the PDFs are committed, so CI/Vercel never run this).
//
// Card geometry (mm) must match src/engine/table/markers.ts:
//   marker 55 × 55 black square (6 × 6 cells incl. border), 7.5 quiet zone → 70 × 70 square,
//   plus a 14 mm label band and a 10 mm pointed tip. The tip touches the diamond centre;
//   the marker centre is 59 mm from the tip, along the rail towards the corner pocket.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

export const MARKER_MM = 55;
export const QUIET_MM = 7.5;
export const CARD_W = MARKER_MM + 2 * QUIET_MM; // 70
export const LABEL_MM = 14;
export const TIP_MM = 10;
export const CARD_L = CARD_W + LABEL_MM + TIP_MM; // 94
export const CENTRE_FROM_TIP = TIP_MM + LABEL_MM + CARD_W / 2; // 59

const PLACES = [
  { id: 0, rail: 'LEFT rail', end: 'HEAD end (near you)' },
  { id: 1, rail: 'LEFT rail', end: 'FOOT end (far)' },
  { id: 2, rail: 'RIGHT rail', end: 'FOOT end (far)' },
  { id: 3, rail: 'RIGHT rail', end: 'HEAD end (near you)' },
];

async function loadBits() {
  let cv = require('@techstark/opencv-js');
  if (cv instanceof Promise) cv = await cv;
  else if (typeof cv.Mat !== 'function') await new Promise((r) => (cv.onRuntimeInitialized = r));
  const dict = cv.getPredefinedDictionary(cv.DICT_4X4_50);
  const out = {};
  for (const { id } of PLACES) {
    const m = new cv.Mat();
    cv.generateImageMarker(dict, id, 6, m, 1);
    out[id] = Array.from({ length: 6 }, (_, r) =>
      Array.from({ length: 6 }, (_, c) => m.ucharAt(r, c) === 0),
    );
    m.delete();
  }
  dict.delete();
  return out;
}

/** Mini table diagram (top view, head end at the bottom) highlighting marker `id`. */
function miniTable(id, x, y, w) {
  const tw = w / 2;
  const th = w;
  // Explicit positions: first diamond = 1/8 from each end on the long rails.
  const mk = (k) => {
    const left = k === 0 || k === 1;
    const head = k === 0 || k === 3;
    return { cx: x + (left ? 0 : tw), cy: y + (head ? th * 0.875 : th * 0.125) };
  };
  let s = `<rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="1.2" fill="none" stroke="#000" stroke-width="0.35"/>`;
  s += `<text x="${x + tw / 2}" y="${y + th + 2.4}" font-size="1.7" text-anchor="middle">head</text>`;
  for (const k of [0, 1, 2, 3]) {
    const { cx, cy } = mk(k);
    s += `<circle cx="${cx}" cy="${cy}" r="${k === id ? 1.8 : 0.9}" fill="${k === id ? '#000' : '#999'}"/>`;
  }
  return s;
}

function cardSvg(bits, place, x, y) {
  const { id } = place;
  const tipY = y;
  const bandTop = y + TIP_MM;
  const sqTop = bandTop + LABEL_MM;
  const cell = MARKER_MM / 6;
  const mx = x + QUIET_MM;
  const my = sqTop + QUIET_MM;
  const cxm = x + CARD_W / 2;
  let s = '';
  // Cut outline: pointed tip at the top.
  s += `<path d="M ${cxm} ${tipY} L ${x + CARD_W} ${bandTop} L ${x + CARD_W} ${y + CARD_L} L ${x} ${y + CARD_L} L ${x} ${bandTop} Z" fill="#fff" stroke="#888" stroke-width="0.25" stroke-dasharray="1.5 1"/>`;
  // Centre line from the tip through the label band (aim it at the diamond).
  s += `<line x1="${cxm}" y1="${tipY + 0.4}" x2="${cxm}" y2="${bandTop}" stroke="#000" stroke-width="0.3"/>`;
  s += `<path d="M ${cxm - 2.2} ${tipY + 6} L ${cxm} ${tipY + 1.2} L ${cxm + 2.2} ${tipY + 6}" fill="none" stroke="#000" stroke-width="0.45"/>`;
  // Label band.
  s += `<text x="${x + 3}" y="${bandTop + 6}" font-size="5.4" font-weight="700">${id}</text>`;
  s += `<text x="${x + 9}" y="${bandTop + 4.6}" font-size="2.7" font-weight="700">${place.rail}</text>`;
  s += `<text x="${x + 9}" y="${bandTop + 8.2}" font-size="2.7">${place.end}</text>`;
  s += `<text x="${x + 3}" y="${bandTop + 12.2}" font-size="2.1" fill="#444">tip on 1st diamond · card points to corner</text>`;
  s += miniTable(id, x + CARD_W - 8, bandTop + 1.2, 8.6);
  // Marker: solid black square, white cells merged into horizontal runs, crisp edges, so no
  // anti-aliasing seams appear between neighbouring cells (they break contour detection).
  s += `<g shape-rendering="crispEdges"><rect x="${mx}" y="${my}" width="${MARKER_MM}" height="${MARKER_MM}" fill="#000"/>`;
  let white = '';
  for (let r = 0; r < 6; r++) {
    let c = 0;
    while (c < 6) {
      if (bits[r][c]) {
        c++;
        continue;
      }
      let e = c;
      while (e < 6 && !bits[r][e]) e++;
      white += `M${(mx + c * cell).toFixed(3)} ${(my + r * cell).toFixed(3)}h${((e - c) * cell).toFixed(3)}v${cell.toFixed(3)}h${(-(e - c) * cell).toFixed(3)}z`;
      c = e;
    }
  }
  s += `<path d="${white}" fill="#fff"/></g>`;
  return s;
}

function sheetHtml(bits, paper) {
  const [pw, ph] = paper === 'letter' ? [215.9, 279.4] : [210, 297];
  const gap = 12;
  const gx = (pw - (2 * CARD_W + gap)) / 2;
  const top = 34;
  let svg = '';
  PLACES.forEach((p, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    svg += cardSvg(bits[p.id], p, gx + col * (CARD_W + gap), top + row * (CARD_L + 8));
  });
  const barY = top + 2 * (CARD_L + 8) + 4;
  const bx = (pw - 100) / 2;
  let bar = `<rect x="${bx}" y="${barY}" width="100" height="4" fill="#000"/>`;
  for (let k = 0; k <= 10; k++) {
    bar += `<line x1="${bx + k * 10}" y1="${barY + 4}" x2="${bx + k * 10}" y2="${barY + (k % 5 === 0 ? 8 : 6)}" stroke="#000" stroke-width="0.3"/>`;
  }
  bar += `<text x="${pw / 2}" y="${barY + 12.5}" font-size="3.4" text-anchor="middle">This bar must measure exactly 10 cm (100 mm). If not, reprint at 100% / "Actual size".</text>`;
  const page1 = `
<svg xmlns="http://www.w3.org/2000/svg" width="${pw}mm" height="${ph}mm" viewBox="0 0 ${pw} ${ph}" font-family="Helvetica, Arial, sans-serif">
  <text x="${pw / 2}" y="16" font-size="7" font-weight="700" text-anchor="middle">CUE VISION · calibration markers</text>
  <text x="${pw / 2}" y="23" font-size="3.4" text-anchor="middle">Print at 100% ("Actual size", NOT "Fit to page") on matte paper or card stock. Cut along the dashed lines.</text>
  <text x="${pw / 2}" y="28" font-size="3.4" text-anchor="middle">Keep the black squares clean, flat and uncovered. Instructions on page 2.</text>
  ${svg}
  ${bar}
</svg>`;
  const page2 = instructionsSvg(pw, ph);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: ${paper === 'letter' ? 'letter' : 'A4'}; margin: 0 }
html,body { margin:0; padding:0 }
.page { width:${pw}mm; height:${ph}mm; page-break-after: always; overflow:hidden }
.page:last-child { page-break-after: auto }
svg { display:block }
</style></head><body><div class="page">${page1}</div><div class="page">${page2}</div></body></html>`;
}

function instructionsSvg(pw, ph) {
  // Placement diagram: table top view, head end at the bottom.
  const tw = 44;
  const th = 88;
  const tx = 18;
  const ty = 46;
  const rail = 7;
  let d = `<rect x="${tx - rail}" y="${ty - rail}" width="${tw + 2 * rail}" height="${th + 2 * rail}" rx="5" fill="#d9c7b0" stroke="#000" stroke-width="0.4"/>`;
  d += `<rect x="${tx}" y="${ty}" width="${tw}" height="${th}" fill="#cfe5d6" stroke="#000" stroke-width="0.4"/>`;
  const pockets = [
    [tx, ty],
    [tx + tw, ty],
    [tx, ty + th / 2],
    [tx + tw, ty + th / 2],
    [tx, ty + th],
    [tx + tw, ty + th],
  ];
  for (const [x, y] of pockets) d += `<circle cx="${x}" cy="${y}" r="2.4" fill="#222"/>`;
  // Diamonds on long rails (1/8 steps, skip middle) and end rails.
  for (let k = 1; k <= 7; k++) {
    if (k === 4) continue;
    const y = ty + (k * th) / 8;
    for (const x of [tx - rail / 2, tx + tw + rail / 2]) {
      d += `<path d="M ${x} ${y - 1.2} L ${x + 0.8} ${y} L ${x} ${y + 1.2} L ${x - 0.8} ${y} Z" fill="#fff" stroke="#000" stroke-width="0.2"/>`;
    }
  }
  for (let k = 1; k <= 3; k++) {
    const x = tx + (k * tw) / 4;
    for (const y of [ty - rail / 2, ty + th + rail / 2]) {
      d += `<path d="M ${x - 1.2} ${y} L ${x} ${y - 0.8} L ${x + 1.2} ${y} L ${x} ${y + 0.8} Z" fill="#fff" stroke="#000" stroke-width="0.2"/>`;
    }
  }
  // Markers: tip at the first diamond, pointing to the corner.
  const marks = [
    { id: 0, x: tx - rail / 2, y: ty + (7 * th) / 8, dir: 1 },
    { id: 1, x: tx - rail / 2, y: ty + th / 8, dir: -1 },
    { id: 2, x: tx + tw + rail / 2, y: ty + th / 8, dir: -1 },
    { id: 3, x: tx + tw + rail / 2, y: ty + (7 * th) / 8, dir: 1 },
  ];
  for (const m of marks) {
    const len = 7.5;
    const w = 5.6;
    const y0 = m.y;
    const y1 = m.y + m.dir * len;
    d += `<path d="M ${m.x} ${y0} L ${m.x + w / 2} ${y0 + m.dir * 1.2} L ${m.x + w / 2} ${y1} L ${m.x - w / 2} ${y1} L ${m.x - w / 2} ${y0 + m.dir * 1.2} Z" fill="#000"/>`;
    d += `<text x="${m.x}" y="${(y0 + y1) / 2 + 1.6}" font-size="3.6" font-weight="700" fill="#fff" text-anchor="middle">${m.id}</text>`;
  }
  d += `<text x="${tx + tw / 2}" y="${ty + th + rail + 6}" font-size="3.2" font-weight="700" text-anchor="middle">HEAD END</text>`;
  d += `<text x="${tx + tw / 2}" y="${ty + th + rail + 10.5}" font-size="2.8" text-anchor="middle">stand here (where you break from)</text>`;
  d += `<text x="${tx + tw / 2}" y="${ty - rail - 2.5}" font-size="3" text-anchor="middle">foot end</text>`;
  d += `<text x="${tx - rail - 2}" y="${ty + th / 2}" font-size="3.2" text-anchor="middle" transform="rotate(-90 ${tx - rail - 2} ${ty + th / 2})">LEFT rail</text>`;
  d += `<text x="${tx + tw + rail + 3}" y="${ty + th / 2}" font-size="3.2" text-anchor="middle" transform="rotate(90 ${tx + tw + rail + 3} ${ty + th / 2})">RIGHT rail</text>`;

  // Close-up: card tip touching the diamond.
  const zx = 140;
  const zy = 40;
  let z = `<rect x="${zx - 30}" y="${zy}" width="60" height="22" fill="#d9c7b0" stroke="#000" stroke-width="0.3"/>`;
  z += `<rect x="${zx - 30}" y="${zy + 22}" width="60" height="7" fill="#7fae8f" stroke="#000" stroke-width="0.3"/>`;
  z += `<text x="${zx}" y="${zy + 27}" font-size="2.6" text-anchor="middle">cushion / cloth</text>`;
  z += `<path d="M ${zx + 16} ${zy + 9.5} L ${zx + 17.5} ${zy + 11} L ${zx + 16} ${zy + 12.5} L ${zx + 14.5} ${zy + 11} Z" fill="#fff" stroke="#000" stroke-width="0.25"/>`;
  z += `<path d="M ${zx + 16} ${zy + 11} L ${zx + 10} ${zy + 4} L ${zx - 24} ${zy + 4} L ${zx - 24} ${zy + 18} L ${zx + 10} ${zy + 18} Z" fill="#fff" stroke="#000" stroke-width="0.35"/>`;
  z += `<rect x="${zx - 21}" y="${zy + 5.5}" width="11" height="11" fill="#000"/>`;
  z += `<line x1="${zx + 16}" y1="${zy + 11}" x2="${zx - 6}" y2="${zy + 11}" stroke="#000" stroke-width="0.25"/>`;
  z += `<text x="${zx + 21}" y="${zy + 2.5}" font-size="2.6">diamond</text>`;
  z += `<line x1="${zx + 20}" y1="${zy + 3}" x2="${zx + 17}" y2="${zy + 9.5}" stroke="#000" stroke-width="0.2"/>`;
  z += `<text x="${zx - 30}" y="${zy - 3}" font-size="2.6">← towards the corner pocket</text>`;
  z += `<text x="${zx}" y="${zy + 35}" font-size="3" text-anchor="middle">Tip on the diamond's centre, centre line along the rail,</text>`;
  z += `<text x="${zx}" y="${zy + 39}" font-size="3" text-anchor="middle">card edges parallel to the rail edge.</text>`;

  const steps = [
    '# PRINTING',
    '• Print page 1 at 100% / "Actual size". Turn OFF "Fit to page", "Scale to fit", "Shrink".',
    '• Measure the 10 cm bar. If it is not 100 mm, fix the scale and reprint.',
    '• Use MATTE paper or card stock (heavier = flatter). Never glossy photo paper',
    '  or lamination: table lights make glare that hides the pattern.',
    '• Black must be solid and crisp. Laser printer is best; inkjet on "best" is fine.',
    '• Optional: glue each card onto thin cardboard (cereal box) so it stays flat.',
    '',
    '# PLACING (no measuring)',
    '• Stand at the head end (the end you break from). Left/right = your left/right.',
    '• Each card goes on a LONG rail top, at the FIRST diamond from a corner pocket.',
    "• Touch the card's pointed tip to the centre of that diamond, card pointing",
    '  towards the corner pocket, edges parallel to the rail. The card covers no',
    '  diamond: it sits between the first diamond and the corner pocket.',
    '• Rotation of the black square does not matter. The card number does.',
    '',
    '# TAPING',
    "• Use low-tack painter's tape (blue/green masking tape). It will not mark",
    '  wood or cloth. Avoid duct tape, Scotch tape and Blu-Tack on the wood.',
    '• Best: a rolled loop of tape under the label band and under the far end.',
    '  Or: a strip across the tip end and the far end, outside the black square.',
    '• Never tape over the black square or its white border; keep it flat.',
    '• Players can lean on the rail: if a card moves, the app re-locates it, or',
    '  asks you to put it back on its diamond.',
    '',
    '# NON-STANDARD TABLE? (no diamonds, odd spacing)',
    '• Place each card at the same spot by eye (about 1/8 of the table length from',
    '  each end) and choose "custom placement" in Settings → Markers.',
  ];
  let t = '';
  steps.forEach((line, i) => {
    const bold = line.startsWith('# ');
    const text = bold ? line.slice(2) : line;
    t += `<text x="${80}" y="${96 + i * 4.9}" font-size="${bold ? 3.4 : 2.85}" font-weight="${bold ? 700 : 400}">${text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')}</text>`;
  });
  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${pw}mm" height="${ph}mm" viewBox="0 0 ${pw} ${ph}" font-family="Helvetica, Arial, sans-serif">
  <text x="${pw / 2}" y="18" font-size="6.5" font-weight="700" text-anchor="middle">Where to put the markers</text>
  <text x="${pw / 2}" y="25" font-size="3.4" text-anchor="middle">Top view. One card at the first diamond from each corner, on the two long rails.</text>
  ${d}
  ${z}
  ${t}
</svg>`;
}

async function main() {
  const bits = await loadBits();
  const outDir = join(root, 'public', 'markers');
  mkdirSync(outDir, { recursive: true });
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  try {
    for (const paper of ['letter', 'a4']) {
      const html = sheetHtml(bits, paper);
      const page = await browser.newPage();
      await page.setContent(html);
      await page.pdf({
        path: join(outDir, `cue-vision-markers-${paper}.pdf`),
        format: paper === 'letter' ? 'Letter' : 'A4',
        printBackground: true,
        preferCSSPageSize: true,
      });
      await page.close();
      console.log(`wrote public/markers/cue-vision-markers-${paper}.pdf`);
    }
  } finally {
    await browser.close();
  }
}

await main();
