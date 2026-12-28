import { describe, expect, it } from 'vitest';
import { Suit } from '@kammelhom/engine';
import { cardAt, handFan } from '../handFan';

const HAND: Suit[] = ['spades', 'spades', 'hearts', 'hearts', 'clubs', 'clubs', 'diamonds', 'diamonds'];
const [W, H, ROOM] = [300, 445, 1020];

describe('handFan', () => {
  it('keeps every corner of a full hand on the screen, raised or not', () => {
    for (const raised of [[], [0], [3], [7], [2, 5]]) {
      for (const { x, rot } of handFan(HAND, W, H, ROOM, raised)) {
        const a = Math.abs((rot * Math.PI) / 180);
        expect(Math.abs(x) + (W / 2) * Math.cos(a) + (H / 2) * Math.sin(a)).toBeLessThan(ROOM / 2 - 15);
      }
    }
  });

  it('leaves more room between two colours, and makes room beside a raised card', () => {
    const flat = handFan(HAND, W, H, ROOM);
    expect(flat[2].x - flat[1].x).toBeGreaterThan(flat[1].x - flat[0].x);
    const up = handFan(HAND, W, H, ROOM, [3]);
    expect(up[4].x - up[3].x).toBeGreaterThan(flat[4].x - flat[3].x);
    expect(up.map((p) => p.x)).toEqual([...up.map((p) => p.x)].sort((a, b) => a - b));
  });

  it('finds the card under a finger', () => {
    const flat = handFan(HAND, W, H, ROOM);
    flat.forEach((p, i) => expect(cardAt(flat, W, p.x - W / 2 + 5)).toBe(i));
    expect(cardAt(flat, W, -999)).toBe(0);
    expect(cardAt(flat, W, 999)).toBe(7);
  });

  it('puts one card in the middle', () => {
    expect(handFan(['hearts'], W, H, ROOM)[0]).toMatchObject({ x: 0, y: 0, rot: 0 });
  });
});
