import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The player hands a file to `afplay`: replaced here so that no test ever
// makes a sound, and so that what is handed over can be read.
const { execFile } = vi.hoisted(() => ({ execFile: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile }));

import { chimeFor, statusesOf } from '../src/sound/model';
import { chimePath, clampVolume, DEFAULT_VOLUME, playChime } from '../src/sound/player';
import type { Session, Status } from '../src/events/types';

const ROOT = join(__dirname, '..');

const session = (id: string, status: Status): Session => ({
  id, cwd: '/Users/dev/projet', project: 'projet', origin: 'vscode',
  status, toolCount: 0, lastEventAt: 0,
});

const map = (...pairs: Array<[string, Status]>): Map<string, Session> =>
  new Map(pairs.map(([id, s]) => [id, session(id, s)]));

const at = (...pairs: Array<[string, Status]>): Map<string, Status> => statusesOf(map(...pairs));

describe('chimeFor', () => {
  it('distinguishes the two events, for two different sounds', () => {
    expect(chimeFor(at(['s1', 'running']), at(['s1', 'waiting']))).toEqual({ event: 'waiting', sessionId: 's1' });
    expect(chimeFor(at(['s1', 'running']), at(['s1', 'done_unseen']))).toEqual({ event: 'done', sessionId: 's1' });
  });

  it('does not chime for transitions that happen on their own', () => {
    // A session goes from working to idle on its own: a chime at every such
    // step would become background noise, and so a dead signal.
    expect(chimeFor(at(['s1', 'running']), at(['s1', 'idle']))).toBeUndefined();
    expect(chimeFor(at(['s1', 'waiting']), at(['s1', 'running']))).toBeUndefined();
  });

  it('does not chime for a conversation marked unread by hand — nothing happened in it (19/11)', () => {
    const marked = new Map([['s1', { ...session('s1', 'done_unseen'), markedUnread: true as const }]]);
    expect(chimeFor(at(['s1', 'idle']), statusesOf(marked))).toBeUndefined();
    // Then it really finishes: that one rings.
    expect(chimeFor(statusesOf(marked), at(['s1', 'running']))).toBeUndefined();
    expect(chimeFor(at(['s1', 'running']), at(['s1', 'done_unseen']))).toEqual({ event: 'done', sessionId: 's1' });
  });

  it('does not chime when nothing changes', () => {
    expect(chimeFor(at(['s1', 'waiting']), at(['s1', 'waiting']))).toBeUndefined();
  });

  it('NEVER chimes on the first render', () => {
    // Otherwise the editor would chime on every window opening, for sessions
    // sometimes hours old.
    expect(chimeFor(undefined, at(['s1', 'waiting'], ['s2', 'done_unseen']))).toBeUndefined();
  });

  it('does not chime for a session we discover: we do not know where it came from', () => {
    expect(chimeFor(at(['s1', 'running']), at(['s1', 'running'], ['s2', 'waiting']))).toBeUndefined();
  });

  it('plays only one sound per tick, and « waiting for you » wins', () => {
    // Two simultaneous chimes are not heard any better than one; the one
    // that asks for something goes ahead of the one that merely informs.
    expect(chimeFor(at(['s1', 'running'], ['s2', 'running']), at(['s1', 'done_unseen'], ['s2', 'waiting']))?.event).toBe('waiting');
    expect(chimeFor(at(['s1', 'running'], ['s2', 'running']), at(['s1', 'waiting'], ['s2', 'done_unseen']))).toEqual({ event: 'waiting', sessionId: 's1' });
  });

  it('ignores a session that has disappeared', () => {
    expect(chimeFor(at(['s1', 'waiting']), at())).toBeUndefined();
  });
});

describe('the two chimes, shipped with the extension', () => {
  it('sit under the package, one per event', () => {
    expect(chimePath('/ext', 'waiting')).toBe(join('/ext', 'resources', 'sounds', 'Attente.wav'));
    expect(chimePath('/ext', 'done')).toBe(join('/ext', 'resources', 'sounds', 'Fin.wav'));
  });

  // The test that really counts: a chime naming a file the package does not
  // carry plays nothing, and the user would have no reason to suspect the
  // package rather than their speakers.
  it('name files the package really carries', async () => {
    for (const event of ['waiting', 'done'] as const) {
      const file = chimePath(ROOT, event);
      await expect(access(file), file).resolves.toBeUndefined();
    }
  });
});

describe('clampVolume', () => {
  it('brings the value back within bounds', () => {
    expect(clampVolume(0.3)).toBe(0.3);
    expect(clampVolume(-1)).toBe(0);
    expect(clampVolume(9)).toBe(1);
  });

  it('falls back to the default value, never to silence', () => {
    // A corrupted setting must not translate into "the sound no longer
    // works", which would send someone looking for the fault elsewhere.
    for (const bad of [undefined, null, 'fort', Number.NaN]) {
      expect(clampVolume(bad)).toBe(DEFAULT_VOLUME);
    }
  });
});

describe('playChime', () => {
  // Braces on purpose: `mockReset()` returns the mock, and a function returned
  // from `beforeEach` is taken for a cleanup hook — it would be called, with
  // no argument, after each test.
  beforeEach(() => {
    execFile.mockReset();
  });

  it('hands the chime of the event to afplay, at the given volume and never through a shell', () => {
    playChime('/ext', 'waiting', 0.4);
    expect(execFile).toHaveBeenCalledTimes(1);
    expect(execFile.mock.calls[0]?.slice(0, 2)).toEqual(['/usr/bin/afplay', ['-v', '0.4', chimePath('/ext', 'waiting')]]);
    playChime('/ext', 'done', 1);
    expect(execFile.mock.calls[1]?.[1]).toEqual(['-v', '1', chimePath('/ext', 'done')]);
  });

  it('launches nothing at volume zero: silence needs no process', () => {
    playChime('/ext', 'done', 0);
    expect(execFile).not.toHaveBeenCalled();
  });

  it('plays at the default volume when the setting is nonsense, rather than not at all', () => {
    playChime('/ext', 'done', Number.NaN);
    expect(execFile.mock.calls[0]?.[1]).toEqual(['-v', String(DEFAULT_VOLUME), chimePath('/ext', 'done')]);
  });

  it('never throws when afplay fails: a missed chime is not worth an error', () => {
    execFile.mockImplementation((_file: string, _args: string[], done: (err: Error | null) => void) => done(new Error('no audio device')));
    expect(() => playChime('/ext', 'waiting', 0.5)).not.toThrow();
    expect(execFile).toHaveBeenCalledTimes(1);
  });
});
