import { describe, expect, it } from 'vitest';
import type { Session } from '../src/events/types';
import { clickSession, type ClickDeps } from '../src/focus/click';

const session = (over: Partial<Session> = {}): Session => ({
  id: 's1',
  cwd: '/w',
  project: 'w',
  origin: 'vscode',
  status: 'idle',
  toolCount: 0,
  lastEventAt: 0,
  ...over,
});

function click(over: Partial<ClickDeps> = {}) {
  const log: string[] = [];
  const deps: ClickDeps = {
    revealTab: async (id) => {
      log.push(`reveal:${id}`);
      return true;
    },
    hasTranscript: async () => true,
    bringBack: async (entry) => void log.push(`bringBack:${JSON.stringify(entry)}`),
    filed: async () => () => false,
    remove: async (id) => void log.push(`remove:${id}`),
    acknowledge: async (s) => void log.push(`acknowledge:${s.id}`),
    request: async (s) => void log.push(`request:${s.id}`),
    ...over,
  };
  return { deps, log };
}

describe('clickSession — a click on a conversation', () => {
  it('brings a restored tab to the front by its place, and asks Claude Code nothing', async () => {
    const { deps, log } = click();
    expect(await clickSession(session({ dormant: true }), deps)).toBe('revealed');
    // Its command would open the conversation a second time, or a blank one.
    expect(log).toEqual(['reveal:s1']);
  });

  it('says a restored tab could not be told apart, when it cannot or when showing it fails', async () => {
    for (const revealTab of [async () => false, async () => Promise.reject(new Error('no such command'))]) {
      const { deps, log } = click({ revealTab });
      expect(await clickSession(session({ dormant: true }), deps)).toBe('unlocated');
      expect(log).toEqual([]);
    }
  });

  it('brings an ended conversation back, as the closed entry its end would have left', async () => {
    const { deps, log } = click();
    expect(await clickSession(session({ endedAt: 42, title: 'A title', branch: 'main' }), deps)).toBe('reopening');
    expect(log).toEqual([`bringBack:${JSON.stringify({ id: 's1', cwd: '/w', project: 'w', origin: 'vscode', closedAt: 42, branch: 'main', title: 'A title' })}`]);
  });

  it('removes an ended conversation that never got a message, unless a folder holds it', async () => {
    const loose = click({ hasTranscript: async () => false });
    expect(await clickSession(session({ endedAt: 42 }), loose.deps)).toBe('empty');
    expect(loose.log).toEqual(['remove:s1']);
    const filed = click({ hasTranscript: async () => false, filed: async () => (id) => id === 's1' });
    expect(await clickSession(session({ endedAt: 42 }), filed.deps)).toBe('empty');
    expect(filed.log).toEqual([]);
  });

  it('acknowledges a live conversation and asks for its tab', async () => {
    const { deps, log } = click();
    expect(await clickSession(session({ status: 'done_unseen' }), deps)).toBe('focused');
    expect(log.sort()).toEqual(['acknowledge:s1', 'request:s1']);
  });

  it('asks for the tab even when the acknowledgement cannot be written, and the other way round', async () => {
    const failing = async (): Promise<void> => Promise.reject(new Error('spool not writable'));
    const noAck = click({ acknowledge: failing });
    expect(await clickSession(session(), noAck.deps)).toBe('focused');
    expect(noAck.log).toEqual(['request:s1']);
    const noTab = click({ request: failing });
    expect(await clickSession(session(), noTab.deps)).toBe('focused');
    expect(noTab.log).toEqual(['acknowledge:s1']);
  });
});
