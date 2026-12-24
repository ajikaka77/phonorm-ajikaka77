// Fastest Phone Normalizer: one pass over the input bytes into an output buffer.
// No regex, no strings for the hot path (only the short table code strings).

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LF = 10, CR = 13, TAB = 9, SPACE = 32;
const HASH = 35, PLUS = 43, LPAREN = 40, RPAREN = 41;
const HYPHEN = 45, DOT = 46, SLASH = 47;
const ZERO = 48, NINE = 57;

// Calling-code table: code -> [trunk (0|1), length mask (bit i = length i allowed)].
// Flags are inferred: code 1 is the North American plan (national starts 2-9),
// code 39 is Italy (national may begin with 0). All others must not begin with 0.
const NANP = 1;
const ITALY = 2;
const CODES = new Map();
function addCode(code, trunk, flags, ...lengths) {
  let mask = 0;
  for (let i = 0; i < lengths.length; i++) mask |= 1 << lengths[i];
  CODES.set(code, { s: String(code), len: code < 10 ? 1 : code < 100 ? 2 : 3, trunk, mask, flags });
}
addCode(1, 0, NANP, 10);
addCode(20, 1, 0, 8, 9, 10);
addCode(27, 1, 0, 9);
addCode(30, 0, 0, 10);
addCode(31, 1, 0, 9);
addCode(32, 1, 0, 8, 9);
addCode(33, 1, 0, 9);
addCode(34, 0, 0, 9);
addCode(39, 0, ITALY, 6, 7, 8, 9, 10, 11);
addCode(40, 1, 0, 9);
addCode(41, 1, 0, 9);
addCode(44, 1, 0, 9, 10);
addCode(45, 0, 0, 8);
addCode(46, 1, 0, 7, 8, 9);
addCode(47, 0, 0, 8);
addCode(48, 0, 0, 9);
addCode(49, 1, 0, 6, 7, 8, 9, 10, 11);
addCode(51, 1, 0, 8, 9);
addCode(52, 0, 0, 10);
addCode(55, 1, 0, 10, 11);
addCode(56, 0, 0, 9);
addCode(60, 1, 0, 8, 9, 10);
addCode(61, 1, 0, 9);
addCode(64, 1, 0, 8, 9, 10);
addCode(65, 0, 0, 8);
addCode(66, 1, 0, 8, 9);
addCode(81, 1, 0, 9, 10);
addCode(82, 1, 0, 8, 9, 10);
addCode(84, 1, 0, 9, 10);
addCode(86, 1, 0, 10, 11);
addCode(90, 1, 0, 10);
addCode(91, 1, 0, 10);
addCode(92, 1, 0, 9, 10);
addCode(94, 1, 0, 9);
addCode(212, 1, 0, 9);
addCode(234, 1, 0, 8, 10);
addCode(254, 1, 0, 9);
addCode(351, 0, 0, 9);
addCode(353, 1, 0, 7, 8, 9);
addCode(380, 1, 0, 9);
addCode(420, 0, 0, 9);
addCode(852, 0, 0, 8);
addCode(886, 1, 0, 8, 9);
addCode(966, 1, 0, 9);
addCode(971, 1, 0, 8, 9);
addCode(972, 1, 0, 8, 9);

const TWO = new Map();
const THREE = new Map();
for (const [code, v] of CODES) {
  if (code < 100) TWO.set(code, v);
  else THREE.set(code, v);
}

function isDigit(c) { return c >= ZERO && c <= NINE; }
function isLetter(c) { return (c >= 65 && c <= 90) || (c >= 97 && c <= 122); }
function up(c) { return c >= 97 ? c - 32 : c; }
function isNoise(c) {
  return c === SPACE || c === TAB || c === HYPHEN || c === DOT || c === SLASH || c === LPAREN || c === RPAREN;
}

// Tail must be: marker, blanks*, 1-6 digits, blanks*, end. Markers: x, ext, ext., extension, #.
function validExtension(buf, start, end) {
  let i = start;
  const c = up(buf[i]);
  if (c === HASH || c === 88 /* X */) {
    i += 1;
  } else if (c === 69 /* E */) {
    if (end - i >= 9 && up(buf[i]) === 69 && up(buf[i + 1]) === 88 && up(buf[i + 2]) === 84 &&
        up(buf[i + 3]) === 69 && up(buf[i + 4]) === 78 && up(buf[i + 5]) === 83 &&
        up(buf[i + 6]) === 73 && up(buf[i + 7]) === 79 && up(buf[i + 8]) === 78) {
      i += 9; // extension
    } else if (end - i >= 4 && up(buf[i + 1]) === 88 && up(buf[i + 2]) === 84 && buf[i + 3] === DOT) {
      i += 4; // ext.
    } else if (end - i >= 3 && up(buf[i + 1]) === 88 && up(buf[i + 2]) === 84) {
      i += 3; // ext
    } else {
      return false;
    }
  } else {
    return false;
  }
  while (i < end && (buf[i] === SPACE || buf[i] === TAB)) i += 1;
  let nd = 0;
  while (i < end && isDigit(buf[i])) { i += 1; nd += 1; }
  if (nd === 0 || nd > 6) return false;
  while (i < end && (buf[i] === SPACE || buf[i] === TAB)) i += 1;
  return i === end;
}

// Look up a calling code among the digits starting at `off`. Returns the code object or null.
function lookupCode(digits, nd, off) {
  const rem = nd - off;
  if (rem < 1) return null;
  const d0 = digits[off] - ZERO;
  if (d0 === 1) return CODES.get(1); // the only one-digit code
  if (rem >= 2) {
    const v2 = d0 * 10 + (digits[off + 1] - ZERO);
    const c2 = TWO.get(v2);
    if (c2 !== undefined) return c2;
  }
  if (rem >= 3) {
    const v3 = d0 * 100 + (digits[off + 1] - ZERO) * 10 + (digits[off + 2] - ZERO);
    const c3 = THREE.get(v3);
    if (c3 !== undefined) return c3;
  }
  return null;
}

// "INVALID\n"
const INV = [73, 78, 86, 65, 76, 73, 68, LF];

export function normalize(buf) {
  const n = buf.length;
  const out = Buffer.allocUnsafe(n * 16 + 1024);
  const digits = new Uint8Array(64);
  let o = 0;

  let pos = 0;
  while (pos < n) {
    let end = pos;
    while (end < n && buf[end] !== LF) end += 1;
    let lineEnd = end;
    if (lineEnd > pos && buf[lineEnd - 1] === CR) lineEnd -= 1;

    // Scan the number part; stop at the first letter or '#' (extension split).
    let hasPlus = false;
    let nd = 0;
    let ok = true;
    let split = -1;
    for (let k = pos; k < lineEnd; k += 1) {
      const c = buf[k];
      if (isLetter(c) || c === HASH) { split = k; break; }
      if (isDigit(c)) { digits[nd] = c; nd += 1; }
      else if (c === PLUS) {
        if (hasPlus || nd > 0) { ok = false; break; }
        hasPlus = true;
      } else if (isNoise(c)) {
        // drop
      } else { ok = false; break; }
    }

    if (ok && split !== -1) {
      ok = validExtension(buf, split, lineEnd);
    }

    if (!ok || nd === 0) {
      for (let j = 0; j < 8; j += 1) out[o + j] = INV[j];
      o += 8;
    } else if (hasPlus) {
      // case 1: digits are calling code + national part
      const code = lookupCode(digits, nd, 0);
      if (code === null) {
        for (let j = 0; j < 8; j += 1) out[o + j] = INV[j];
        o += 8;
      } else {
        o = emitAnswer(out, o, digits, nd, code, code.len);
      }
    } else {
      // no '+'
      let emitted = false;
      if (nd >= 2 && digits[0] === ZERO && digits[1] === ZERO) {
        // case 2: 00
        const code = lookupCode(digits, nd, 2);
        if (code === null) {
          o = emitInvalid(out, o);
        } else {
          o = emitAnswer(out, o, digits, nd, code, 2 + code.len);
        }
        emitted = true;
      } else if (nd >= 3 && digits[0] === ZERO && digits[1] === 49 && digits[2] === 49) {
        // case 3: 011
        const code = lookupCode(digits, nd, 3);
        if (code === null) {
          o = emitInvalid(out, o);
        } else {
          o = emitAnswer(out, o, digits, nd, code, 3 + code.len);
        }
        emitted = true;
      } else if (digits[0] === ZERO) {
        // case 4: leading 0 otherwise
        o = emitInvalid(out, o);
        emitted = true;
      } else if (nd === 10 && digits[0] >= 50 && digits[0] <= NINE) {
        // case 5: ten digits, first 2-9 -> North American
        out[o] = PLUS; out[o + 1] = 49; // '+' '1'
        for (let j = 0; j < 10; j += 1) out[o + 2 + j] = digits[j];
        out[o + 12] = LF;
        o += 13;
        emitted = true;
      } else {
        // case 6: calling code + national part
        const code = lookupCode(digits, nd, 0);
        if (code === null) {
          o = emitInvalid(out, o);
        } else {
          o = emitAnswer(out, o, digits, nd, code, code.len);
        }
        emitted = true;
      }
      void emitted;
    }

    pos = end + 1;
  }

  return out.subarray(0, o);
}

// Emit '+' + code + national number (after trunk drop and validation), or INVALID.
function emitAnswer(out, o, digits, nd, code, natStart) {
  let idx = natStart;
  if (code.trunk && idx < nd && digits[idx] === ZERO) idx += 1;
  const natLen = nd - idx;
  if (((code.mask >> natLen) & 1) === 0) return emitInvalid(out, o);
  if (idx >= nd) return emitInvalid(out, o);
  const first = digits[idx];
  if (code.flags === NANP) {
    if (first < 50 || first > NINE) return emitInvalid(out, o);
  } else if (code.flags === ITALY) {
    // may begin with 0; nothing to check
  } else if (first === ZERO) {
    return emitInvalid(out, o);
  }
  out[o] = PLUS;
  let p = o + 1;
  const s = code.s;
  for (let j = 0; j < s.length; j += 1) out[p + j] = s.charCodeAt(j);
  p += s.length;
  for (let j = idx; j < nd; j += 1) out[p + j - idx] = digits[j];
  p += natLen;
  out[p] = LF;
  return p + 1;
}

function emitInvalid(out, o) {
  for (let j = 0; j < 8; j += 1) out[o + j] = INV[j];
  return o + 8;
}

export function run() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const files = readdirSync(inputDir);
  mkdirSync(outputDir, { recursive: true });
  let count = 0;
  for (let i = 0; i < files.length; i += 1) {
    const name = files[i];
    if (!name.endsWith('.in')) continue;
    const id = name.slice(0, -3);
    const buf = readFileSync(join(inputDir, name));
    const out = normalize(buf);
    writeFileSync(join(outputDir, id + '.out'), out);
    count += 1;
  }
  if (count === 0) throw new Error('no <id>.in file in the input directory');
}
