import { describe, expect, it } from 'vitest';
import { LOST_AFTER_MS, LOST_CHECK_MS, LostCheck, lostSessions } from '../src/claude/lost';
import type { LiveSession } from '../src/claude/registry';
import type { Origin, Session } from '../src/events/types';

const NOW = 10_000_000;
const QUIET = NOW - LOST_AFTER_MS - 1;

const session = (id: string, over: Partial<Session> = {}): Session => ({
  id, cwd: '/Users/dev/projet', project: 'projet', origin: 'vscode', status: 'running', toolCount: 3, lastEventAt: QUIET, ...over,
});
const live = (...ids: string[]): Map<string, LiveSession> =>
  new Map(ids.map((id, i) => [id, { pid: 100 + i, sessionId: id, cwd: '/Users/dev/projet', entrypoint: 'claude-vscode' }]));
const lost = (sessions: Session[], registry: Map<string, LiveSession>): string[] => lostSessions(sessions, registry, NOW).map((s) => s.id);

describe('lostSessions — a conversation whose process is gone and never said so', () => {
  it('finds the one the registry no longer lists, and leaves the one it does', () => {
    expect(lost([session('dead'), session('alive')], live('alive'))).toEqual(['dead']);
  });

  it('covers a headless run as well as an editor conversation: both register', () => {
    expect(lost([session('batch', { origin: 'sdk' })], live('other'))).toEqual(['batch']);
  });

  it('never concludes for a terminal conversation: those do not register, alive or not', () => {
    for (const origin of ['terminal', 'desktop', 'unknown'] satisfies Origin[]) {
      expect(lost([session('t', { origin })], live('other')), origin).toEqual([]);
    }
  });

  it('concludes nothing from an empty registry: an older Claude Code keeps none', () => {
    expect(lost([session('dead')], live())).toEqual([]);
  });

  it('waits before concluding: a process starting, or its last hook still on its way', () => {
    expect(lost([session('fresh', { lastEventAt: NOW - LOST_AFTER_MS })], live('other'))).toEqual([]);
    expect(lost([session('quiet', { lastEventAt: NOW - LOST_AFTER_MS - 1 })], live('other'))).toEqual(['quiet']);
  });

  it('leaves an ended conversation alone: it has already been told', () => {
    expect(lost([session('ended', { endedAt: QUIET })], live('other'))).toEqual([]);
  });

  it('counts a hidden one too: its file was only kept because its process ran', () => {
    expect(lost([session('hidden', { hidden: true })], live('other'))).toEqual(['hidden']);
  });
});

describe('LostCheck — the look at the registry, at its own pace', () => {
  function check(over: { live?: () => Promise<Map<string, LiveSession>>; tell?: (s: Session) => Promise<void> } = {}) {
    const state = { now: NOW, looks: 0, told: [] as string[] };
    const lostCheck = new LostCheck({
      live:
        over.live ??
        (async () => {
          state.looks += 1;
          return live('alive');
        }),
      tell: over.tell ?? (async (s) => void state.told.push(s.id)),
      now: () => state.now,
    });
    return { lostCheck, state };
  }

  it('tells each conversation whose process is gone, and no other', async () => {
    const { lostCheck, state } = check();
    await lostCheck.look([session('dead'), session('alive'), session('gone too')]);
    expect(state.told).toEqual(['dead', 'gone too']);
  });

  it('asks the registry once a minute, however often the list is drawn', async () => {
    const { lostCheck, state } = check();
    await lostCheck.look([session('dead')]);
    state.now += LOST_CHECK_MS - 1;
    await lostCheck.look([session('dead')]);
    expect(state.looks).toBe(1);
    state.now += 1;
    await lostCheck.look([session('dead')]);
    expect(state.looks).toBe(2);
  });

  it('looks at once when asked to, whatever the pace', async () => {
    const { lostCheck, state } = check();
    await lostCheck.look([]);
    lostCheck.soon();
    await lostCheck.look([]);
    expect(state.looks).toBe(2);
  });

  it('concludes nothing, and does not fail, when the registry cannot be read or the spool written', async () => {
    const unreadable = check({ live: async () => Promise.reject(new Error('EACCES')) });
    await expect(unreadable.lostCheck.look([session('dead')])).resolves.toBeUndefined();
    expect(unreadable.state.told).toEqual([]);
    const unwritable = check({ tell: async () => Promise.reject(new Error('ENOSPC')) });
    await expect(unwritable.lostCheck.look([session('dead')])).resolves.toBeUndefined();
  });
});
