// DO NOT EDIT. Written by scripts/build.js from the files in src/.
// PFI rules engine version 1.1.0. Part rules from Order Builder page version 1798489887-9717, published Dec 28, 2026.
// Load it with a script tag, then use PFIRules.PFI, PFIRules.pocket and the rest.
var PFIRules = (() => {
'use strict';

// ---------- src/parts.js ----------
const { PFI } = (() => {
// DO NOT EDIT. Written by scripts/copy-block.js from order-builder/pfi-block.js.
// PFI rule block from Order Builder page version 1798489887-9717, published Dec 28, 2026.
// A part rule is changed in the Order Builder, then copied here again with: npm run copy
// PFI engine: parse part numbers, build cut lists and hardware from the Rule Sheet v1.
const PFI = (() => {
  const MAX_DEPTH = 60;   // was 48. A 60" pocket follows the same rules (Wyatt, Dec 14).
  const bpj = d => Math.floor(d / 4);               // bolts per joint / corner, odd depths round down
  // Shipped 1¼" bolts per corner or joint use the old calculator counts (Wyatt, Nov 2): depth ÷ 4 rounded up, never fewer than 2,
  // plus 1 when deeper than 12". 2 at 6" and 8", 3 at 10" and 12", 5 at 16", 6 at 18", 7 at 24". In-plant bolts and Tapcons still use bpj.
  const shipBolts = d => Math.max(2, Math.ceil(d / 4)) + (d > 12 ? 1 : 0);
  const validDepth = d => Number.isFinite(d) && d >= 4 && d <= MAX_DEPTH;
  const NO_EAR = ['extender', 'straight', 'return'];
  // Pieces per 36X12, or per ripped strip, by cell count: 1-cell 3, 2-cell 2, 3-cell 1 (+1 leftover cell), longer 1.
  const cellsOf = L => Math.ceil(L / 6), perOf = L => { const c = cellsOf(L); return c === 1 ? 3 : c === 2 ? 2 : 1; };

  const STRAIGHT = {
    '1Q': { sides: 1, corners: 0, open: 2, name: 'One side' },
    '2Q': { sides: 2, corners: 1, open: 2, name: 'Two sides' },
    '3Q': { sides: 3, corners: 2, open: 2, name: 'Three sides' },
    'SQ': { sides: 4, corners: 4, open: 0, name: 'Closed square' },
  };
  const ROUND = {
    full:    { pieces: 4, rrJoints: 4, open: 0, name: 'Full round', takesExt: false },
    half:    { pieces: 2, rrJoints: 1, open: 2, name: 'Half round', takesExt: true },
    three:   { pieces: 3, rrJoints: 2, open: 2, name: 'Three-sided round', takesExt: true },
    quarter: { pieces: 1, rrJoints: 0, open: 2, name: 'Quarter round', takesExt: true },
    race:    { pieces: 4, rrJoints: 2, open: 0, name: 'Racetrack', takesExt: true, straights: true },
    // BT: four round corners with straights between them, e.g. 3218BT3012 = two 18" and two 30" straights (Wyatt's diagram IMG_1874)
    bt:      { pieces: 4, rrJoints: 0, open: 0, name: 'Bath tub (BT)', takesExt: true, straights: true },
    // HBT: half of a BT against a wall, e.g. 326HBT1812 = 6" legs to the wall, 18" straight between the rounds (IMG_1875)
    hbt:     { pieces: 2, rrJoints: 0, open: 2, name: 'Half bath tub (HBT)', takesExt: true, straights: true },
  };

  // Split trailing digits into extender length + depth (e.g. 1812 -> 18 / 12).
  function splitExtDepth(digits) {
    if (digits.includes('.')) { const d = parseFloat(digits); return validDepth(d) ? { depth: d, ext: null } : null; }   // 32HR15.5; a decimal depth WITH extenders needs the Ext. box
    const whole = parseInt(digits, 10);
    if (validDepth(whole)) return { depth: whole, ext: null };
    for (const n of [2, 1]) {
      if (digits.length <= n) continue;
      const depth = parseInt(digits.slice(-n), 10), ext = parseInt(digits.slice(0, -n), 10);
      if (validDepth(depth) && ext >= 6) return { depth, ext };
    }
    return null;
  }

  // Second length + depth on a two-length 2Q/3Q: 7222 -> 72 / 22, 608 -> 60 / 8 (a depth never starts with 0).
  function splitLenDepth(digits) {
    if (digits.includes('.')) return null;
    for (const n of [2, 1]) {
      if (digits.length <= n) continue;
      const ds = digits.slice(-n); if (ds[0] === '0') continue;
      const depth = parseInt(ds, 10), len2 = parseInt(digits.slice(0, -n), 10);
      if (validDepth(depth) && len2 >= 6 && len2 <= 999) return { depth, len2 };
    }
    return null;
  }
  // Side lengths in build order. 3Q: leg, back, leg.
  const sideLens = p => p.shape === 'SQ' ? [p.length, p.length2 || p.length, p.length, p.length2 || p.length] : p.shape === '1Q' ? [p.length]
    : p.shape === '2Q' ? [p.length, p.length2 || p.length] : [p.length, p.length2 || p.length, p.length];

  // Loose pieces and hardware sold on their own (Wyatt, Nov 9): one line each, priced from cost like any part.
  // Written with spaces and symbols or without: "36X12 PC", "#14 SCREW", "SME 545". A plain 36X12 is still a one-side form.
  const LOOSE = [
    { k: 'p36', keys: ['36X12PC', '36X12PIECE', '36X12PANEL', 'PC36X12'], name: 'One 36X12 piece', so: 'PFI INDIVIDUAL PIECE 36X12', blank: { src: '36', len: 36, h: 12 } },
    { k: 'p32', keys: ['32R12PC', '32R12PIECE', '32RPC', 'ROUNDPC', 'ROUNDPIECE', 'PC32R12'], name: 'One 32R12 round piece', so: '32R12 ARCLINE ROUND PIECE', blank: { src: '32R', len: 32, h: 12 } },
    { k: 'h36', keys: ['36X8PC', '36X8PIECE'], name: 'One 36X8 piece (a saved half, or a 36X12 ripped to 8")', so: 'PFI INDIVIDUAL PIECE 36X8', blank: { src: '36', len: 36, h: 8 } },
    { k: 'h32', keys: ['32X8PC', '32X8PIECE', '32R8PC'], name: 'One 32X8 round piece (a saved half, or a 32R12 ripped to 8")', so: '32X8 ARCLINE ROUND PIECE', blank: { src: '32R', len: 32, h: 8 } },
    { k: 'llb', keys: ['LLB', 'LLBS', 'LOCKINGLIFTBRACKET'], name: 'Locking Lift Bracket (LLB)', so: 'LOCKING LIFT BRACKET (LLB)', hw: 'llb' },
    { k: 'tap', keys: ['TAPCON', 'TAPCONS'], name: 'Tapcon, 3/16" x 1-3/4"', so: 'TAPCON 3/16" X 1-3/4"', hw: 'tapcons' },
    { k: 's14', keys: ['14SCREW', '14SCREWS', '1410SCREW', 'SCREW', 'SCREWS'], name: '#14-10 x 3/4" self-tapping screw', so: '#14-10 X 3/4" SELF-TAPPING SCREW', hw: 's14' },
    { k: 'bolt', keys: ['BOLT', 'BOLTS', '114BOLT', '114BOLTS'], name: '1/4-20 x 1-1/4" bolt', so: '1/4-20 X 1-1/4" BOLT', hw: 'bolts' },
    { k: 'nut', keys: ['NUT', 'NUTS'], name: '1/4-20 serrated flange nut', so: '1/4-20 SERRATED FLANGE NUT', hw: 'nuts' },
    { k: 'l4', keys: ['4LSME', '4L', '4LBRACKET'], name: '4L SME bracket', so: '4L SME BRACKET', hw: 'l4' },
    { k: 'r4', keys: ['4RSME', '4R', '4RBRACKET'], name: '4R SME bracket', so: '4R SME BRACKET', hw: 'r4' },
    { k: 's545', keys: ['SME545', '545SME'], name: 'SME 545 home plate bracket (45°)', so: 'SME 545 BRACKET (45°)', hw: 's545' },
    { k: 's590', keys: ['SME590', '590SME'], name: 'SME 590 home plate bracket (90°)', so: 'SME 590 BRACKET (90°)', hw: 's590' },
  ];
  const LOOSE_BY = {}; for (const it of LOOSE) for (const key of it.keys) LOOSE_BY[key] = it;
  // What to type for each loose item, for the part-number suggestions.
  const LOOSE_CODES = [['36X12 PC', 'p36'], ['32R12 PC', 'p32'], ['36X8 PC', 'h36'], ['32X8 PC', 'h32'], ['LLB', 'llb'], ['TAPCON', 'tap'], ['#14 SCREW', 's14'], ['BOLT', 'bolt'], ['NUT', 'nut'], ['4L SME', 'l4'], ['4R SME', 'r4'], ['SME 545', 's545'], ['SME 590', 's590']]
    .map(([code, k]) => ({ code, name: LOOSE.find(x => x.k === k).name }));

  function parse(raw, extBox, straightOnly) {
    const code = String(raw || '').toUpperCase().replace(/\s+/g, '').replace('¼', '1/4');
    if (!code) return { error: 'Enter a part number' };
    const li = LOOSE_BY[code.replace(/[^A-Z0-9]/g, '')];
    if (li && !straightOnly) return { type: 'loose', code, item: li.k, name: li.name, so: li.so, sides: 0, corners: 0, open: 0, depth: 0 };
    const extTyped = extBox === '' || extBox == null ? null : Number(extBox);
    if (extTyped != null && !(extTyped > 0)) return { error: 'Extender length must be a number of inches' };
    let m;
    // Home plates (Wyatt, Nov 2): 2418HP16 = two 24" sides and two 18" returns, 16" deep. The sides meet at the top point;
    // each return runs from its side to the wall. Each piece is cut from 36X12 stock like any other side.
    if ((m = code.match(/^(\d+)HP(\d+(?:\.\d+)?)$/))) {
      if (m[1].length !== 4 && m[1].length !== 6) return { error: `Can't tell the side and return lengths in ${code}. Write side length, return length, HP, depth, e.g. 2418HP16.` };
      const h2 = m[1].length / 2, a = parseInt(m[1].slice(0, h2), 10), r = parseInt(m[1].slice(h2), 10), depth = parseFloat(m[2]);
      if (!(a >= 6 && r >= 6)) return { error: 'Home plate sides and returns must be at least 6" long' };
      if (!validDepth(depth)) return { error: `Depth ${depth}" is outside 4–${MAX_DEPTH}"` };
      return { type: 'hp', code, length: a, ret: r, depth, sides: 4, corners: 1, open: 2, name: 'Home plate' };
    }
    // Rounds (32" diameter). 322Q is NOT one of them (Wyatt, Dec 28): it reads as two straight 32" sides, and a half round is
    // written 32HR. 321Q and 323Q are still the quarter and 3/4 round.
    const roundForms = [
      [/^32(?:R|FR|SQ)(\d+(?:\.\d+)?)$/, 'full'],
      [/^32HR(\d+(?:\.\d+)?)$/, 'half'],
      [/^323Q(\d+(?:\.\d+)?)$/, 'three'],
      [/^321Q(\d+(?:\.\d+)?)$/, 'quarter'],
      [/^321\/4R(\d+(?:\.\d+)?)$/, 'quarter'],
      [/^32RT(\d+(?:\.\d+)?)$/, 'race'],
    ];
    // BT / HBT carry a first straight length between 32 and the letters: 32<A>BT<B><depth>, 32<legs>HBT<middle><depth>
    if (!straightOnly && (m = code.match(/^32(\d+)(H?BT)(\d+(?:\.\d+)?)$/))) {
      const kind = m[2] === 'BT' ? 'bt' : 'hbt', R = ROUND[kind], first = parseInt(m[1], 10);
      const s = extTyped != null ? { depth: parseFloat(m[3]), ext: extTyped } : splitExtDepth(m[3]);
      if (!s || !s.ext) return { error: `Can't read the ${kind === 'bt' ? 'second straight' : 'middle straight'} and depth in ${code}. Example: ${kind === 'bt' ? '3218BT3012' : '326HBT1812'}` };
      if (!(first >= 6)) return { error: `${kind === 'bt' ? 'Straights' : 'Legs'} must be at least 6" long` };
      if (!validDepth(s.depth)) return { error: `Depth ${s.depth}" is outside 4–${MAX_DEPTH}"` };
      return { type: 'round', kind, code, ...R, depth: s.depth, ext: s.ext, [kind === 'bt' ? 'a' : 'legs']: first, diameter: 32 };
    }
    // Half round with two extender lengths (Wyatt, Nov 12): 32, left extender, HR, right extender, depth, the same order as every
    // other two-length code. 3212HR612 = 12" left, 6" right, 12" deep, left and right as you face the wall from the slab.
    // The same length both sides is the plain half round (32HR612).
    if (!straightOnly && (m = code.match(/^32(\d+)HR(\d+(?:\.\d+)?)$/))) {
      const left = parseInt(m[1], 10);
      const s = extTyped != null ? { depth: parseFloat(m[2]), ext: extTyped } : splitExtDepth(m[2]);
      if (!s || !s.ext) {
        if (m[2].includes('.')) return { error: `With a decimal depth, write the left extender in the code and the right one in the Ext. box, e.g. 32${left}HR${m[2]} with Ext. 6.` };
        const two = m[1].length === 4 ? `32${parseInt(m[1].slice(0, 2), 10)}HR${parseInt(m[1].slice(2), 10)}${m[2]}` : '3212HR612';
        return { error: `Can't read ${code}. A half round with two extenders is 32, left extender, HR, right extender, depth, e.g. ${two}.` };
      }
      if (!(left >= 6 && s.ext >= 6)) return { error: 'Extenders must be at least 6" long' };
      if (!validDepth(s.depth)) return { error: `Depth ${s.depth}" is outside 4–${MAX_DEPTH}"` };
      const r = { type: 'round', kind: 'half', code, ...ROUND.half, depth: s.depth, ext: s.ext, diameter: 32 };
      if (left !== s.ext) r.extL = left;
      return r;
    }
    for (const [re, kind] of roundForms) {
      if (straightOnly || !(m = code.match(re))) continue;
      const R = ROUND[kind];
      let depth, ext = null;
      if (!R.takesExt) { depth = parseFloat(m[1]); }
      else {
        const s = extTyped != null ? { depth: parseFloat(m[1]), ext: extTyped } : splitExtDepth(m[1]);
        if (!s) return { error: `Can't read the depth in ${code}` };
        depth = s.depth; ext = s.ext;
        if (extTyped != null && s.ext == null) ext = extTyped;
      }
      if (!validDepth(depth)) return { error: `Depth ${depth}" is outside 4–${MAX_DEPTH}"` };
      if (R.straights && !ext) return { error: 'Racetrack needs a straight-side length' };
      return { type: 'round', kind, code, ...R, depth, ext, diameter: 32 };
    }
    // Feet-and-inches lengths, e.g. 4'-8"2Q6 or 2'-8"2Q12 (rounded up to the next whole inch)
    if ((m = code.match(/^(\d+)'-?(\d+(?:\.\d+)?)?(?:"|'')?([123]Q|SQ|X)(\d+(?:\.\d+)?)$/))) {
      const inches = Math.ceil(parseInt(m[1], 10) * 12 + (m[2] ? parseFloat(m[2]) : 0));
      return parse(m[3] === 'X' ? `${inches}X${m[4]}` : `${inches}${m[3]}${m[4]}`, extBox, true);
    }
    // Straights: 421Q16, 36SQ12, or a single side 42X16
    if ((m = code.match(/^(\d+?)([123]Q|SQ)(\d+(?:\.\d+)?)$/)) || (m = code.match(/^(\d+)X(\d+(?:\.\d+)?)$/))) {
      const length = parseInt(m[1], 10);
      const shape = m.length === 4 ? m[2] : '1Q';
      let depth = parseFloat(m.length === 4 ? m[3] : m[2]), length2 = null;
      if (!(length >= 6)) return { error: 'Length must be at least 6"' };
      if (length > 999) return { error: `Can't read ${code}: that would be one ${length}" side. For two lengths, write legs, shape, back, depth, e.g. 663Q9318.` };
      // Two lengths (Wyatt, Oct 26): first length, shape, second length, depth.
      // 662Q6018 = a 66" and a 60" side; 1023Q7222 = two 102" legs and a 72" back, 22" deep.
      // A two-length SQ is a rectangle: 54SQ3612 = two 54" and two 36" sides, 12" deep (Wyatt, Oct 29).
      if (!validDepth(depth) && (shape === '2Q' || shape === '3Q' || shape === 'SQ')) { const s = splitLenDepth(m[3]); if (s) { depth = s.depth; length2 = s.len2; } }
      for (const L of shape === 'SQ' ? [length, length2].filter(Boolean) : []) if (L % 6) return { error: `${L}" isn't a multiple of 6". A closed square bolts at every corner, so its sides must be whole cells.` };
      if (!validDepth(depth)) return { error: `Depth ${depth}" is outside 4–${MAX_DEPTH}"` };
      const r = { type: 'straight', code, length, depth, shape, ...STRAIGHT[shape] };
      if (shape === '2Q' && length === 32) r.tip = 'For a half round, write 32HR';
      if (length2 && length2 !== length) {
        r.length2 = length2;
        if (shape === '3Q' && length2 % 6) r.warn = `The ${length2}" back isn't whole cells and bolts at both corners. Check with the shop how it's built before cutting.`;
      }
      return r;
    }
    return { error: `Can't read ${code}. Examples: 42SQ16, 362Q12, 2418HP16, 32R12, 32HR1812` };
  }

  // Depth layers top to bottom. Top is a full 12 (or the whole depth when 12 or less).
  function layers(D) {
    if (D <= 12) return [{ role: 'top', h: D }];
    const R = D - 12; const out = [{ role: 'top', h: 12 }];
    if (R <= 12) { out.push({ role: 'bottom', h: R }); return out; }
    // One 12" part, then 8" extensions, whenever what's left under the top divides evenly by 8" (Wyatt, Dec 14):
    // 28" = 12 + 8 + 8, 36" = 12 + three 8s, 44" = 12 + four, 52" = 12 + five, 60" = 12 + six. Other depths keep the rule below.
    if (R % 8 === 0) { for (let i = R / 8; i > 1; i--) out.push({ role: 'middle', h: 8 }); out.push({ role: 'bottom', h: 8 }); return out; }
    let mid = 4 * Math.ceil((R - 12) / 4);       // middles in 4" steps, bottom takes the rest (up to 12")
    const b = Math.round((R - mid) * 100) / 100;
    while (mid >= 8) { out.push({ role: 'middle', h: 8 }); mid -= 8; }
    if (mid === 4) out.push({ role: 'middle', h: 4 });
    out.push({ role: 'bottom', h: b });
    return out;
  }

  // Length pieces for one straight run of length L.
  function lengthPieces(L) {
    if (L <= 36) return { pieces: [{ len: L, kind: L === 36 ? 'full' : 'cutdown' }], earJoints: 0, odd: L % 6 !== 0 };
    const n = Math.floor(L / 36), r = L - n * 36;
    const pieces = Array.from({ length: n }, () => ({ len: 36, kind: 'full' }));
    if (r) pieces.push({ len: r, kind: 'addon' });
    return { pieces, earJoints: n - 1, odd: r % 6 !== 0 };
  }

  // LLB per side: 1 at 36X12 or smaller, 2 for anything bigger, 3 from 48" long plus 1 more per full 12" over 48"
  const llbPerSide = (L, D) => L >= 48 ? 3 + Math.floor((L - 48) / 12) : (L <= 36 && D <= 12) ? 1 : 2;

  // In-plant bolts for one straight run: length joints across every layer + depth seams.
  function inPlantForRun(L, D) {
    const lp = lengthPieces(L), ly = layers(D);
    const joints = lp.pieces.length - 1;
    const perJoint = ly.reduce((s, l) => s + bpj(l.h), 0);
    let seams = 0;
    for (const p of lp.pieces) for (const l of ly) if (l.role !== 'top') seams += Math.floor(Math.floor(p.len / 6) / 2);
    return joints * perJoint + seams;
  }

  // Everything for ONE unit of a parsed line.
  function unit(p) {
    if (p.type === 'loose') {
      const it = LOOSE.find(x => x.k === p.item), hw0 = { bolts: 0, nuts: 0, llb: 0, screws: 0, tapcons: 0, l4: 0, r4: 0, s14: 0, s545: 0, s590: 0 };
      if (it.hw) hw0[it.hw] = 1;
      const blanks = it.blank ? [{ src: it.blank.src, len: it.blank.len, layer: { role: 'top', h: it.blank.h }, role: 'loose' }] : [];
      return { layers: [], blanks, ear: [], runs: [], hw: hw0, inPlant: 0, roundSeamUnknown: false, notes: [], rr: 0, rs: 0, loose: true };
    }
    const ly = layers(p.depth);
    const blanks = [];  // {src:'36'|'cutdown'|'addon'|'32R', len, layer}
    const ear = [];     // ear cuts
    const runs = [];    // straight runs {L, role}
    const notes = [];
    let inPlant = 0, roundSeamUnknown = false, rrOut = 0, rsOut = 0;
    const hw = { bolts: 0, nuts: 0, llb: 0, screws: 0, tapcons: 0, l4: 0, r4: 0, s14: 0, s545: 0, s590: 0 };
    // asAddon: a run shorter than 36" is cut like an add-on (cells pooled across the order: 3 single cells, 2 two-cell, 1 longer per 36X12)
    // ab: the two sides of a 2Q are an A and a B (Wyatt, Dec 28). A is measured from the ear side and keeps the ear. B is measured
    // from the non-ear side and keeps that end, so A's ear bolts to B's non-ear end at the point and both cut ends go to the wall.
    // Every 2Q side under 36" is cut this way. On a side over 36", A's 36 keeps its ear (at the point) with the cut piece on its
    // non-ear end; B's 36 has its non-ear end at the point, so its ear is cut off and the cut piece bolts there. 3Q legs: not yet.
    const addRun = (L, role, earBothEnds, freeEnd, asAddon, ab) => {
      runs.push(ab ? { L, role, ab } : { L, role });
      const lp = lengthPieces(L);
      // Short pieces with no ear (extenders, straights between rounds, home plate returns) are cells, pooled across the order
      // like add-ons: 3 × 6", 2 × 12", 1 × 18" per 36X12 (Wyatt's cut sheet, Nov 3). Short corner sides keep their ear: 1 per 36X12.
      if (L < 36 && (asAddon || NO_EAR.includes(role))) lp.pieces = [{ len: L, kind: 'addon' }];
      if (lp.odd) notes.push(freeEnd ? (role === 'extender' ? `${L}" extenders are a custom length: cut the wall end to exact length and use 4L SME brackets at the wall.` : `${L}" sides are a custom length: cut the wall end to exact length. The 4L/4R wall brackets hold it.`) : `${L}" ${role === 'straight' ? 'straights between round pieces' : 'pieces'}: cut to exact length.`);
      for (const pc of lp.pieces) for (const l of ly) blanks.push({ src: pc.kind === 'full' ? '36' : pc.kind, len: pc.len, layer: l, role, ...(ab && pc.kind === 'cutdown' ? { ab } : {}) });
      for (let j = 0; j < lp.earJoints; j++) for (const l of ly) ear.push({ why: '36-to-36 joint', layer: l });
      if (ab === 'B' && lp.pieces.some(pc => pc.kind === 'addon')) for (const l of ly) ear.push({ why: '2Q side B', layer: l });

      inPlant += inPlantForRun(L, p.depth);
      hw.llb += llbPerSide(L, p.depth);
    };
    // 4L brackets at each custom-length wall end: 2 for the 12" top, then 1 for a 4" depth piece or 2 for a bigger one (16" = 3, 18" = 4, 24" = 4)
    const l4PerEnd = ly.reduce((s, l) => s + (l.role === 'top' ? 2 : l.h <= 4 ? 1 : 2), 0);
    let customEnds = 0;
    // A straight that bolts to a round loses its front ear. A cut-down piece has the extra cut off its ear end, so its ear goes with the scrap.
    const roundEar = L => { if (L >= 36) for (const l of ly) ear.push({ why: 'straight to round', layer: l }); };
    if (p.type === 'hp') {
      // Home plate hardware (Wyatt, Nov 2). Bolts, nuts and LLB scale like a 2Q of the same depth: two sides, one corner at the
      // top point. Each side joins its return with SME 545 brackets and each return fastens to the wall with SME 590 brackets:
      // 1 per connection under 12" deep, 2 from 12" up to 18", 3 over 18". Each 545 takes 8 #14 screws; each 590 takes
      // 4 #14 screws and 4 Tapcons. Brackets join at any length, so no piece has to land on a cell line.
      for (const L of [p.length, p.length]) addRun(L, 'side', false, true);
      for (const L of [p.ret, p.ret]) addRun(L, 'return', false, true);
      // Returns join with SME brackets, not an ear (Wyatt, Nov 3): a full 36 in a return has its ear cut off, and a cut-down return loses it with the scrap.
      for (const L of [p.ret, p.ret]) if (L >= 36) for (const l of ly) ear.push({ why: 'home plate return', layer: l });
      notes.length = 0;
      const odd = [...new Set([p.length, p.ret].filter(L => L % 6))];
      if (odd.length) notes.push(`${odd.map(L => `${L}"`).join(' and ')} pieces aren't whole cells: cut them to exact length. The SME brackets don't need a cell line.`);
      const per = p.depth < 12 ? 1 : p.depth <= 18 ? 2 : 3;
      hw.bolts = shipBolts(p.depth); hw.nuts = hw.bolts;
      hw.llb = 2 * llbPerSide(p.length, p.depth); hw.screws = hw.llb;
      hw.s545 = 2 * per; hw.s590 = 2 * per;
      hw.s14 = 8 * hw.s545 + 4 * hw.s590;
      hw.tapcons = hw.llb + 4 * hw.s590;
      return { layers: ly, blanks, ear, runs, hw, inPlant, roundSeamUnknown, notes, rr: 0, rs: 0, perConn: per };
    }
    if (p.type === 'straight') {
      const lens = sideLens(p);
      lens.forEach((L, i) => addRun(L, 'side', false, p.shape !== 'SQ' && !(p.length2 && p.shape === '3Q' && i === 1), false, p.shape === '2Q' ? 'AB'[i] : ''));
      if (p.shape === '2Q' && lens.some(L => L % 36)) {
        const say = (L, ab) => L < 36 ? (ab === 'A' ? `Side A (${L}"): measured from the ear side, keeps the ear.` : `Side B (${L}"): measured from the non-ear side, the ear side is scrap.`)
          : L % 36 ? (ab === 'A' ? `Side A (${L}"): 36 with its ear at the point, cut piece on the non-ear end.` : `Side B (${L}"): 36 with its non-ear end at the point, ear cut off, cut piece bolted there.`)
          : (ab === 'A' ? `Side A (${L}"): ear at the point.` : `Side B (${L}"): non-ear end at the point.`);
        notes.push(`${say(lens[0], 'A')} ${say(lens[1], 'B')} The ear on A bolts to the non-ear end of B at the point.`);
      }
      // Custom wall ends: 3Q legs carry both open ends; 2Q and 1Q sides each carry one.
      if (p.shape !== 'SQ') customEnds = p.shape === '3Q' ? (p.length % 6 ? 2 : 0) : lens.filter(L => L % 6).length;
      if (p.warn) notes.push(p.warn);
      hw.bolts = p.corners * shipBolts(p.depth);
    } else {
      for (let i = 0; i < p.pieces; i++) for (const l of ly) blanks.push({ src: '32R', len: 32, layer: l });
      inPlant += p.pieces * (ly.length - 1) * 4;   // 4 bolts join each round depth piece to the one above (Wyatt's video IMG_1860)
      hw.llb += p.pieces * (p.depth <= 12 ? 1 : 2);
      // Straights bolt to round pieces flat on flat: the ear is cut off at every round-to-straight joint.
      let joints = p.rrJoints, rs = 0;
      if (p.kind === 'race') { addRun(p.ext, 'straight'); addRun(p.ext, 'straight'); rs = 4; roundEar(p.ext); roundEar(p.ext); }
      else if (p.kind === 'bt') {                        // R, A, R, B, R, A, R, B: every straight bolts to a round at both ends
        for (const L of [p.a, p.ext, p.a, p.ext]) { addRun(L, 'straight'); roundEar(L); }
        rs = 8;
      }
      else if (p.kind === 'hbt') {                       // wall, leg, R, middle, R, leg, wall
        addRun(p.ext, 'straight'); roundEar(p.ext);
        // Legs under 36" come from add-on cells: one 326HBT1812 = both 6" legs from one 36X12 + the 18" from another (Wyatt, Oct 22)
        addRun(p.legs, 'extender', false, true, true); addRun(p.legs, 'extender', false, true, true); roundEar(p.legs); roundEar(p.legs);
        rs = 4; if (p.legs % 6) customEnds = 2;
      }
      else if (p.ext && p.kind === 'three') {          // R, side, R, side, R: two straights between the three rounds, round ends at the walls (Wyatt, Nov 3)
        addRun(p.ext, 'straight'); addRun(p.ext, 'straight'); joints = 0; rs = 4;
        roundEar(p.ext); roundEar(p.ext);
      }
      else if (p.ext) { const lens = [p.extL || p.ext, p.ext]; for (const L of lens) { addRun(L, 'extender', false, true); roundEar(L); } rs = 2; customEnds = lens.filter(L => L % 6).length; }
      joints += rs;
      hw.bolts = joints * shipBolts(p.depth);
      rrOut = joints - rs; rsOut = rs;
    }
    // Each 4L/4R bracket: 1 Tapcon to the wall and 1 #14 screw to the piece (or a 1¼" bolt and nut).
    if (p.type === 'straight' && p.open) {
      // 1Q, 2Q, 3Q (Wyatt, Oct 27): 4L brackets at one wall end, 4R at the other, sized by depth; they replace the Tapcons through the ear.
      hw.l4 = l4PerEnd; hw.r4 = l4PerEnd;
      hw.tapcons = hw.llb + hw.l4 + hw.r4;
    } else {
      // Rounds: a custom-length wall end uses 4L brackets in place of the Tapcons through the ear.
      hw.l4 = customEnds * l4PerEnd;
      hw.tapcons = hw.llb + (p.open - customEnds) * bpj(p.depth) + hw.l4;
    }
    hw.s14 = hw.l4 + hw.r4;
    hw.nuts = hw.bolts; hw.screws = hw.llb;
    return { layers: ly, blanks, ear, runs, hw, inPlant, roundSeamUnknown, notes, rr: rrOut, rs: rsOut };
  }

  // Describe one cut a blank needs for its layer.
  function ripFor(layer, src) {
    const h = layer.h, edge = src === '32R' ? '32R' : null;
    if (layer.role === 'top') {
      if (h === 12) return null;
      return { key: `top${h}`, label: `Rip to ${h}" keeping the floor-finish edge (top piece)`, leftover: 12 - h, keepLeftover: false, onRib: h % 4 === 0 };
    }
    if (h === 12) return { key: 'flip12', label: 'Full 12" piece used as the bottom (no rip)', leftover: 0 };
    if (layer.role === 'middle') return { key: `mid${h}`, label: `Rip ${h === 8 ? 'an' : 'a'} ${h}" strip on a rib (middle piece)`, leftover: 12 - h, keepLeftover: h === 4, onRib: true };
    return { key: `bot${h}`, label: `Rip ${h === 8 || h === 11 ? 'an' : 'a'} ${h}" bottom piece${h % 4 ? ' (no rib needed)' : ' on a rib'}`, leftover: 12 - h, keepLeftover: 12 - h === 8, onRib: h % 4 === 0 };
  }

  // Whole order, laid out the way the shop cuts it (Wyatt's cut sheet, Nov 3):
  //  - 12" pieces: Rounds and 36s ship whole; cells (no ear) come 3/2/1 per 36X12; short corner sides 1 per 36X12, ear end kept.
  //  - Depth pieces under 12": each 32R12 is ripped into one Round Ext; 36X12s are ripped into one 36x<h> strip each,
  //    then the strips are cut into cell Ext at the same 3/2/1 per strip, side Ext 1 per strip, or used whole as 36 Ext.
  //  - Tops under 12" (shallow forms) work the same way from 36x<h> tops ripped on the floor-finish side.
  function order(lines) {
    const res = { lines: [], stock: { '36X12': 0, '32R12': 0 }, addon: {}, addonRoles: {}, cutdown: {}, cutdownRoles: {}, ears: 0,
      saved: { '36X8': 0, '32X8': 0 }, leftoverCells: 0, hw: { bolts: 0, nuts: 0, llb: 0, screws: 0, tapcons: 0, l4: 0, r4: 0, s14: 0, s545: 0, s590: 0 },
      inPlant: 0, roundSeamUnknown: false, shelfTop8: 0, errors: 0,
      plan: { roundsWhole: 0, roundCuts: {}, whole36: 0, cells: {}, sides: {}, strips: {}, cut36: 0 } };
    const P = res.plan;
    const tally = (m, L, n, role, ab) => { const k = ab ? L + ab : L, x = m[k] = m[k] || { len: L, pieces: 0, roles: {}, ...(ab ? { ab } : {}) }; x.pieces += n; if (role) x.roles[role] = true; };   // sides of a 2Q key as 25A / 25B
    for (const ln of lines) {
      const p = parse(ln.code, ln.ext);
      const qty = Math.max(0, Math.floor(Number(String(ln.qty ?? '').replace(/[,\s]/g, '')) || 0));
      if (p.error) { res.lines.push({ ln, p, qty }); res.errors++; continue; }
      const u = unit(p);
      res.lines.push({ ln, p, qty, u });
      for (const k in u.hw) res.hw[k] += u.hw[k] * qty;
      res.inPlant += u.inPlant * qty;
      if (u.roundSeamUnknown && qty) res.roundSeamUnknown = true;
      res.ears += u.ear.length * qty;
      if (!qty) continue;
      for (const b of u.blanks) {
        const n = qty, h = b.layer.h, top = b.layer.role === 'top', key = (top ? 't' : 'b') + h;
        if (b.src === '32R') {
          if (h === 12) { P.roundsWhole += n; continue; }
          const g = P.roundCuts[key] = P.roundCuts[key] || { h, top, qty: 0, rip: ripFor(b.layer, '32R') };
          g.qty += n; continue;
        }
        const kind = b.src === '36' ? 'full' : b.src === 'cutdown' ? 'side' : 'cell';
        if (kind === 'side') { res.cutdown[b.len] = (res.cutdown[b.len] || 0) + n; (res.cutdownRoles[b.len] = res.cutdownRoles[b.len] || {})[b.role] = true; }
        if (kind === 'cell') { res.addon[b.len] = (res.addon[b.len] || 0) + n; (res.addonRoles[b.len] = res.addonRoles[b.len] || {})[b.role] = true; }
        if (h === 12) { if (kind === 'full') P.whole36 += n; else tally(kind === 'side' ? P.sides : P.cells, b.len, n, b.role, kind === 'side' ? b.ab : ''); continue; }
        const st = P.strips[key] = P.strips[key] || { h, top, rip: ripFor(b.layer, '36'), full: 0, cells: {}, sides: {}, count: 0 };
        if (kind === 'full') st.full += n; else tally(kind === 'side' ? st.sides : st.cells, b.len, n, b.role, kind === 'side' ? b.ab : '');
      }
    }
    const sizeCells = m => { let panels = 0; for (const x of Object.values(m)) { x.cells = cellsOf(x.len); x.per = perOf(x.len); x.panels = Math.ceil(x.pieces / x.per); x.leftover = x.cells === 3 ? x.panels : 0; panels += x.panels; res.leftoverCells += x.leftover; } return panels; };
    const sideCount = m => Object.values(m).reduce((s, x) => s + x.pieces, 0);
    let cut = sizeCells(P.cells) + sideCount(P.sides);
    for (const st of Object.values(P.strips)) {
      st.count = st.full + sizeCells(st.cells) + sideCount(st.sides);
      cut += st.count;
      if (!st.top && st.rip && st.rip.keepLeftover) res.saved['36X8'] += st.count;
      if (st.top && st.h === 8) res.shelfTop8 += st.count;
    }
    for (const g of Object.values(P.roundCuts)) if (!g.top && g.rip && g.rip.keepLeftover) res.saved['32X8'] += g.qty;
    P.cut36 = cut;
    res.stock['36X12'] = P.whole36 + cut;
    res.stock['32R12'] = P.roundsWhole + Object.values(P.roundCuts).reduce((s, g) => s + g.qty, 0);
    // compat: add-on pieces as before (all layers), for screens that only need the counts
    for (const len in res.addon) { const n = res.addon[len]; res.addon[len] = { pieces: n, cells: cellsOf(len), per: perOf(len), panels: Math.ceil(n / perOf(len)) }; }
    return res;
  }

  // One unit in shop words (Wyatt's cut sheet): Rounds, 4" Round Ext, 6" cells, 6" cell Ext @4", 36s, 36 Ext @4".
  function partsOf(u) {
    const m = new Map();
    const add = (key, label, rank) => { const x = m.get(key) || { key, label, rank, n: 0 }; x.n++; m.set(key, x); };
    for (const b of u.blanks) {
      const h = b.layer.h, top = b.layer.role === 'top', whole = h === 12, at = top ? ` @${h}" (top)` : ` Ext @${h}"`;
      if (b.src === '32R') { if (whole) add('r', 'Rounds', 0); else add(`r${top ? 't' : 'b'}${h}`, top ? `${h}" Round tops` : `${h}" Round Ext`, 1 + (top ? 0 : 0.5) + (12 - h) / 100); continue; }
      const L = b.len, kind = b.src === '36' ? 'full' : b.src === 'cutdown' ? 'side' : 'cell';
      const ab = kind === 'side' && b.ab ? b.ab : '';   // 2Q sides: A keeps the ear, B has none
      const base = kind === 'full' ? '36' : kind === 'side' ? `${L}" side${ab ? ' ' + ab : ''}` : `${L}" cell`, rk = (kind === 'full' ? 3600 : L * 100) + (kind === 'side' ? 50 : 0) + (ab === 'A' ? 0.25 : ab === 'B' ? 0.5 : 0);
      if (whole) add(`${kind}${L}${ab}`, kind === 'full' ? '36s' : kind === 'side' ? (ab === 'A' ? `${L}" side A, ear kept` : ab === 'B' ? `${L}" side B, no ear` : `${L}" sides with ear`) : `${L}" cells`, rk);
      else add(`${kind}${L}${ab}${top ? 't' : 'b'}${h}`, kind === 'full' ? (top ? `36s @${h}" (top)` : `36 Ext @${h}"`) : `${base}${top ? `${ab ? '' : 's'} @${h}" (top)` : ` Ext @${h}"`}`, rk + (top ? 1 : 2) + (12 - h) / 100);
    }
    return [...m.values()].sort((a, b) => a.rank - b.rank);
  }

  return { parse, layers, lengthPieces, unit, order, partsOf, cellsOf, perOf, bpj, shipBolts, llbPerSide, ripFor, sideLens, STRAIGHT, ROUND, LOOSE_CODES };
})();
return { PFI };
})();

// ---------- src/codes.js ----------
const { samePart, writeCode } = (() => {
// The part code writer: turns a shape, its lengths and a depth into the Order Builder's part code.
//
// A part is described in the same terms the Order Builder's reader (PFI.parse) gives back:
//
//   One side          { type: 'straight', shape: '1Q', length: 84, depth: 18 }                 841Q18
//   Two sides         { type: 'straight', shape: '2Q', length: 60, depth: 18 }                 602Q18
//   Three sides       { type: 'straight', shape: '3Q', length: 42, length2: 36, depth: 16 }    423Q3616   legs, back
//   Closed square     { type: 'straight', shape: 'SQ', length: 42, depth: 16 }                 42SQ16
//   Closed rectangle  { type: 'straight', shape: 'SQ', length: 54, length2: 36, depth: 12 }    54SQ3612
//   Home plate        { type: 'hp', length: 24, ret: 18, depth: 16 }                           2418HP16   sides, returns
//   Full round        { type: 'round', kind: 'full', depth: 12 }                               32R12
//   Half round        { type: 'round', kind: 'half', depth: 12 }                               32HR12
//     with extenders  { type: 'round', kind: 'half', ext: 6, depth: 16 }                       32HR616
//     two lengths     { type: 'round', kind: 'half', extL: 12, ext: 6, depth: 12 }             3212HR612  left, right
//   Quarter round     { type: 'round', kind: 'quarter', depth: 12 }                            321Q12     ext as above
//   Three-sided round { type: 'round', kind: 'three', depth: 12 }                              323Q12     ext as above
//   Racetrack         { type: 'round', kind: 'race', ext: 36, depth: 12 }                      32RT3612
//   Bath tub          { type: 'round', kind: 'bt', a: 18, ext: 30, depth: 12 }                 3218BT3012
//   Half bath tub     { type: 'round', kind: 'hbt', legs: 6, ext: 18, depth: 12 }              326HBT1812
//
// Every code is read back with the Order Builder's own reader before it is handed over. If the
// Order Builder would read it as anything else, there is no code: writeCode stops with an error.


// What makes two parts the same part: the shape, every length and the depth.
function facts(p) {
  if (p.type === 'straight') return ['straight', p.shape, ...PFI.sideLens(p), p.depth];
  if (p.type === 'hp') return ['hp', p.length, p.ret, p.depth];
  if (p.type === 'round') return ['round', p.kind, p.a ?? null, p.legs ?? null, p.extL ?? p.ext ?? null, p.ext ?? null, p.depth];
  return ['not a part'];
}
const samePart = (a, b) => !a.error && !b.error && a.type !== 'loose' && JSON.stringify(facts(a)) === JSON.stringify(facts(b));

// The ways the Order Builder lets this part be written, the usual one first.
function forms(p) {
  const d = p.depth;
  if (p.type === 'straight') {
    const rest = `${p.shape}${p.length2 && p.length2 !== p.length ? p.length2 : ''}${d}`;
    // 321Q and 323Q are rounds, so a straight 32" side is written in feet and inches: 2'-8"3Q16.
    return [`${p.length}${rest}`, `${Math.floor(p.length / 12)}'-${p.length % 12}"${rest}`];
  }
  if (p.type === 'hp') return [`${p.length}${p.ret}HP${d}`];
  const ext = p.ext ?? '';
  switch (p.kind) {
    case 'full': return [`32R${d}`];
    case 'half': return [p.extL && p.extL !== p.ext ? `32${p.extL}HR${ext}${d}` : `32HR${ext}${d}`];
    case 'quarter': return [`321Q${ext}${d}`];
    case 'three': return [`323Q${ext}${d}`];
    case 'race': return [`32RT${ext}${d}`];
    case 'bt': return [`32${p.a}BT${ext}${d}`];
    case 'hbt': return [`32${p.legs}HBT${ext}${d}`];
  }
}

function checkPart(p) {
  const known = (p?.type === 'straight' && Object.hasOwn(PFI.STRAIGHT, p.shape)) || p?.type === 'hp' || (p?.type === 'round' && Object.hasOwn(PFI.ROUND, p.kind));
  if (!known) throw new Error(`There is no part code for this shape: ${JSON.stringify(p)}`);
  const lengths = p.type === 'straight' ? { length: p.length, ...(p.length2 != null && { length2: p.length2 }) }
    : p.type === 'hp' ? { length: p.length, ret: p.ret }
    : { ...(p.ext != null && { ext: p.ext }), ...(p.extL != null && { extL: p.extL }), ...(p.kind === 'bt' && { a: p.a }), ...(p.kind === 'hbt' && { legs: p.legs }) };
  for (const [name, L] of Object.entries(lengths)) {
    if (!(Number.isInteger(L) && L > 0)) throw new Error(`A part code takes whole inches, and ${name} is ${L}`);
  }
  if (!(Number.isFinite(p.depth) && p.depth > 0)) throw new Error(`A part code needs a depth in inches, and depth is ${p.depth}`);
}

function writeCode(part) {
  checkPart(part);
  const written = forms(part);
  for (const code of written) if (samePart(PFI.parse(code), part)) return code;
  const read = PFI.parse(written[0]);
  throw new Error(read.error
    ? `The Order Builder has no code for this part. ${written[0]} is not read: ${read.error}`
    : `The Order Builder has no code for this part. It would read ${written[0]} as ${describe(read)}.`);
}

// A part in plain words, for messages.
function describe(p) {
  const depth = `${p.depth}" deep`;
  if (p.type === 'straight') return `${p.name.toLowerCase()} of ${[...new Set(PFI.sideLens(p))].map(L => `${L}"`).join(' and ')}, ${depth}`;
  if (p.type === 'hp') return `a home plate with ${p.length}" sides and ${p.ret}" returns, ${depth}`;
  return `${p.name.toLowerCase()}${p.ext ? ` with ${p.ext}" straights or extenders` : ''}, ${depth}`;
}
return { samePart, writeCode };
})();

// ---------- src/pockets.js ----------
const { OPEN_QUESTIONS, DEFAULT_SETTINGS, homePlateOpenEnd, shapesFor, pocket, typedPocket, readElevation, depthFromElevations } = (() => {
// The pocket rules: which part a column gets.
//
// They come from the Pocket rules table in docs/build-spec.md and the same section of the drawing
// program's build spec. The sizing rules are dated Dec 30, 2026. A pocket rule is
// changed here, with its check, and gets a line in docs/RULES-LOG.md.
//
// pocket(column, settings)          works out the pocket or pockets for a column
// typedPocket(column, part, settings)  takes a size a person typed in, and warns if it is too small
// depthFromElevations(elevations)   works out the depth
//
// All lengths are in inches.


// Stands for the square root of 2, written the way the sizing rules write it.
const DIAGONAL = 1.414;
const ROUND_RADIUS = 16;    // every round is 32" across

// ---------- Settings ----------

// Set per job.
const JOB_SETTINGS = {
  drawing: 'straight',      // 'straight' or 'round'
  clearance: 3,             // shortest distance from each baseplate corner to the inside face of the pocket
  thirtyAs36: true,         // a straight pocket that works out to a 30 comes back as a 36
};

// One setting for each item under "Questions and requests for the engineer" in the drawing spec,
// set the way that spec treats it today. Each has one choice until the question is answered. The
// answer then adds a choice here, with its rule and its worked example as a check.
const OPEN_QUESTIONS = {
  threeQLengths: { now: 'typed', question: 'How are the legs and the back of a 3Q set from the baseplate and the corner?' },
  homePlateRounding: { now: 'typed', question: 'How are home plate sides and returns rounded?' },
  extenderLength: { now: 'typed', question: 'An extender reaches the wall, but one job has 6" extenders where the column centre is 6 1/2" off the wall. Which is right?' },
  pilaster: { now: 'typed', question: 'Is the wall the pilaster face where the column sits on one?' },
  unequal2Q: { now: 'typed', question: 'What makes the two sides of a 2Q unequal?' },
  turnedColumn: { now: 'typed', question: 'Is the pocket for a turned column sized to the plate outline as drawn?' },
  wallBetweenSlabs: { now: 'main-floor side', question: 'When a column sits on a wall between two slabs, which side does the pocket go on?' },
};

const DEFAULT_SETTINGS = Object.freeze({
  ...JOB_SETTINGS,
  ...Object.fromEntries(Object.entries(OPEN_QUESTIONS).map(([name, q]) => [name, q.now])),
});

function readSettings(given = {}) {
  for (const name of Object.keys(given)) if (!Object.hasOwn(DEFAULT_SETTINGS, name)) throw new Error(`There is no setting called ${name}`);
  const s = { ...DEFAULT_SETTINGS, ...given };
  if (!['straight', 'round'].includes(s.drawing)) throw new Error(`drawing is 'straight' or 'round', not ${s.drawing}`);
  if (!(Number.isFinite(s.clearance) && s.clearance >= 0)) throw new Error(`clearance must be a number of inches, not ${s.clearance}`);
  if (typeof s.thirtyAs36 !== 'boolean') throw new Error(`thirtyAs36 is true or false, not ${s.thirtyAs36}`);
  for (const [name, q] of Object.entries(OPEN_QUESTIONS)) {
    if (s[name] !== q.now) throw new Error(`${name} can only be '${q.now}' until this is answered: ${q.question}`);
  }
  return s;
}

// ---------- The column ----------

// A column is { condition, plate, walls, depth }:
//   condition  'free' | 'wall' | 'inside corner' | 'outside corner'
//   plate      { width, depth }: width runs along the wall (the first wall at a corner), depth runs into the slab
//   walls      distance from the column centreline to each wall face: none for free, one for wall, two for a corner
//   depth      pocket depth
//   turned     true if the column is turned to its wall or to the column lines
//   pilaster   true if the column sits on a pilaster
const WALLS = { 'free': 0, 'wall': 1, 'inside corner': 2, 'outside corner': 2 };

function readColumn(column) {
  const { condition, plate, walls = [], depth, turned = false, pilaster = false } = column;
  if (!Object.hasOwn(WALLS, condition)) throw new Error(`condition is one of ${Object.keys(WALLS).join(', ')}, not ${condition}`);
  if (walls.length !== WALLS[condition]) throw new Error(`A column with condition '${condition}' needs ${WALLS[condition]} wall distances, and ${walls.length} were given`);
  const numbers = { 'plate width': plate?.width, 'plate depth': plate?.depth, 'pocket depth': depth };
  for (const [name, x] of Object.entries(numbers)) if (!(Number.isFinite(x) && x > 0)) throw new Error(`${name} must be a number of inches, not ${x}`);
  for (const w of walls) if (!(Number.isFinite(w) && w >= 0)) throw new Error(`A wall distance must be a number of inches, not ${w}`);
  return { condition, walls, depth, A: plate.width / 2, B: plate.depth / 2, byHand: turned ? 'turnedColumn' : pilaster ? 'pilaster' : null };
}

// ---------- Sizing rules ----------

// How far off the wall face a point has to be to clear the plate, when the sides that meet there run
// at 45° to the wall. It holds for a 2Q and for the sloping sides of a home plate.
const pointNeeded = ({ A, B, walls: [w] }, c) => w + B + A + DIAGONAL * c;

// The smallest size of each shape that keeps the clearance. A is half the plate width along the
// wall, B is half the plate depth into the slab, c is the clearance.
const NEEDED = {
  // Free-standing, turned 45° to the column lines.
  SQ: ({ A, B }, c) => ({ side: DIAGONAL * (A + B) + 2 * c }),
  // Two equal sides at 45° to the wall. pointHeight is from the wall face to the point.
  '2Q': (col, c) => {
    const pointHeight = pointNeeded(col, c);
    return { pointHeight, side: DIAGONAL * pointHeight };
  },
  // One side at 45° across the corner, the same distance out on each wall. Off the second wall,
  // half the plate is half its width.
  '1Q': ({ A, B, walls: [w1, w2] }, c) => {
    const distanceOut = (w1 + B) + (w2 + A) + DIAGONAL * c;
    return { distanceOut, side: DIAGONAL * distanceOut };
  },
  // Two returns straight off the wall, then two equal sides at 45° meeting at a point. The returns
  // keep the clearance beside the plate, and the point keeps it at the sloping sides (Wyatt, Dec 30).
  HP: (col, c) => {
    const openEnd = 2 * col.A + 2 * c;
    return { openEnd, side: openEnd / DIAGONAL, ret: returnNeeded(col, openEnd, c) };
  },
  // A round is measured along its radius, from the column centre through the plate corner to the curve.
  round: ({ A, B }, c) => ({ radius: Math.hypot(A, B) + c }),
};

const homePlateOpenEnd = side => DIAGONAL * side;

// The shortest return for a home plate with this open end. It reaches the far edge of the plate, and
// it puts the point far enough off the wall. The point is half the open end past the returns.
const farEdge = ({ B, walls: [w] }) => w + B;
const returnNeeded = (col, openEnd, c) => Math.max(farEdge(col), pointNeeded(col, c) - openEnd / 2);

// A measurement that is over by less than this is a rounding error in the arithmetic, not a size.
const NOTHING = 1e-9;
const isShort = (has, needs) => has < needs - NOTHING;
const inches = x => `${Math.round(x * 100) / 100}"`;

// A side rounds up to the next 6". A straight pocket that works out to a 30 is a 36 when the job says so.
function roundUp(side, thirtyAs36) {
  const next = 6 * Math.ceil((side - NOTHING) / 6);
  return next === 30 && thirtyAs36 ? 36 : next;
}

// ---------- Shape ----------

// The shape or shapes each column can get. A wall column on a straight drawing gets both the 2Q and
// the home plate: the engine never picks between them. Rounds never become home plates.
const SHAPES = {
  straight: { 'free': ['SQ'], 'wall': ['2Q', 'home plate'], 'inside corner': ['1Q'], 'outside corner': ['3Q'] },
  round: { 'free': ['round'], 'wall': ['half round'], 'inside corner': ['quarter round'], 'outside corner': ['half round'] },
};
const shapesFor = (condition, drawing) => [...SHAPES[drawing][condition]];

// ---------- Pockets ----------

// One pocket: { shape, needed, part, code, typeIn, warnings }
//   needed    the smallest size that keeps the clearance, before any rounding
//   part      the part in the part code writer's terms, or null until a person types the lengths
//   code      the Order Builder's part code, or null
//   typeIn    what a person has to type in, and why, or null
//   warnings  what a person has to check
function finish(shape, needed, part, warnings = []) {
  try { return { shape, needed, part, code: writeCode(part), typeIn: null, warnings }; }
  catch (e) { return { shape, needed, part, code: null, typeIn: null, warnings: [...warnings, e.message] }; }
}
const byPerson = (shape, needed, typeIn) => ({ shape, needed, part: null, code: null, typeIn, warnings: [] });

function pocket(column, settings) {
  const s = readSettings(settings), col = readColumn(column), { clearance: c } = s, { depth } = col;
  return shapesFor(col.condition, s.drawing).map(shape => {
    if (col.byHand) return byPerson(shape, null, `the lengths. ${OPEN_QUESTIONS[col.byHand].question}`);
    switch (shape) {
      case 'SQ': case '2Q': case '1Q': {
        const needed = NEEDED[shape](col, c);
        return finish(shape, needed, { type: 'straight', shape, length: roundUp(needed.side, s.thirtyAs36), depth });
      }
      case 'home plate':
        return byPerson(shape, NEEDED.HP(col, c), `the side and return lengths. ${OPEN_QUESTIONS.homePlateRounding.question}`);
      case '3Q':
        return byPerson(shape, null, `the leg and back lengths. ${OPEN_QUESTIONS.threeQLengths.question}`);
      default: {
        const needed = NEEDED.round(col, c);
        if (isShort(ROUND_RADIUS, needed.radius)) {
          return byPerson(shape, needed, 'the straights. The plate is too big for a plain 32" round, and there is no worked example yet for adding straights to one.');
        }
        if (shape === 'round') return finish(shape, needed, { type: 'round', kind: 'full', depth });
        return byPerson(shape, needed, `the extender lengths. ${OPEN_QUESTIONS.extenderLength.question}`);
      }
    }
  });
}

// ---------- Sizes a person types in ----------

// What a typed part is called in the shape table.
const NAMES = { hp: 'home plate', full: 'round', half: 'half round', quarter: 'quarter round' };

// Takes a part as typed, whatever its size. It is never changed or refused: a size that breaks the
// clearance or leaves a leg short of the wall gets a warning. notChecked says what was not checked and
// why, when there is no rule to check it against. The depth is always the column's.
function typedPocket(column, part, settings) {
  const s = readSettings(settings), col = readColumn(column), { clearance: c } = s;
  const kind = part.shape ?? part.kind ?? part.type, shape = NAMES[kind] ?? kind;
  const typed = { ...part, depth: col.depth }, warnings = [];
  const done = (needed, notChecked = null) => ({ ...finish(shape, needed, typed, warnings), notChecked });

  if (col.byHand) return done(null, OPEN_QUESTIONS[col.byHand].question);
  if (shape === '3Q') return done(null, OPEN_QUESTIONS.threeQLengths.question);
  if (part.type === 'straight' && part.length2 && part.length2 !== part.length) {
    return done(null, shape === '2Q' ? OPEN_QUESTIONS.unequal2Q.question : 'There is no sizing rule for a rectangle.');
  }
  if (!Object.values(SHAPES).some(d => d[col.condition].includes(shape))) return done(null, `There is no sizing rule for this shape on a column with condition '${col.condition}'.`);

  const breaks = `breaks the ${inches(c)} clearance`;
  if (shape === 'home plate') {
    const needed = NEEDED.HP(col, c), openEnd = homePlateOpenEnd(part.length);
    if (isShort(openEnd, needed.openEnd)) warnings.push(`A ${part.length}" side ${breaks}: the open end is ${inches(openEnd)} and this plate needs ${inches(needed.openEnd)}.`);
    if (isShort(part.ret, farEdge(col))) warnings.push(`A ${part.ret}" return is short: it is ${inches(farEdge(col))} from the wall face to the far edge of the plate.`);
    const spare = part.ret + openEnd / 2 - pointNeeded(col, c);    // how much further out the point is than it has to be
    if (isShort(spare, 0)) {
      const gap = Math.max(0, c + spare / DIAGONAL);
      warnings.push(`A ${part.ret}" return with ${part.length}" sides ${breaks}: the plate is ${inches(gap)} from the sloping side. With these sides the return has to be ${inches(returnNeeded(col, openEnd, c))} or more.`);
    }
    return done(needed);
  }
  if (part.type === 'straight') {
    const needed = NEEDED[shape](col, c);
    if (isShort(part.length, needed.side)) {
      warnings.push(shape === 'SQ'
        ? `A ${part.length}" side ${breaks}: this plate needs ${inches(needed.side)}.`
        : `A ${part.length}" side ${breaks} or leaves a leg short of the wall: this column needs ${inches(needed.side)}.`);
    }
    return done(needed);
  }
  const needed = NEEDED.round(col, c);
  if (isShort(ROUND_RADIUS, needed.radius)) warnings.push(`A plain 32" round ${breaks}: this plate needs a ${inches(needed.radius)} radius and a round has ${ROUND_RADIUS}".`);
  if (col.condition === 'outside corner') return done(needed, 'The extenders were not checked. There is no rule for how far they run at an outside corner.');
  if (shape !== 'round') {
    // An extender runs from the round, level with the column centre, back to the wall.
    const extenders = part.ext ? [part.extL ?? part.ext, part.ext] : [0, 0];
    const reach = shape === 'half round' ? [col.walls[0], col.walls[0]] : col.walls;
    const short = extenders.map((L, i) => [L, reach[i]]).filter(([L, w]) => isShort(L, w)).map(([L, w]) => `${L ? `A ${L}" extender` : 'With no extender the round'} is ${inches(w - L)} short of the wall.`);
    warnings.push(...new Set(short));
  }
  return done(needed);
}

// ---------- Depth ----------

// An elevation as a plan writes it, such as 100'-0", 99'-6 1/2", -2'-0" or 99.5', in inches.
function readElevation(text) {
  const m = String(text).trim().match(/^([+-]?)(\d+(?:\.\d+)?)'(?:\s*-?\s*(\d+(?:\.\d+)?)?(?:\s*(\d+)\/(\d+))?\s*")?$/);
  if (!m || (m[5] && !Number(m[5]))) throw new Error(`Can't read the elevation ${text}. Write it like 100'-0"`);
  const size = Number(m[2]) * 12 + Number(m[3] ?? 0) + (m[4] ? Number(m[4]) / Number(m[5]) : 0);
  return m[1] === '-' ? -size : size;
}

// Finished floor minus the top of the footing, or the top of the pier or plinth where there is one.
// Top of slab is used only when the plans give no finished floor, with a warning.
function depthFromElevations({ finishedFloor, topOfSlab, topOfFooting, topOfPier }) {
  const floor = finishedFloor ?? topOfSlab, concrete = topOfPier ?? topOfFooting;
  if (floor == null) throw new Error('The depth needs a finished floor elevation, or top of slab');
  if (concrete == null) throw new Error('The depth needs the top of the footing, pier or plinth');
  const depth = Math.round((readElevation(floor) - readElevation(concrete)) * 1e6) / 1e6;
  if (depth <= 0) throw new Error(`The floor at ${floor} is not above the concrete at ${concrete}`);
  return { depth, warnings: finishedFloor == null ? ['The depth uses top of slab. The rule needs finished floor.'] : [] };
}
return { OPEN_QUESTIONS, DEFAULT_SETTINGS, homePlateOpenEnd, shapesFor, pocket, typedPocket, readElevation, depthFromElevations };
})();

return { PFI, samePart, writeCode, DEFAULT_SETTINGS, OPEN_QUESTIONS, depthFromElevations, homePlateOpenEnd, pocket, readElevation, shapesFor, typedPocket };
})();
