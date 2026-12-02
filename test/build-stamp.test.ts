import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { releaseLabel, versionLabel } from '../src/ui/version';

const ROOT = join(__dirname, '..');

/**
 * The whole chain from the manifest to the label the view shows, run for real.
 *
 * The failure this guards against happened, and it was silent: a version
 * carrying anything beyond `x.y.z` is refused by `stamp-build.cjs` — rightly,
 * it will not invent a number it does not trust — so `build-info.json` comes
 * out with no version at all and the view falls back to « no version ». Nothing
 * fails, nothing is logged, and the badge simply stops showing a number.
 *
 * Running the real script is the point. A test that re-stated the script's own
 * rule would agree with a copy of it, not with the script.
 */
describe('the build stamp', () => {
  it('carries a version, so the view has one to show', async () => {
    // Rewrites `build-info.json`, which is exactly what `pnpm build` does
    // before every test run anyway.
    execFileSync('node', ['scripts/stamp-build.cjs'], { cwd: ROOT, stdio: 'ignore' });
    const stamp: unknown = JSON.parse(await readFile(join(ROOT, 'build-info.json'), 'utf8'));

    expect(releaseLabel(stamp)).toBeDefined();
    expect(versionLabel(stamp)).not.toContain('no version');
  });

  it('names the version of the manifest, which is the source of truth', async () => {
    const manifest: unknown = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
    const version = (manifest as { version?: unknown }).version;
    const stamp: unknown = JSON.parse(await readFile(join(ROOT, 'build-info.json'), 'utf8'));

    expect(releaseLabel(stamp)).toContain(String(version));
  });
});

describe('what lights the build marker', () => {
  // The script is run, not imported, by the build: loading it for its rule must not stamp anything.
  const loaded: unknown = createRequire(join(ROOT, 'package.json'))('./scripts/stamp-build.cjs');
  const isPackaged = (path: string): boolean => {
    if (typeof loaded !== 'object' || loaded === null || !('isPackaged' in loaded) || typeof loaded.isPackaged !== 'function') {
      throw new Error('stamp-build.cjs does not export isPackaged');
    }
    return loaded.isPackaged(path) === true;
  };

  it('is everything the two bundles and the view are built from, and what ships as it is', () => {
    for (const path of [
      'src/extension.ts',
      'next/src/host/main.ts',
      'next/view/src/App.tsx',
      'next/view/index.html',
      'next/vite.config.ts',
      'next/scripts/host-options.mjs',
      'next/package.json',
      'next/pnpm-lock.yaml',
      'skill/koh-vibe/SKILL.md',
      'resources/sounds/Fin.wav',
      'l10n/bundle.l10n.fr.json',
      'package.json',
    ]) {
      expect(isPackaged(path), path).toBe(true);
    }
  });

  it('is not what only tests, documents or serves development', () => {
    for (const path of ['test/extension.test.ts', 'next/test/snapshot.test.ts', 'next/view/test/dnd.test.ts', 'next/scripts/dev.mjs', 'README.md', '.github/workflows/ci.yml', 'docs/notes.md']) {
      expect(isPackaged(path), path).toBe(false);
    }
  });
});
