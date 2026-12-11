/**
 * Builds assets/tiles.svg, the sprite file of Tiny City, and tools/sprites/contact-sheet.svg (a grid of
 * all sprites for review). Development only; the page loads the generated SVG and nothing from this
 * directory.
 *
 *   node demo/tiny-city/tools/sprites/build-sprites.mjs
 *
 * All artwork is original (drawn for this demo from basic shapes) and released as CC0.
 *
 * tiles.svg holds one <symbol viewBox="0 0 64 64"> per sprite. The page draws one with
 * <svg viewBox="0 0 64 64"><use href="assets/tiles.svg#house"/></svg>; the name comes from the
 * catalogue's `sprite` attribute, so graphics are catalogue-driven and no CSS rule exists per type.
 *
 *   grass house shop factory park solar water   the buildings of the catalogue
 *   demolish inspect                            tool icons
 *   road-0 ... road-15                          road tiles, one per neighbour mask: N = 1, E = 2, S = 4, W = 8
 *                                               (the page appends the mask of the tile's road neighbours to
 *                                               the catalogue's road sprite name)
 */
import fs from 'node:fs';

const CELL = 64;
const COLS = 8;

// ---- palette (kept apart from the page's CSS tokens on purpose: this is artwork) --------------
const c = {
  grass: '#9bbd6b',
  grassDark: '#86a95a',
  grassLight: '#b3d17f',
  ink: '#33403f',
  shadow: 'rgba(40, 55, 40, 0.28)',
  wall: '#f6ead3',
  wallShade: '#e4d3b2',
  roof: '#c45a3b',
  roofShade: '#a2452c',
  glass: '#a9d3e3',
  glassDark: '#6fa7c0',
  wood: '#7a5638',
  asphalt: '#59626a',
  asphaltDark: '#4a5259',
  kerb: '#c9c4b4',
  lane: '#f0e9d2',
};

const grassBase = extra => `<rect width="64" height="64" fill="${c.grass}"/>` + extra;
const tufts = pts =>
  pts
    .map(
      ([x, y]) =>
        `<path d="M${x} ${y}l1.5-4 1.5 4M${x + 3} ${y}l1.5-5 1.5 5" stroke="${c.grassDark}" stroke-width="1.4" stroke-linecap="round" fill="none"/>`,
    )
    .join('');
const groundShadow = (cx, cy, rx, ry) =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${c.shadow}"/>`;

// ---- the sprites ----------------------------------------------------------------------------
const sprites = {};

sprites['grass'] = grassBase(
  tufts([
    [9, 15],
    [43, 51],
    [51, 19],
    [20, 42],
  ]) + '',
);

sprites['house'] = grassBase(
  groundShadow(34, 55, 23, 4.5) +
    // walls
    `<rect x="15" y="31" width="34" height="23" rx="1.5" fill="${c.wall}" stroke="${c.ink}" stroke-width="2"/>` +
    `<path d="M33 31h16v23H33z" fill="${c.wallShade}"/>` +
    // chimney
    `<rect x="39" y="12" width="6" height="12" fill="#8b5a44" stroke="${c.ink}" stroke-width="2"/>` +
    // roof
    `<path d="M9 33L32 11l23 22z" fill="${c.roof}" stroke="${c.ink}" stroke-width="2" stroke-linejoin="round"/>` +
    `<path d="M32 11l23 22H32z" fill="${c.roofShade}" stroke="${c.ink}" stroke-width="2" stroke-linejoin="round"/>` +
    // door, windows
    `<rect x="28" y="40" width="8" height="14" rx="1" fill="${c.wood}" stroke="${c.ink}" stroke-width="1.5"/>` +
    `<circle cx="34" cy="48" r="0.9" fill="#f1c862"/>` +
    `<rect x="18" y="37" width="7" height="7" fill="${c.glass}" stroke="${c.ink}" stroke-width="1.5"/>` +
    `<path d="M21.5 37v7M18 40.5h7" stroke="${c.ink}" stroke-width="1"/>` +
    `<rect x="40" y="37" width="6" height="7" fill="${c.glassDark}" stroke="${c.ink}" stroke-width="1.5"/>` +
    // a garden hedge
    `<path d="M16 57c4-3 8-3 12 0" stroke="#5f8a45" stroke-width="3" stroke-linecap="round" fill="none"/>`,
);

sprites['shop'] = grassBase(
  groundShadow(32, 56, 25, 4.5) +
    // building
    `<rect x="11" y="20" width="42" height="35" rx="2" fill="#f0c874" stroke="${c.ink}" stroke-width="2"/>` +
    `<rect x="11" y="20" width="42" height="7" fill="#b9583c" stroke="${c.ink}" stroke-width="2"/>` +
    // sign
    `<rect x="22" y="22" width="20" height="4" rx="1" fill="#fff4d6"/>` +
    // awning, alternating stripes with scalloped edge
    [0, 1, 2, 3, 4, 5]
      .map(
        i =>
          `<path d="M${11 + i * 7} 31h7v6a3.5 3.5 0 0 1-7 0z" fill="${i % 2 ? '#fff7e4' : '#d9503a'}" stroke="${c.ink}" stroke-width="1.4" stroke-linejoin="round"/>`,
      )
      .join('') +
    // window and door
    `<rect x="15" y="43" width="15" height="10" fill="${c.glass}" stroke="${c.ink}" stroke-width="1.6"/>` +
    `<path d="M19 53l5-10M24 53l5-10" stroke="#ffffff" stroke-opacity="0.55" stroke-width="1.6"/>` +
    `<rect x="36" y="42" width="12" height="13" rx="1" fill="${c.wood}" stroke="${c.ink}" stroke-width="1.6"/>` +
    `<rect x="38.5" y="44.5" width="7" height="5" fill="${c.glass}" stroke="${c.ink}" stroke-width="1"/>` +
    // crates
    `<rect x="48" y="52" width="6" height="5" fill="#c99a5b" stroke="${c.ink}" stroke-width="1.2"/>`,
);

sprites['factory'] = grassBase(
  groundShadow(32, 57, 27, 4.5) +
    // smoke
    `<circle cx="47" cy="9" r="3.4" fill="#e9eaea" opacity="0.9"/><circle cx="52" cy="5" r="2.6" fill="#f4f4f4" opacity="0.85"/>` +
    // stacks
    `<rect x="42" y="12" width="7" height="22" fill="#a1523f" stroke="${c.ink}" stroke-width="2"/>` +
    `<rect x="41" y="10.5" width="9" height="3.5" fill="#6d3a2d" stroke="${c.ink}" stroke-width="1.6"/>` +
    `<rect x="30" y="18" width="6" height="16" fill="#a1523f" stroke="${c.ink}" stroke-width="2"/>` +
    // body
    `<path d="M7 56V32l11-7v7l11-7v7l11-7v7l11-7v7l3 0v24z" fill="#8e9aa3" stroke="${c.ink}" stroke-width="2" stroke-linejoin="round"/>` +
    // sawtooth roof shading
    `<path d="M7 32l11-7v7zM18 32l11-7v7zM29 32l11-7v7zM40 32l11-7v7z" fill="#68757f"/>` +
    // lit windows
    [0, 1, 2, 3]
      .map(
        i =>
          `<rect x="${11 + i * 11}" y="38" width="7" height="6" fill="#f1cf6f" stroke="${c.ink}" stroke-width="1.3"/>`,
      )
      .join('') +
    // loading door
    `<rect x="25" y="46" width="14" height="10" fill="#566069" stroke="${c.ink}" stroke-width="1.6"/>` +
    `<path d="M25 49h14M25 52h14" stroke="#7d8892" stroke-width="1.2"/>`,
);

sprites['park'] = grassBase(
  // path
  `<path d="M-2 47C12 49 20 38 33 40s20 12 35 8" stroke="#e5d9b8" stroke-width="7" fill="none"/>` +
    `<path d="M-2 47C12 49 20 38 33 40s20 12 35 8" stroke="#d3c59f" stroke-width="7" fill="none" stroke-dasharray="1 5" opacity="0.7"/>` +
    // trees
    groundShadow(21, 29, 13, 3.4) +
    `<rect x="19.5" y="22" width="3" height="9" fill="${c.wood}"/>` +
    `<circle cx="21" cy="17" r="12" fill="#4f8a47" stroke="${c.ink}" stroke-width="2"/>` +
    `<circle cx="17" cy="13.5" r="5" fill="#68a35a"/>` +
    groundShadow(46, 33, 11, 3) +
    `<rect x="44.5" y="27" width="3" height="8" fill="${c.wood}"/>` +
    `<circle cx="46" cy="22" r="10" fill="#5c9a4f" stroke="${c.ink}" stroke-width="2"/>` +
    `<circle cx="42.5" cy="19" r="4" fill="#78b068"/>` +
    // bench
    `<rect x="9" y="52" width="14" height="3.2" rx="1" fill="${c.wood}" stroke="${c.ink}" stroke-width="1.3"/>` +
    `<path d="M11 55v3M21 55v3" stroke="${c.ink}" stroke-width="1.4"/>` +
    // flowers
    `<circle cx="52" cy="53" r="1.7" fill="#f08aa1"/><circle cx="56" cy="56" r="1.7" fill="#f7e17c"/><circle cx="49" cy="57" r="1.7" fill="#fff"/>`,
);

sprites['solar'] = grassBase(
  `<rect x="5" y="7" width="54" height="50" rx="3" fill="#d6cfb9" stroke="${c.ink}" stroke-width="1.5" opacity="0.9"/>` +
    // two rows of tilted panels
    [0, 1]
      .map(r =>
        [0, 1]
          .map(k => {
            const x = 9 + k * 25;
            const y = 11 + r * 24;
            return (
              `<g transform="translate(${x} ${y})">` +
              `<path d="M3 0h19l3 19H0z" fill="url(#panel)" stroke="${c.ink}" stroke-width="1.8" stroke-linejoin="round"/>` +
              `<path d="M8.5 0L7 19M14 0l0 19M19.5 0L21 19M1.5 9.5h22" stroke="#cfe6f4" stroke-opacity="0.65" stroke-width="0.9"/>` +
              `<path d="M0 19h25v3H0z" fill="#8a95a0" stroke="${c.ink}" stroke-width="1.4"/>` +
              `</g>`
            );
          })
          .join(''),
      )
      .join('') +
    // sun glint
    `<path d="M52 4v6M49 7h6" stroke="#fff4b3" stroke-width="1.6" stroke-linecap="round"/>`,
);

sprites['water'] = grassBase(
  groundShadow(34, 58, 22, 4) +
    // legs and brace
    `<path d="M20 36L17 58M44 36l3 22M32 36v22" stroke="${c.ink}" stroke-width="3" stroke-linecap="round"/>` +
    `<path d="M18 50h28M19 44h26" stroke="${c.ink}" stroke-width="1.6"/>` +
    // tank
    `<rect x="14" y="14" width="36" height="24" rx="3" fill="#74a8cf" stroke="${c.ink}" stroke-width="2"/>` +
    `<path d="M32 14h15a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H32z" fill="#5d92bb"/>` +
    `<path d="M14 21h36M14 31h36" stroke="${c.ink}" stroke-opacity="0.45" stroke-width="1.4"/>` +
    // roof
    `<path d="M11 15L32 3l21 12z" fill="#bf5a3e" stroke="${c.ink}" stroke-width="2" stroke-linejoin="round"/>` +
    `<path d="M32 3l21 12H32z" fill="#9e4630" stroke="${c.ink}" stroke-width="2" stroke-linejoin="round"/>` +
    // drop emblem
    `<path d="M32 21c3.5 4.4 5.2 6.8 5.2 9a5.2 5.2 0 0 1-10.4 0c0-2.2 1.7-4.6 5.2-9z" fill="#e8f4fb" stroke="${c.ink}" stroke-width="1.4"/>`,
);

// tool icons share the sheet: demolish (hazard stripes with a hammer cross) and inspect (magnifier)
sprites['demolish'] =
  `<rect width="64" height="64" fill="#f2c14e"/>` +
  `<path d="M-8 20L20-8h12L-8 32zM-8 44L44-8h12L-8 56zM8 72L72 8v12L20 72zM36 72l36-36v12L48 72z" fill="${c.ink}"/>` +
  `<circle cx="32" cy="32" r="19" fill="#fff6dc" stroke="${c.ink}" stroke-width="3"/>` +
  `<path d="M22 22l20 20M42 22L22 42" stroke="#b9381f" stroke-width="6" stroke-linecap="round"/>`;
sprites['inspect'] =
  `<rect width="64" height="64" fill="#e3edf2"/>` +
  `<circle cx="27" cy="27" r="14" fill="#d6ecf6" stroke="${c.ink}" stroke-width="4"/>` +
  `<path d="M19 24a9 9 0 0 1 8-6" stroke="#ffffff" stroke-width="3" stroke-linecap="round" fill="none"/>` +
  `<path d="M38 38l15 15" stroke="${c.ink}" stroke-width="7" stroke-linecap="round"/>`;

// roads: the centre is always drawn, an arm to every neighbour flagged in the mask, to the cell edge
const roadWidth = 26;
const a = (64 - roadWidth) / 2; // 19
const b = a + roadWidth; // 45
function road(mask) {
  const arms = [
    [1, `M${a} 0H${b}V${a}H${a}z`, `M32 0V${a}`], // north
    [2, `M${b} ${a}H64V${b}H${b}z`, `M${b} 32H64`], // east
    [4, `M${a} ${b}H${b}V64H${a}z`, `M32 ${b}V64`], // south
    [8, `M0 ${a}H${a}V${b}H0z`, `M0 32H${a}`], // west
  ];
  const on = arms.filter(([bit]) => mask & bit);
  const centre = `<rect x="${a}" y="${a}" width="${roadWidth}" height="${roadWidth}" fill="${c.asphalt}"/>`;
  // a lone tile gets a rounded, fully kerbed block so it does not look like a hole in the grass
  const cap =
    on.length === 0
      ? `<rect x="${a}" y="${a}" width="${roadWidth}" height="${roadWidth}" rx="6" fill="${c.asphalt}" stroke="${c.kerb}" stroke-width="2.4"/>`
      : centre;
  // kerbs: lines along the sides that have no arm
  const kerbSides = [
    [1, `M${a} ${a}H${b}`],
    [2, `M${b} ${a}V${b}`],
    [4, `M${a} ${b}H${b}`],
    [8, `M${a} ${a}V${b}`],
  ]
    .filter(([bit]) => !(mask & bit))
    .map(
      ([, d]) => `<path d="${d}" stroke="${c.kerb}" stroke-width="2.4" stroke-linecap="square"/>`,
    )
    .join('');
  // arm kerbs run along the two edges of every arm
  const armKerbs = [
    [1, `M${a} 0V${a}M${b} 0V${a}`],
    [2, `M${b} ${a}H64M${b} ${b}H64`],
    [4, `M${a} ${b}V64M${b} ${b}V64`],
    [8, `M0 ${a}H${a}M0 ${b}H${a}`],
  ]
    .filter(([bit]) => mask & bit)
    .map(([, d]) => `<path d="${d}" stroke="${c.kerb}" stroke-width="2.4"/>`)
    .join('');
  const lane = on
    .map(([, , d]) => `<path d="${d}" stroke="${c.lane}" stroke-width="2" stroke-dasharray="5 4"/>`)
    .join('');
  return (
    grassBase('') +
    on.map(([, d]) => `<path d="${d}" fill="${c.asphalt}"/>`).join('') +
    cap +
    (on.length === 0 ? '' : kerbSides) +
    armKerbs +
    lane
  );
}
for (let m = 0; m < 16; m++) sprites[`road-${m}`] = road(m);

// ---- assemble -----------------------------------------------------------------------------------
const defs = `<defs>
<linearGradient id="panel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4d8bc4"/><stop offset="1" stop-color="#274e86"/></linearGradient>
</defs>`;
const note =
  'Tiny City sprites: original artwork, CC0. Generated by tools/sprites/build-sprites.mjs; do not edit by hand.';
const entries = Object.entries(sprites);

// buildings are drawn with a 4-unit margin of grass that the page crops, so they read larger on the map
const zoomed = new Set(['house', 'shop', 'factory', 'park', 'solar', 'water']);
const symbols = entries
  .map(
    ([name, body]) =>
      `<symbol id="${name}" viewBox="${zoomed.has(name) ? '4 4 56 56' : `0 0 ${CELL} ${CELL}`}">${body}</symbol>`,
  )
  .join('\n');
const file = `<svg xmlns="http://www.w3.org/2000/svg">\n<!-- ${note} -->\n${defs}\n${symbols}\n</svg>\n`;
fs.writeFileSync(new URL('../../assets/tiles.svg', import.meta.url), file);

const rows = Math.ceil(entries.length / COLS);
const cells = entries
  .map(([name, body], i) => {
    const x = (i % COLS) * CELL;
    const y = Math.floor(i / COLS) * CELL;
    return `<svg x="${x}" y="${y}" width="${CELL}" height="${CELL}" viewBox="0 0 ${CELL} ${CELL}" overflow="hidden"><title>${name}</title>${body}</svg>`;
  })
  .join('\n');
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${COLS * CELL} ${rows * CELL}" width="${COLS * CELL * 2}" height="${rows * CELL * 2}">\n<!-- ${note} -->\n${defs}\n${cells}\n</svg>\n`;
fs.writeFileSync(new URL('contact-sheet.svg', import.meta.url), sheet);
console.log(
  `wrote assets/tiles.svg (${file.length} bytes) and tools/sprites/contact-sheet.svg: ${entries.length} sprites`,
);
