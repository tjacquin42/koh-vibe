import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import type { ClosedEntry } from '../src/closed/model';
import { sessionRow } from '../src/commands';
import type { Session } from '../src/events/types';
import { registerSessionCommands, type SessionCommandDeps } from '../src/ui/session-commands';
import { clipboardWrites, registeredCommands } from './stubs/vscode';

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

/** A row as the new views hand it over (src/commands.ts) — the classic tree's own rows carry the same. */
const row = sessionRow;

let log: string[];
let disposables: vscode.Disposable[];

interface World {
  shown?: Session;
  restored?: Session;
  onDisk?: Session;
}

function register(world: World, over: Partial<SessionCommandDeps> = {}): void {
  disposables = registerSessionCommands({
    shown: () => world.shown,
    restored: () => world.restored,
    read: async () => world.onDisk,
    click: {
      revealTab: async (id) => {
        log.push(`reveal:${id}`);
        return false;
      },
      hasTranscript: async () => false,
      bringBack: async (entry) => void log.push(`bringBack:${entry.id}`),
      filed: async () => () => true,
      remove: async (id) => void log.push(`remove:${id}`),
      acknowledge: async (s) => void log.push(`acknowledge:${s.id}`),
      request: async (s) => void log.push(`request:${s.id}:${s.title ?? ''}`),
    },
    markUnread: async (s) => void log.push(`unread:${s.id}:${s.cwd}`),
    requestSleep: async (s) => void log.push(`sleep:${s.id}`),
    requestClose: async (s) => void log.push(`close:${s.id}`),
    archive: async (s) => void log.push(`archive:${s.id}`),
    forget: async (id) => void log.push(`forget:${id}`),
    ...over,
  });
}

const run = (command: string, ...args: unknown[]): unknown => {
  const found = registeredCommands.find((c) => c.command === command);
  if (found === undefined) throw new Error(`${command} was not registered`);
  return found.callback(...args);
};

/** Answers every modal question with its button — or closes it without one. */
const answer = (yes: boolean) =>
  vi.spyOn(vscode.window, 'showWarningMessage').mockImplementation(async (...args: unknown[]) => (yes ? (args.at(-1) as never) : undefined));

beforeEach(() => {
  log = [];
  registeredCommands.length = 0;
  clipboardWrites.length = 0;
  vi.restoreAllMocks();
});

afterEach(() => {
  for (const d of disposables) d.dispose();
});

describe('a click on a conversation, by its id', () => {
  it('takes the conversation as the list shows it, with the title only its transcript gives', async () => {
    register({ shown: session({ title: 'From the transcript' }), onDisk: session() });
    await run('kohVibe.focusSessionById', 's1');
    expect(log.sort()).toEqual(['acknowledge:s1', 'request:s1:From the transcript']);
  });

  it('knows a restored tab the list has not shown yet: read from disk alone it would look closed, or not exist', async () => {
    register({ restored: session({ dormant: true }) });
    const said = vi.spyOn(vscode.window, 'showInformationMessage');
    await run('kohVibe.focusSessionById', 's1');
    // Brought forward by its place — and, when that fails, a word rather than a second tab.
    expect(log).toEqual(['reveal:s1']);
    expect(String(said.mock.calls[0]?.[0])).toContain('restored tab');
  });

  it('takes a conversation at work for what its file says, whatever the window remembers of a restored tab', async () => {
    register({ restored: session({ dormant: true }), onDisk: session({ status: 'running' }) });
    await run('kohVibe.focusSessionById', 's1');
    expect(log.sort()).toEqual(['acknowledge:s1', 'request:s1:']);
  });

  it('does nothing for an id it does not know, or for what is not an id', async () => {
    register({});
    await run('kohVibe.focusSessionById', 'nope');
    await run('kohVibe.focusSessionById', { id: 's1' });
    expect(log).toEqual([]);
  });

  it('says an ended conversation that never got a message has nothing to resume', async () => {
    register({});
    const said = vi.spyOn(vscode.window, 'showInformationMessage');
    await run('kohVibe.focusSession', session({ endedAt: 5, title: 'Empty one' }));
    expect(String(said.mock.calls[0]?.[0])).toContain('never got a message');
    expect(String(said.mock.calls[0]?.[0])).toContain('Empty one');
  });
});

describe('the commands of a conversation row', () => {
  it('mark it unread where it lives, and leave an unknown row alone', async () => {
    register({ onDisk: session({ cwd: '/elsewhere' }) });
    await run('kohVibe.markUnread', row('s1'));
    await run('kohVibe.markUnread', { kind: 'group', group: { id: 's1' } });
    expect(log).toEqual(['unread:s1:/elsewhere']);
  });

  it('put it to sleep at once when nothing is cut, and only after a yes when it works or waits', async () => {
    register({ onDisk: session() });
    const asked = answer(false);
    await run('kohVibe.sleepSession', row('s1'));
    expect(asked).not.toHaveBeenCalled();
    expect(log).toEqual(['sleep:s1']);

    log = [];
    for (const d of disposables) d.dispose();
    registeredCommands.length = 0;
    register({ onDisk: session({ status: 'running', title: 'At work' }) });
    await run('kohVibe.sleepSession', row('s1'));
    expect(String(asked.mock.calls[0]?.[0])).toContain('At work');
    expect(log).toEqual([]);
    answer(true);
    await run('kohVibe.sleepSession', row('s1'));
    expect(log).toEqual(['sleep:s1']);
  });

  it('do not put to sleep what is asleep already, or gone', async () => {
    register({ onDisk: session({ endedAt: 5 }) });
    await run('kohVibe.sleepSession', row('s1'));
    expect(log).toEqual([]);
  });

  it('say so when the sleep or the close could not be asked', async () => {
    const failing = async (): Promise<void> => Promise.reject(new Error('no spool'));
    register({ onDisk: session({ title: 'Stuck' }) }, { requestSleep: failing, requestClose: failing });
    const said = vi.spyOn(vscode.window, 'showErrorMessage');
    await run('kohVibe.sleepSession', row('s1'));
    await run('kohVibe.closeSession', row('s1'));
    expect(said.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringContaining('could not put « Stuck » to sleep'), expect.stringContaining('could not close « Stuck »')]);
  });

  it('close a working conversation only after a yes that names it', async () => {
    register({ onDisk: session({ status: 'waiting', title: 'Asking' }) });
    const asked = answer(false);
    await run('kohVibe.closeSession', row('s1'));
    expect(String(asked.mock.calls[0]?.[0])).toContain('Close « Asking »');
    expect(log).toEqual([]);
    answer(true);
    await run('kohVibe.closeSession', row('s1'));
    expect(log).toEqual(['close:s1']);
  });

  it('close a restored tab nobody has woken without a question, whatever its file was left saying', async () => {
    // Its editor quit while it was waiting: the file says so, and nothing runs behind the tab.
    register({ restored: session({ dormant: true }), onDisk: session({ endedAt: 5, endedStatus: 'waiting' }) });
    const asked = answer(false);
    await run('kohVibe.closeSession', row('s1'));
    expect(asked).not.toHaveBeenCalled();
    // The tab is the thing to close — not the ended file to archive and forget.
    expect(log).toEqual(['close:s1']);
  });

  it('ask before closing a conversation at work whose tab this window still remembers as restored', async () => {
    // Woken since the last stock was taken: the state file is open, and it tells.
    register({ restored: session({ dormant: true }), onDisk: session({ status: 'running', title: 'Woken' }) });
    const asked = answer(false);
    await run('kohVibe.closeSession', row('s1'));
    expect(String(asked.mock.calls[0]?.[0])).toContain('Close « Woken »');
    expect(log).toEqual([]);
  });

  it('put a restored tab nobody has woken to sleep without a question, as this window\'s own', async () => {
    register({ restored: session({ dormant: true, cwd: '/this-window' }), onDisk: session({ endedAt: 5, endedStatus: 'waiting', cwd: '/elsewhere' }) }, {
      requestSleep: async (s) => void log.push(`sleep:${s.id}:${s.cwd}`),
    });
    const asked = answer(false);
    await run('kohVibe.sleepSession', row('s1'));
    expect(asked).not.toHaveBeenCalled();
    // Sent as the tab, which sits here — not as the file, which says where the conversation last worked.
    expect(log).toEqual(['sleep:s1:/this-window']);
  });

  it('bring a closed conversation back', async () => {
    register({});
    const entry: ClosedEntry = { id: 'c1', cwd: '/w', project: 'w', origin: 'vscode', closedAt: 5 };
    await run('kohVibe.reopenSession', entry);
    expect(log).toEqual(['bringBack:c1']);
  });

  it('copy the id of a row of either list, and leave the clipboard alone for any other row', async () => {
    register({});
    await run('kohVibe.copySessionId', row('s1'));
    await run('kohVibe.copySessionId', { kind: 'entry', entry: { id: 'c1' } });
    await run('kohVibe.copySessionId', { kind: 'group', group: { id: 'g1' } });
    expect(clipboardWrites).toEqual(['s1', 'c1']);
  });

  it('take a conversation off the list, and say so when that failed', async () => {
    register({});
    await run('kohVibe.forgetSession', row('s1'));
    expect(log).toEqual(['forget:s1']);
    for (const d of disposables) d.dispose();
    registeredCommands.length = 0;
    register({}, { forget: async () => Promise.reject(new Error('read-only')) });
    const said = vi.spyOn(vscode.window, 'showErrorMessage');
    await run('kohVibe.forgetSession', row('s1'));
    expect(String(said.mock.calls[0]?.[0])).toContain('could not be removed');
  });
});
