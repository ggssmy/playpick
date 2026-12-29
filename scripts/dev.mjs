import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const server = await createServer({
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
});
await server.listen();

const devUrl = server.resolvedUrls?.local?.[0] || 'http://127.0.0.1:5173/';
console.log(`\n  PlayPick dev server: ${devUrl}`);

const env = { ...process.env, VITE_DEV_SERVER_URL: devUrl };
// The harness that runs this command may set this. Electron would otherwise
// start as plain Node instead of opening the desktop window.
delete env.ELECTRON_RUN_AS_NODE;

const extraArgs = process.argv.slice(2);
const child = spawn(electronPath, ['.', ...extraArgs], {
  cwd: process.cwd(),
  env,
  stdio: 'inherit',
});

let closing = false;
async function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  try {
    await server.close();
  } catch {
    // The dev server may already be closed.
  }
  process.exit(code);
}

child.on('error', async (error) => {
  console.error(`无法启动 Electron: ${error.message}`);
  await shutdown(1);
});

child.on('exit', async (code) => {
  await shutdown(code ?? 0);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) child.kill();
  });
}
