import { describe, expect, it } from 'vitest';
import { expire, TEMPORARY_TTL_MS, temporaryToExpire, type ExpireDeps } from '../src/store/temporary';
import type { Session } from '../src/events/types';

const NOW = 10 * TEMPORARY_TTL_MS;
const s = (id: string, over: Partial<Session> = {}): Session => ({
  id, cwd: '/Users/dev/projet', project: 'projet', origin: 'vscode', status: 'idle', toolCount: 0, lastEventAt: NOW - 2 * TEMPORARY_TTL_MS, ...over,
});
const ids = (rows: Session[]): string[] => rows.map((r) => r.id);
const nowhere = (): boolean => false;
const everywhere = (): boolean => true;

describe('temporaryToExpire — a conversation filed nowhere, quiet for a day', () => {
  it('removes an ended one: nothing runs behind it, no tab to close', () => {
    const plan = temporaryToExpire([s('old-ended', { endedAt: NOW - 2 * TEMPORARY_TTL_MS })], nowhere, nowhere, NOW);
    expect(ids(plan.remove)).toEqual(['old-ended']);
    expect(plan.close).toEqual([]);
  });

  it('closes an open one whose tab this window can tell apart', () => {
    const plan = temporaryToExpire([s('old-open')], nowhere, (id) => id === 'old-open', NOW);
    expect(ids(plan.close)).toEqual(['old-open']);
    expect(plan.remove).toEqual([]);
  });

  it('leaves an open one in the list when its tab cannot be found: never a tab without its row', () => {
    // Hiding it is what used to happen, and its tab stayed on screen with no
    // row left to reach or close it from.
    expect(temporaryToExpire([s('old-open')], nowhere, nowhere, NOW)).toEqual({ remove: [], close: [] });
  });

  it('closes the tab of a row hidden earlier — the orphans the old rule left behind', () => {
    const plan = temporaryToExpire([s('orphan', { hidden: true })], nowhere, everywhere, NOW);
    expect(ids(plan.close)).toEqual(['orphan']);
  });

  it('leaves a hidden row alone when there is no tab to close, or nothing runs behind it', () => {
    const rows = [s('hidden-open', { hidden: true }), s('hidden-ended', { hidden: true, endedAt: 0 })];
    expect(temporaryToExpire(rows, nowhere, nowhere, NOW)).toEqual({ remove: [], close: [] });
    expect(temporaryToExpire([rows[1]!], nowhere, everywhere, NOW)).toEqual({ remove: [], close: [] });
  });

  it('keeps a filed one whatever its age: the user sorted it', () => {
    const rows = [s('filed'), s('filed-ended', { endedAt: 0 })];
    expect(temporaryToExpire(rows, everywhere, everywhere, NOW)).toEqual({ remove: [], close: [] });
  });

  it('skips a dormant tab — no age to count', () => {
    expect(temporaryToExpire([s('dormant', { dormant: true, lastEventAt: 0 })], nowhere, everywhere, NOW)).toEqual({
      remove: [],
      close: [],
    });
  });

  it('closes a restored tab over a conversation quiet for a day: its age is the conversation\'s', () => {
    // An ended conversation whose tab the editor restored shows dormant, with
    // the spool's last activity (shownSession) — it used to be skipped forever.
    const plan = temporaryToExpire([s('restored', { dormant: true })], nowhere, (id) => id === 'restored', NOW);
    expect(ids(plan.close)).toEqual(['restored']);
    expect(plan.remove).toEqual([]);
  });

  it('keeps a restored tab that is younger than a day, or that this window cannot tell apart', () => {
    const young = s('young', { dormant: true, lastEventAt: NOW - TEMPORARY_TTL_MS + 1 });
    expect(temporaryToExpire([young], nowhere, everywhere, NOW)).toEqual({ remove: [], close: [] });
    expect(temporaryToExpire([s('lost', { dormant: true })], nowhere, nowhere, NOW)).toEqual({ remove: [], close: [] });
  });

  it('keeps a restored tab filed in a folder, whatever its age', () => {
    expect(temporaryToExpire([s('kept', { dormant: true })], everywhere, everywhere, NOW)).toEqual({ remove: [], close: [] });
  });

  it('is exactly the ttl: a day less a millisecond stays, a day and a millisecond goes', () => {
    const edge = (lastEventAt: number): Session[] =>
      temporaryToExpire([s('edge', { lastEventAt })], nowhere, everywhere, NOW).close;
    expect(ids(edge(NOW - TEMPORARY_TTL_MS))).toEqual([]);
    expect(ids(edge(NOW - TEMPORARY_TTL_MS - 1))).toEqual(['edge']);
  });

  it('takes another ttl when asked', () => {
    expect(ids(temporaryToExpire([s('x', { lastEventAt: NOW - 5000 })], nowhere, everywhere, NOW, 1000).close)).toEqual(['x']);
  });
});

describe('expire — what leaves with the day, carried out', () => {
  function window(over: Partial<ExpireDeps> = {}) {
    const log: string[] = [];
    const deps: ExpireDeps = {
      remove: async (id) => {
        log.push(`remove ${id}`);
      },
      closeTab: async (id) => {
        log.push(`close ${id}`);
        return true;
      },
      archive: async (session) => {
        log.push(`archive ${session.id}`);
      },
      ...over,
    };
    return { deps, log };
  }

  it('removes an ended conversation, and nothing else about it', async () => {
    const { deps, log } = window();
    expect(await expire({ remove: [s('ended')], close: [] }, deps)).toEqual(['ended']);
    expect(log).toEqual(['remove ended']);
  });

  it('closes the tab of an open one, files it under « recently closed », then removes it — in that order', async () => {
    // What the trash does once its tab is closed: the history first, or a
    // failure in between would leave no trace of the conversation at all.
    const { deps, log } = window();
    expect(await expire({ remove: [], close: [s('open')] }, deps)).toEqual(['open']);
    expect(log).toEqual(['close open', 'archive open', 'remove open']);
  });

  it('leaves in the list a conversation whose tab could not be closed: it goes with its tab, or not at all', async () => {
    const { deps, log } = window({ closeTab: async () => false });
    expect(await expire({ remove: [], close: [s('stuck')] }, deps)).toEqual([]);
    expect(log).toEqual([]);
  });

  it('says which rows are gone, the removed and the closed alike', async () => {
    const { deps } = window({ closeTab: async (id) => id !== 'stuck' });
    expect(await expire({ remove: [s('a')], close: [s('stuck'), s('b')] }, deps)).toEqual(['a', 'b']);
  });
});
