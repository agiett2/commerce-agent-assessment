import { spawn } from 'node:child_process';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StoreClient } from '../store/services/store-client.service.js';

const REPOSITORY = fileURLToPath(new URL('../../../', import.meta.url));
const START_TIMEOUT_MS = 30_000;

export interface IEvalStore {
  store: StoreClient;
  stop: () => Promise<void>;
}

/** Runs the real store server on a free port with a temporary copy of the seed data. */
export async function startEvalStore(): Promise<IEvalStore> {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'store-eval-'));
  await cp(path.join(REPOSITORY, 'data/seed'), path.join(dataDir, 'seed'), { recursive: true });

  const port = await freePort();
  const server = spawn(process.execPath, ['-r', 'ts-node/register', 'src/server.ts'], {
    cwd: REPOSITORY,
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port) },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  /** Stops the server and deletes the temporary data. */
  const stop = async () => {
    server.kill();
    await rm(dataDir, { recursive: true, force: true });
  };

  const store = new StoreClient({ baseUrl: `http://localhost:${port}` });
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!(await store.isHealthy())) {
    if (server.exitCode !== null || Date.now() > deadline) {
      await stop();
      throw new Error('The store server did not start');
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return { store, stop };
}

/** A port that is free right now, found by letting the system pick one for a moment. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer().once('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}
