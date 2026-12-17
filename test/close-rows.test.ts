import { describe, expect, it } from 'vitest';
import { forgetRow, removeRow, type RowDeps } from '../src/close/rows';
import type { Session } from '../src/events/types';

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

/** What happened, in order — the order is part of the rule. */
function rows(onDisk: Session | undefined, restored: Session | undefined) {
  const log: string[] = [];
  const deps: RowDeps = {
    tabs: {
      dormantOf: () => restored,
      dismiss: (id) => void log.push(`dismiss:${id}`),
    },
    read: async () => onDisk,
    removeFile: async (id) => void log.push(`removeFile:${id}`),
    hide: async (id) => void log.push(`hide:${id}`),
    render: async () => void log.push('render'),
  };
  return { deps, log };
}

describe('removeRow — the row of a tab just closed', () => {
  it('marks the conversation dismissed before its file goes: a removed file is what the rescan brings back', async () => {
    const { deps, log } = rows(session(), undefined);
    await removeRow('s1', deps);
    expect(log).toEqual(['dismiss:s1', 'removeFile:s1', 'render']);
  });
});

describe('forgetRow — off the list, closing nothing', () => {
  it('hides an open conversation rather than removing it: its process would bring the file back', async () => {
    const { deps, log } = rows(session(), undefined);
    await forgetRow('s1', deps);
    expect(log).toEqual(['hide:s1', 'render']);
  });

  it('removes an ended one for good, and keeps it from coming back', async () => {
    const { deps, log } = rows(session({ endedAt: 5 }), undefined);
    await forgetRow('s1', deps);
    expect(log).toEqual(['dismiss:s1', 'removeFile:s1', 'render']);
  });

  it('takes a restored tab with no file out of this window\'s memory', async () => {
    const { deps, log } = rows(undefined, session({ dormant: true }));
    await forgetRow('s1', deps);
    expect(log).toEqual(['dismiss:s1', 'render']);
  });

  it('removes the ended file a restored tab sat over', async () => {
    const { deps, log } = rows(session({ endedAt: 5 }), session({ dormant: true }));
    await forgetRow('s1', deps);
    expect(log).toEqual(['dismiss:s1', 'removeFile:s1', 'render']);
  });

  it('hides a conversation at work whose tab this window still remembers as restored', async () => {
    // The memory of a restored tab is only as fresh as the last stock taken:
    // its tab woken since, the conversation has an open state file — and that
    // is what tells. Trusting the memory left the row where it was.
    const { deps, log } = rows(session({ status: 'running' }), session({ dormant: true }));
    await forgetRow('s1', deps);
    expect(log).toEqual(['hide:s1', 'render']);
  });

  it('draws again even when there was nothing left to take off', async () => {
    const { deps, log } = rows(undefined, undefined);
    await forgetRow('s1', deps);
    expect(log).toEqual(['render']);
  });
});
