import { loadSecrets } from './secrets.js';

await loadSecrets();
// Only now: it reads the settings while it loads
const { createWorker } = await import('./jobs.js');

export const handler = createWorker();
