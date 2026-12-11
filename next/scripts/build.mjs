// Builds everything the package ships that is not a plain file: the two
// host bundles (host-options.mjs) and the web view, to ../dist/view.
import { build } from 'esbuild';
import { build as viteBuild } from 'vite';
import { installerOptions, mainOptions } from './host-options.mjs';

await Promise.all([build(mainOptions), build(installerOptions)]);
await viteBuild({ configFile: 'vite.config.ts', build: { outDir: '../../dist/view', emptyOutDir: true } });
