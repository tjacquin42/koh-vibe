/**
 * The installer as a command: what « Install hooks » runs in a terminal
 * (`node out/install-hooks.cjs [--uninstall]`), bundled into one file at
 * build time. Everything it does is in cli.ts; this only hands it the
 * process.
 */
import { join } from 'node:path';
import { runInstaller } from './cli';

process.exitCode = runInstaller(process.argv.slice(2), {
  env: process.env,
  // The bundle sits in out/, one level under the package's root.
  packageRoot: join(__dirname, '..'),
  log: (line) => console.log(line),
  error: (line) => console.error(line),
  now: () => Date.now(),
});
