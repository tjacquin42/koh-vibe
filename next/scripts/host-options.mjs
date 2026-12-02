// The esbuild options for what runs in the extension host, shared by the
// one-shot build and the watch mode of `pnpm dev`. Two bundles, both at the
// package's root, where the manifest and .vscodeignore expect them:
//
// - out/main.js — the extension itself: the entry that picks the interface
//   (src/host/main.ts), the engine it runs (../src) bundled in;
// - out/install-hooks.cjs — the installer « Install hooks » runs in a
//   terminal (../src/hooks/install-main.ts), on its own because it runs in a
//   `node` of its own, outside the editor.
const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  logLevel: 'info',
};

export const mainOptions = { ...common, entryPoints: ['src/host/main.ts'], outfile: '../out/main.js', external: ['vscode'] };

export const installerOptions = { ...common, entryPoints: ['../src/hooks/install-main.ts'], outfile: '../out/install-hooks.cjs' };
