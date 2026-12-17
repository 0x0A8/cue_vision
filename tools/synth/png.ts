/** PNG encode/decode helpers for synthetic frames (pngjs). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import pngjs from 'pngjs';

export function encodePng(width: number, height: number, rgba: Uint8ClampedArray): Buffer {
  const png = new pngjs.PNG({ width, height });
  png.data = Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  return pngjs.PNG.sync.write(png);
}

export function writePng(path: string, width: number, height: number, rgba: Uint8ClampedArray): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, encodePng(width, height, rgba));
}
