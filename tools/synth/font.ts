/** 5 × 7 bitmap digits for ball numbers. Each row is 5 bits, MSB = leftmost column. */
const DIGITS: readonly (readonly number[])[] = [
  [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e], // 0
  [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e], // 1
  [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f], // 2
  [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e], // 3
  [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02], // 4
  [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e], // 5
  [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e], // 6
  [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08], // 7
  [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e], // 8
  [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c], // 9
];

/**
 * Is the text `n` (1-2 digits) inked at (x, y)? Coordinates are in a box of height 2 centred at
 * the origin: y in [-1, 1] (up positive), x scaled the same way; glyphs are 5:7 with a gap of one
 * column between digits.
 */
export function numberInk(n: number, x: number, y: number): boolean {
  const text = String(n);
  const cellsWide = text.length * 5 + (text.length - 1);
  const cell = 2 / 7;
  const col = Math.floor((x + (cellsWide * cell) / 2) / cell);
  const row = Math.floor((1 - y) / cell);
  if (row < 0 || row > 6 || col < 0 || col >= cellsWide) return false;
  const glyphIndex = Math.floor(col / 6);
  const glyphCol = col % 6;
  if (glyphCol === 5) return false;
  const ch = text.charCodeAt(glyphIndex) - 48;
  const glyph = DIGITS[ch];
  if (!glyph) return false;
  const bits = glyph[row] ?? 0;
  return ((bits >> (4 - glyphCol)) & 1) === 1;
}
