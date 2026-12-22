// Checks a finished match: rebuilds its deals from the revealed seed.
//   npm run build && npm run verify:shuffle -- <seed> <commitment> [deals]
import { commitmentOf, deckOfDeal } from '../server/dist/fair/shuffle.js';

const [seed, commitment, deals = '1'] = process.argv.slice(2);
if (!seed || !commitment) {
  console.error('Usage: npm run verify:shuffle -- <seed> <commitment> [deals]');
  process.exit(1);
}
if (commitmentOf(seed) !== commitment) {
  console.error('❌ This seed does not match the commitment shown before the match.');
  process.exit(1);
}
console.log('✅ The seed matches the commitment.');
for (let n = 1; n <= Number(deals); n++) {
  console.log(`Deal ${n}: ${deckOfDeal(seed, n).map((c) => c.id).join(' ')}`);
}
