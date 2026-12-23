// Simulates ranked play with the server's own matchmaker and rating: npm run sim:ranked [seed]
import { simulateQueue, simulateRatings } from '../server/src/ranked/simulation.js';

const seed = Number(process.argv[2] ?? 1);
const percent = (n: number) => `${(100 * n).toFixed(1)}%`;

console.log(`Queue (seed ${seed})`);
console.table(
  [12, 20, 50, 200, 1000].map((active) => {
    const r = simulateQueue(active, active > 200 ? 8 : 100, seed);
    return {
      players: active,
      matches: r.matches,
      'median wait': `${r.medianWaitSec} s`,
      '90% wait': `${r.p90WaitSec} s`,
      'gave up': percent(r.gaveUp),
      favourite: percent(r.favourite),
      spread: Math.round(r.spread),
    };
  })
);

console.log('Rating (5,000 players)');
console.table(
  simulateRatings(5000, 100, [10, 30, 100], seed).map((r) => ({
    games: r.games,
    'order matches skill': r.order.toFixed(3),
    'points match skill': r.pointsOrder.toFixed(3),
    drift: r.drift.toFixed(1),
  }))
);
