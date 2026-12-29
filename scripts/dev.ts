import next from 'next';
import { startLocalServer } from './local-server.ts';
import { buildPartyClient } from './party-client.ts';

await buildPartyClient();
const port = Number(process.env.PORT ?? 4173);
const app = next({ dev: true, hostname: '127.0.0.1', port });
await app.prepare();
await startLocalServer(port, app.getRequestHandler(), () => app.close());
