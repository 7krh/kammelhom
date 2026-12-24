import path from 'node:path';
import { watchErrors } from './admin/errorLog.js';
import { createKammelhomServer } from './app.js';
import { config, dataDir } from './config.js';
import { startDiscordHelper } from './discord/helper.js';
import { importOldAccounts } from './store/accounts.js';
import { DynamoDb } from './store/dynamoDb.js';
import { MemoryDb } from './store/memoryDb.js';
import { connectValkey } from './store/valkey.js';

const localDb = config.tableName ? null : new MemoryDb(path.join(dataDir, 'db.json'));
const db = localDb ?? new DynamoDb(config.tableName);
await importOldAccounts(db, path.join(dataDir, 'accounts.json'));

const errors = watchErrors(db);
const server = createKammelhomServer({
  db,
  shared: config.valkeyUrl ? connectValkey(config.valkeyUrl, config.valkeyCluster) : undefined,
});

server.roomManager.ranked.computers.start();

const discordHelper = startDiscordHelper(db);

server.httpServer.listen(config.port, '0.0.0.0', () => {
  console.log(`🃏 كملهم (Kammelhom) Server running on http://0.0.0.0:${config.port}`);
});

const shutdown = (signal: string) => {
  console.log(`Received ${signal}, shutting down Kammelhom server cleanly...`);
  discordHelper.close();
  void server.close().finally(() => errors.close()).finally(() => {
    localDb?.flush();
    process.exit(0);
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
