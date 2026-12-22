import { it } from 'vitest';
import { connectValkey } from '../src/store/valkey.js';
import { sharedTablesSuite } from './sharedTablesSuite.js';

// Needs a running Valkey: VALKEY_URL=redis://127.0.0.1:6399 npm test
const url = process.env.VALKEY_URL;
if (url) sharedTablesSuite('Valkey', () => () => connectValkey(url, process.env.VALKEY_CLUSTER === 'true'));
else it.skip('tables shared through Valkey (VALKEY_URL is not set)', () => {});
