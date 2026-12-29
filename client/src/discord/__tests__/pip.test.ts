import { expect, it } from 'vitest';
import { isTinyWindow } from '../pip';

it.each([[320, 180], [400, 225], [160, 284], [120, 213]])('%ix%i is the little window', (w, h) => {
  expect(isTinyWindow(w, h)).toBe(true);
});

// The last three are phones with their keyboard open
it.each([[480, 300], [390, 844], [568, 320], [320, 268], [360, 340], [740, 160]])('%ix%i is not', (w, h) => {
  expect(isTinyWindow(w, h)).toBe(false);
});
