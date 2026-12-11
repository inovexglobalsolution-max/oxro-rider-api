import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeStore, initStore } from './store.js';
import { ensureCodStore } from './cod.js';

await initStore();
await ensureCodStore();

const app = createApp();
const server = app.listen(env.port, () => {
  console.log(`[oxro-api] listening on http://localhost:${env.port}/api`);
});

function shutdown() {
  server.close(async () => {
    await closeStore();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
