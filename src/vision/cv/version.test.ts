import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OPENCV_FILE, OPENCV_PACKAGE_VERSION } from './version.ts';

describe('opencv version pin', () => {
  it('matches the installed package', () => {
    const pkg = JSON.parse(
      readFileSync('node_modules/@techstark/opencv-js/package.json', 'utf8'),
    ) as { version: string };
    expect(pkg.version).toBe(OPENCV_PACKAGE_VERSION);
    expect(OPENCV_FILE).toBe('opencv-5.0.0-r1.js');
  });
});
