import { loadSecrets } from './secrets.js';

await loadSecrets();
// Only now: it reads the settings while it loads
const { createWeb } = await import('./web.js');

export const handler = createWeb('players');
