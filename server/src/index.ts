import { createKammelhomServer } from './app.js';
import { config } from './config.js';
import { connectValkey } from './store/valkey.js';

const server = createKammelhomServer({
  shared: config.valkeyUrl ? connectValkey(config.valkeyUrl, config.valkeyCluster) : undefined,
});

server.httpServer.listen(config.port, '0.0.0.0', () => {
  console.log(`🃏 كملهم (Kammelhom) Server running on http://0.0.0.0:${config.port}`);
});

const shutdown = (signal: string) => {
  console.log(`Received ${signal}, shutting down Kammelhom server cleanly...`);
  void server.close().finally(() => {
    process.exit(0);
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
