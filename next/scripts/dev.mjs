// Everything F5 needs, in one process: the extension's bundle in watch mode,
// the installer built once, and the Vite server for the view. The two marker
// lines are what the "dev" task in .vscode/tasks.json waits for before it
// starts the development host, so "ready" is only printed once the first
// bundle is on disk and Vite is listening.
import { build, context } from 'esbuild';
import { createServer } from 'vite';
import { installerOptions, mainOptions } from './host-options.mjs';

console.log('koh-vibe: starting');

await build(installerOptions);
const host = await context({ ...mainOptions, sourcemap: true });
await host.rebuild();
await host.watch();

const server = await createServer({ configFile: 'vite.config.ts' });
await server.listen();
server.printUrls();
console.log('koh-vibe: ready');

const stop = async () => {
  await host.dispose();
  await server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
