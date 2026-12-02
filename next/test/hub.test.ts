import { describe, expect, it } from 'vitest';
import { contentKey, Hub, type Client } from '../src/host/hub';
import type { HostMessage, Snapshot } from '../src/shared/protocol';

/** A snapshot told from another by what it lists — nothing in one says when it was built. */
const snap = (mark: string | number): Snapshot => ({ sessions: [], folders: [], unfiled: [String(mark)], artifacts: undefined, routines: undefined, closed: [], settings: { animate: true, persistent: true, expireTemporary: true, volume: 50 } });
const markOf = (s: Snapshot | undefined): string | undefined => s?.unfiled[0];

function client(): Client & { got: HostMessage[] } {
  const got: HostMessage[] = [];
  return { got, context: { surface: 'sidebar', language: 'en', version: '0', launch: 'l', languageChoice: 'auto' }, post: (m) => got.push(m) };
}

function hub(build: () => Promise<Snapshot>) {
  let trigger: () => void = () => undefined;
  let disposed = false;
  const logs: string[] = [];
  const h = new Hub({
    build,
    watch: (onChange) => {
      trigger = onChange;
      return { dispose: () => (disposed = true) };
    },
    log: (m) => logs.push(m),
  });
  return { h, logs, change: () => trigger(), isWatcherDisposed: () => disposed };
}

describe('Hub', () => {
  it('sends init first, then snapshots', async () => {
    let n = 0;
    const { h } = hub(async () => snap(++n));
    const c = client();
    await h.attach(c);
    await h.refresh();
    expect(c.got.map((m) => m.type)).toEqual(['init', 'snapshot']);
    expect(c.got[0]?.type === 'init' && markOf(c.got[0].snapshot)).toBe('1');
  });

  it('gives a late view the snapshot already built, without rebuilding', async () => {
    let builds = 0;
    const { h } = hub(async () => snap(++builds));
    await h.attach(client());
    const late = client();
    await h.attach(late);
    expect(builds).toBe(1);
    expect(late.got.map((m) => m.type)).toEqual(['init']);
  });

  it('coalesces a burst of changes into one extra build', async () => {
    let builds = 0;
    let release: () => void = () => undefined;
    const { h } = hub(
      () =>
        new Promise<Snapshot>((resolve) => {
          builds++;
          release = () => resolve(snap(builds));
        }),
    );
    const first = h.refresh();
    void h.refresh();
    void h.refresh();
    void h.refresh();
    release();
    await new Promise((r) => setTimeout(r, 0));
    release();
    await first;
    expect(builds).toBe(2);
  });

  it('keeps the last good snapshot when a build fails, and logs it', async () => {
    let fail = false;
    const { h, logs } = hub(async () => {
      if (fail) throw new Error('disk gone');
      return snap(1);
    });
    await h.refresh();
    fail = true;
    await h.refresh();
    expect(markOf(h.current)).toBe('1');
    expect(logs).toEqual(['snapshot failed: disk gone']);
  });

  it('inits a view that attached while no build had succeeded yet', async () => {
    let fail = true;
    const { h } = hub(async () => {
      if (fail) throw new Error('not yet');
      return snap(7);
    });
    const c = client();
    await h.attach(c);
    expect(c.got).toEqual([]);
    fail = false;
    await h.refresh();
    expect(c.got.map((m) => m.type)).toEqual(['init']);
  });

  it('stops posting to a detached view, and stops watching once disposed', async () => {
    const { h, isWatcherDisposed } = hub(async () => snap(1));
    const c = client();
    const handle = await h.attach(c);
    handle.dispose();
    await h.refresh();
    expect(c.got).toHaveLength(1);
    h.dispose();
    expect(isWatcherDisposed()).toBe(true);
  });

  it('does not send again a build that found nothing new: the views are only told it ended (16/11)', async () => {
    let said = 'a';
    const { h } = hub(async () => snap(said));
    const c = client();
    const heard: Array<string | undefined> = [];
    await h.attach(c);
    h.subscribe((s) => heard.push(markOf(s)));
    // The same list, built at another moment: nothing to draw again.
    await h.refresh();
    await h.refresh();
    expect(c.got.map((m) => m.type)).toEqual(['init', 'steady', 'steady']);
    expect(heard).toEqual(['a']);
    said = 'b';
    await h.refresh();
    expect(c.got.map((m) => m.type)).toEqual(['init', 'steady', 'steady', 'snapshot']);
    expect(heard).toEqual(['a', 'b']);
    // A view that arrives now still gets the whole of it, and the latest.
    const late = client();
    await h.attach(late);
    expect(late.got.map((m) => (m.type === 'init' ? markOf(m.snapshot) : m.type))).toEqual(['b']);
  });

  it('takes two builds that read the same thing for the same, and not one that reads something else', () => {
    const tokens = { input: 1, output: 1, cacheWrite: 0, cacheRead: 0 };
    const row = { id: 'a', project: 'p', tokens, subagentTokens: tokens, subagents: 0, busy: [], tail: [], lastAt: 5 };
    const built = (lastAt = 5): Snapshot => ({
      ...snap('a'),
      activity: { sessions: [{ ...row, lastAt }], feed: [] },
      processes: { bySession: { a: [{ pid: 7, label: 'vite', kind: 'work', elapsed: 30, rss: 1, depth: 0 }] } },
    });
    expect(contentKey(built())).toBe(contentKey(built()));
    expect(contentKey(built())).not.toBe(contentKey(built(6)));
    expect(contentKey(built())).not.toBe(contentKey({ ...built(), processes: { bySession: {} } }));
  });
});
