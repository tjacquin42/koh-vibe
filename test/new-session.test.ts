import { describe, expect, it } from 'vitest';
import { NEW_SESSION_WAIT_MS, newSessionAmong, openNewSession, type NewSessionDeps } from '../src/store/new-session';
import type { Session } from '../src/events/types';

const s = (id: string, over: Partial<Session> = {}): Session => ({
  id, cwd: '/Users/dev/projet', project: 'projet', origin: 'vscode', status: 'idle', toolCount: 0, lastEventAt: 100, ...over,
});
const map = (...rows: Session[]): Map<string, Session> => new Map(rows.map((r) => [r.id, r]));

describe('newSessionAmong — the conversation a click just opened', () => {
  it('is the one id that was not there before', () => {
    expect(newSessionAmong(new Set(['old']), map(s('old'), s('fresh')), () => true)).toBe('fresh');
  });

  it('is nothing while nothing new has shown up, or while the new one is not this window\'s', () => {
    expect(newSessionAmong(new Set(['old']), map(s('old')), () => true)).toBeUndefined();
    expect(newSessionAmong(new Set(), map(s('elsewhere', { cwd: '/other' })), (x) => x.cwd === '/Users/dev/projet')).toBeUndefined();
  });

  it('takes the earliest of several newcomers: the tab this window opened started first', () => {
    const rows = map(s('later', { startedAt: 300 }), s('first', { startedAt: 200 }), s('undated', { lastEventAt: 250 }));
    expect(newSessionAmong(new Set(), rows, () => true)).toBe('first');
  });
});

describe('openNewSession — a new conversation, filed where the click came from', () => {
  const START = 100_000;

  /** A window whose clock only moves when it waits, and whose spool gains `arrives` after so many looks. */
  function window(over: Partial<NewSessionDeps> = {}, arrives?: { after: number; session: Session }) {
    const log: string[] = [];
    let clock = START;
    let looks = 0;
    const deps: NewSessionDeps = {
      sessions: async () => {
        looks += 1;
        return arrives !== undefined && looks > arrives.after ? map(s('old'), arrives.session) : map(s('old'));
      },
      open: async (prompt) => {
        log.push(prompt === undefined ? 'open' : `open: ${prompt}`);
      },
      mine: (x) => x.cwd === '/Users/dev/projet',
      file: async (id, group) => {
        log.push(`file ${id} in ${group}`);
      },
      wait: async (ms) => {
        clock += ms;
      },
      now: () => clock,
      ...over,
    };
    return { deps, log, elapsed: () => clock - START };
  }

  it('opens a tab and waits for nothing when the click came from no folder', async () => {
    const { deps, log, elapsed } = window();
    expect(await openNewSession(undefined, undefined, deps)).toBe('opened');
    expect(log).toEqual(['open']);
    expect(elapsed()).toBe(0);
  });

  it('puts the start of a prompt in the new tab when one is given', async () => {
    const { deps, log } = window();
    await openNewSession(undefined, 'Folder rule — VIDEO', deps);
    expect(log).toEqual(['open: Folder rule — VIDEO']);
  });

  it('files the conversation in the folder as soon as its first hook names it', async () => {
    // Its id is only known through the spool: looked for until it shows up.
    const fresh = s('fresh', { lastEventAt: START + 500 });
    const { deps, log } = window({}, { after: 3, session: fresh });
    expect(await openNewSession('g1', undefined, deps)).toBe('filed');
    expect(log).toEqual(['open', 'file fresh in g1']);
  });

  it('never files one that was there before the click, started elsewhere, or spoke before the click', async () => {
    for (const other of [s('elsewhere', { cwd: '/other', lastEventAt: START + 500 }), s('stale', { lastEventAt: START - 60_000 })]) {
      const { deps, log } = window({}, { after: 1, session: other });
      expect(await openNewSession('g1', undefined, deps)).toBe('late');
      expect(log).toEqual(['open']);
    }
  });

  it('gives up once the wait is over, and says so', async () => {
    const { deps, elapsed } = window();
    expect(await openNewSession('g1', undefined, deps)).toBe('late');
    expect(elapsed()).toBeGreaterThanOrEqual(NEW_SESSION_WAIT_MS);
    expect(elapsed()).toBeLessThan(NEW_SESSION_WAIT_MS + 1_000);
  });

  it('says so when Claude Code has no command to open a conversation, and waits for nothing', async () => {
    const { deps, log, elapsed } = window({ open: async () => Promise.reject(new Error('command not found')) });
    expect(await openNewSession('g1', undefined, deps)).toBe('no-command');
    expect(log).toEqual([]);
    expect(elapsed()).toBe(0);
  });
});
