import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, type FSWatcher } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchFolder } from '../src/lib/folder-watch';

// `watch` is replaced for the one thing the real one cannot be made to do on
// demand: fail. Everything else here listens to a real folder.
const { watchOverride } = vi.hoisted(() => ({ watchOverride: { current: undefined as (() => FSWatcher) | undefined } }));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const watch = ((...args: Parameters<typeof actual.watch>) =>
    watchOverride.current !== undefined ? watchOverride.current() : actual.watch(...args)) as typeof actual.watch;
  return { ...actual, watch };
});

let dir: string;
let stops: Array<{ dispose(): void }>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'koh-watch-'));
  stops = [];
});

afterEach(() => {
  for (const s of stops) s.dispose();
  watchOverride.current = undefined;
  rmSync(dir, { recursive: true, force: true });
});

/** A watch whose calls are told apart: what the folder said, and what was called for either reason. */
function listening(folder: string, options: { everyMs?: number; recursive?: boolean; only?: string } = {}): { heard: string[]; calls: () => number } {
  const heard: string[] = [];
  let calls = 0;
  stops.push(
    watchFolder(folder, () => (calls += 1), {
      everyMs: options.everyMs ?? 60_000,
      recursive: options.recursive ?? false,
      relevant: (relative) => {
        heard.push(relative ?? '');
        return options.only === undefined || relative === options.only;
      },
    }),
  );
  return { heard, calls: () => calls };
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Writes a file again until the watch has said so. A watch set a moment ago
 * may not be listening yet — the system starts it in its own time — so one
 * write proves nothing either way.
 */
async function writeUntilHeard(path: string, heard: () => boolean): Promise<void> {
  let n = 0;
  await vi.waitFor(
    () => {
      writeFileSync(path, String((n += 1)));
      expect(heard()).toBe(true);
    },
    { timeout: 4_000, interval: 20 },
  );
}

describe('watchFolder', () => {
  it('calls back when something moves in the folder', async () => {
    const w = listening(dir);
    await writeUntilHeard(join(dir, 'a.json'), () => w.heard.includes('a.json'));
    expect(w.calls()).toBeGreaterThan(0);
  });

  it('calls back on its timer too, whatever was heard: a watcher can miss a change and say nothing', async () => {
    // Nothing the folder says counts here: every call is the timer's.
    const w = listening(dir, { everyMs: 15, only: 'no such file' });
    await vi.waitFor(() => expect(w.calls()).toBeGreaterThanOrEqual(2));
  });

  it('keeps only the changes that count', async () => {
    const w = listening(dir, { only: 'yes.json' });
    await writeUntilHeard(join(dir, 'no.json'), () => w.heard.includes('no.json'));
    expect(w.calls()).toBe(0);
    await writeUntilHeard(join(dir, 'yes.json'), () => w.heard.includes('yes.json'));
    expect(w.calls()).toBeGreaterThan(0);
  });

  it('hears the folders under it when asked to', async () => {
    mkdirSync(join(dir, 'sessions'));
    const w = listening(dir, { recursive: true });
    await writeUntilHeard(join(dir, 'sessions', 'a.json'), () => w.heard.includes(join('sessions', 'a.json')));
  });

  it('starts listening once the folder is there', async () => {
    const later = join(dir, 'requests');
    const w = listening(later, { everyMs: 15 });
    await pause(40);
    mkdirSync(later);
    await writeUntilHeard(join(later, 'a.json'), () => w.heard.includes('a.json'));
  });

  it('listens again after its watcher failed, instead of bringing the extension host down', async () => {
    const made: EventEmitter[] = [];
    watchOverride.current = () => {
      const fake = Object.assign(new EventEmitter(), { close: () => undefined });
      made.push(fake);
      return fake as unknown as FSWatcher;
    };
    listening(dir, { everyMs: 15 });
    expect(made).toHaveLength(1);

    // An emitter with nobody listening for 'error' throws it.
    expect(() => made[0]?.emit('error', new Error('EPERM'))).not.toThrow();

    await vi.waitFor(() => expect(made).toHaveLength(2));
  });

  it('is silent once stopped', async () => {
    const w = listening(dir, { everyMs: 15 });
    await vi.waitFor(() => expect(w.calls()).toBeGreaterThan(0));
    for (const s of stops.splice(0)) s.dispose();
    const before = w.calls();
    writeFileSync(join(dir, 'a.json'), '{}');
    await pause(60);
    expect(w.calls()).toBe(before);
  });
});
