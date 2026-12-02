import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dormantSessions, mergeDormant, parseEditorMemento, readEditorMemento, readStateItem, shownSession, tabSession, type ClaudeTab } from '../src/claude/dormant';
import type { Session } from '../src/events/types';

/**
 * The editor's memento, as VSCode persists it: the grid of editor groups, each
 * editor an `{ id, value }` pair whose `value` is a JSON string, and inside a
 * Claude panel's value a `state` that is a JSON string again — with the
 * session id the Claude Code extension put there for its own restore.
 */
function memento(editors: Array<Record<string, unknown>>): string {
  return JSON.stringify({
    'editorpart.state': {
      serializedGrid: {
        root: { type: 'branch', data: [{ type: 'leaf', data: { id: 3, editors } }] },
        orientation: 1,
      },
    },
  });
}

const claudeTab = (title: string, sessionID: string | undefined, providedId = 'claudeVSCodePanel') => ({
  id: 'workbench.editors.webviewInput',
  value: JSON.stringify({
    origin: '73dfea24-b595-4bf5-bd4e-5a1ef64a96ff',
    viewType: `mainThreadWebview-${providedId}`,
    providedId,
    title,
    state: sessionID === undefined ? undefined : JSON.stringify({ isFullEditor: false, sessionID }),
  }),
});

const fileTab = { id: 'workbench.editors.files.fileEditorInput', value: JSON.stringify({ resourceJSON: { path: '/Users/dev/projet/a.ts' } }) };

const ID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('parseEditorMemento', () => {
  it('finds every Claude panel with its session id and title, and nothing else', () => {
    const raw = memento([claudeTab('#EDN monitoring', ID_A), fileTab, claudeTab('Telegram Alert', ID_B)]);
    expect(parseEditorMemento(raw)).toEqual<ClaudeTab[]>([
      { sessionId: ID_A, title: '#EDN monitoring', group: 0, index: 0 },
      // Index 2: the file tab in between counts, it is a tab of the group too.
      { sessionId: ID_B, title: 'Telegram Alert', group: 0, index: 2 },
    ]);
  });

  it('ranks the groups in grid order, so a tab can be found again in `tabGroups.all`', () => {
    const raw = JSON.stringify({
      'editorpart.state': {
        serializedGrid: {
          root: {
            type: 'branch',
            data: [
              { type: 'leaf', data: { id: 1, editors: [fileTab, claudeTab('left', ID_A)] } },
              { type: 'branch', data: [{ type: 'leaf', data: { id: 2, editors: [claudeTab('right', ID_B)] } }] },
            ],
          },
        },
      },
    });
    expect(parseEditorMemento(raw)).toEqual<ClaudeTab[]>([
      { sessionId: ID_A, title: 'left', group: 0, index: 1 },
      { sessionId: ID_B, title: 'right', group: 1, index: 0 },
    ]);
  });

  it('skips a panel without a usable session id, and other webviews', () => {
    const raw = memento([claudeTab('no state', undefined), claudeTab('bad id', '../etc'), claudeTab('other', ID_A, 'somethingElse')]);
    expect(parseEditorMemento(raw)).toEqual([]);
  });

  it('reads garbage as no tab at all, never as an error', () => {
    expect(parseEditorMemento('not json')).toEqual([]);
    expect(parseEditorMemento('{}')).toEqual([]);
    expect(parseEditorMemento(memento([{ id: 'workbench.editors.webviewInput', value: '{ broken' }]))).toEqual([]);
  });
});

describe('dormantSessions', () => {
  const tabs: ClaudeTab[] = [
    { sessionId: ID_A, title: '#EDN monitoring', group: 0, index: 0 },
    { sessionId: ID_B, title: 'Telegram Alert', group: 0, index: 1 },
  ];

  it('turns a restored tab that nobody has woken into a dormant session, filed by id', () => {
    const out = dormantSessions(tabs, new Set(['#EDN monitoring', 'Telegram Alert']), new Set([ID_B]), '/Users/dev/projet');
    expect(out).toEqual([
      {
        id: ID_A, cwd: '/Users/dev/projet', project: 'projet', origin: 'vscode', status: 'idle',
        toolCount: 0, lastEventAt: 0, title: '#EDN monitoring', dormant: true,
      },
    ]);
  });

  it('drops a tab that is not open in this window any more, and one whose session is known', () => {
    expect(dormantSessions(tabs, new Set(['Telegram Alert']), new Set([ID_B]), '/Users/dev/projet')).toEqual([]);
  });

  it('reads the branch off a worktree path like every other session', () => {
    const out = dormantSessions(tabs, new Set(['#EDN monitoring']), new Set(), '/Users/dev/projet/.worktrees/feat-x');
    expect(out[0]?.project).toBe('projet');
    expect(out[0]?.branch).toBe('feat-x');
  });
});

describe('readEditorMemento', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'koh-memento-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reads the editor memento out of the editor state database', async () => {
    const db = join(dir, 'state.vscdb');
    execFileSync('/usr/bin/sqlite3', [
      db,
      "create table ItemTable(key text primary key, value blob); insert into ItemTable values('memento/workbench.parts.editor', '{\"editorpart.state\":{}}'), ('other', 'x');",
    ]);
    expect(await readEditorMemento(db)).toBe('{"editorpart.state":{}}');
  });

  it('answers undefined for a missing database or a missing memento', async () => {
    expect(await readEditorMemento(join(dir, 'absent.vscdb'))).toBeUndefined();
    const db = join(dir, 'empty.vscdb');
    execFileSync('/usr/bin/sqlite3', [db, 'create table ItemTable(key text primary key, value blob);']);
    expect(await readEditorMemento(db)).toBeUndefined();
  });
});

describe('readStateItem', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'koh-state-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reads one item by its key, and refuses a key that could rewrite the query', async () => {
    const db = join(dir, 'state.vscdb');
    execFileSync('/usr/bin/sqlite3', [
      db,
      "create table ItemTable(key text primary key, value blob); insert into ItemTable values('memento/x', 'one'), ('memento/y', 'two');",
    ]);
    expect(await readStateItem(db, 'memento/x')).toBe('one');
    // The key is spliced into the SQL text, so only a plain one may go
    // through. Without the guard this one matches every row and comes back
    // with a value.
    expect(await readStateItem(db, "memento/x' or '1'='1")).toBeUndefined();
  });
});

describe('mergeDormant — the restored tabs laid over the sessions on disk', () => {
  const base: Session = {
    id: ID_A, cwd: '/Users/dev/projet', project: 'projet', origin: 'vscode', status: 'idle', toolCount: 4, lastEventAt: 500,
  };

  it('applies the row\'s rule to each: an unknown tab is added, an ended file woken, an open one left alone', () => {
    const open: Session = { ...base, id: ID_B, status: 'running' };
    const map = new Map<string, Session>([
      [ID_A, { ...base, endedAt: 900 }],
      [ID_B, open],
    ]);
    const unknown: Session = { ...base, id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', dormant: true };
    mergeDormant(map, [{ ...base, dormant: true }, { ...open, dormant: true }, unknown]);
    expect(map.get(ID_A)).toMatchObject({ dormant: true, toolCount: 4 });
    expect(map.get(ID_A)).not.toHaveProperty('endedAt');
    expect(map.get(ID_B)).toBe(open);
    expect(map.get(unknown.id)).toBe(unknown);
  });
});

// The rule the VIEW applies, pulled out so a command can apply the same one.
// It had lived only inside `mergeDormant`, and the divergence cost a bug: the
// row showed a conversation as awake — its tab restored by a window reload —
// while the moon read the raw state file, found it ended, and returned in
// silence. A row and the gesture on that row must agree on what they are.
describe('shownSession — what a row actually shows', () => {
  const onDisk = (over: Partial<Session> = {}): Session => ({
    id: 's1',
    cwd: '/Users/dev/projet',
    project: 'projet',
    origin: 'vscode',
    status: 'idle',
    toolCount: 0,
    lastEventAt: 42,
    ...over,
  });
  const restored = (over: Partial<Session> = {}): Session => onDisk({ dormant: true, lastEventAt: 0, ...over });

  it('wakes an ended conversation whose tab the editor restored — the tab is right there', () => {
    const shown = shownSession(onDisk({ endedAt: 10, title: 'from the file' }), restored());
    expect(shown?.endedAt).toBeUndefined();
    expect(shown?.dormant).toBe(true);
    // Everything the file knew survives: only its end goes.
    expect(shown?.title).toBe('from the file');
    expect(shown?.lastEventAt).toBe(42);
  });

  it('brings back, with its tab, the « waiting » or « finished » it ended on — an editor restart loses neither (19/11)', () => {
    expect(shownSession(onDisk({ endedAt: 10, endedStatus: 'done_unseen' }), restored())?.status).toBe('done_unseen');
    expect(shownSession(onDisk({ endedAt: 10, endedStatus: 'waiting' }), restored())?.status).toBe('waiting');
    // What it remembers is not shown as such, nor anything a file could hold there.
    expect(shownSession(onDisk({ endedAt: 10, endedStatus: 'done_unseen' }), restored())).not.toHaveProperty('endedStatus');
    const odd = { ...onDisk({ endedAt: 10 }), endedStatus: 'running' } as unknown as Session;
    expect(shownSession(odd, restored())?.status).toBe('idle');
  });

  it('borrows the tab title only when the file has none', () => {
    expect(shownSession(onDisk({ endedAt: 10 }), restored({ title: 'from the tab' }))?.title).toBe('from the tab');
    expect(shownSession(onDisk({ endedAt: 10, title: 'from the file' }), restored({ title: 'from the tab' }))?.title).toBe(
      'from the file',
    );
  });

  it('leaves an OPEN conversation alone — a process is the truth, a tab only a promise', () => {
    const open = onDisk();
    expect(shownSession(open, restored())).toBe(open);
  });

  it('shows the restored tab alone when the spool knows nothing of it', () => {
    const tab = restored();
    expect(shownSession(undefined, tab)).toBe(tab);
  });

  it('shows the file alone when this window restored no tab for it', () => {
    const file = onDisk({ endedAt: 10 });
    expect(shownSession(file, undefined)).toBe(file);
  });

  it('shows nothing when neither knows it', () => {
    expect(shownSession(undefined, undefined)).toBeUndefined();
  });
});

describe('tabSession — the conversation a gesture on its tab acts on', () => {
  const onDisk = (over: Partial<Session> = {}): Session => ({
    id: 's1',
    cwd: '/Users/dev/where-it-last-worked',
    project: 'projet',
    origin: 'vscode',
    status: 'idle',
    toolCount: 0,
    lastEventAt: 42,
    ...over,
  });
  const restored: Session = { ...onDisk({ cwd: '/Users/dev/this-window', lastEventAt: 0 }), dormant: true };

  it('is the state file once the conversation is at work, whatever the window still remembers of its restored tab', () => {
    const open = onDisk({ status: 'running' });
    expect(tabSession(open, restored)).toBe(open);
  });

  it('is the restored tab itself while nobody has woken it — not the row, which wears what the file ended on', () => {
    const tab = tabSession(onDisk({ endedAt: 10, endedStatus: 'waiting' }), restored);
    expect(tab).toBe(restored);
    expect(tabSession(undefined, restored)).toBe(restored);
  });

  it('is the file alone without a restored tab, and nothing without either', () => {
    const ended = onDisk({ endedAt: 10 });
    expect(tabSession(ended, undefined)).toBe(ended);
    expect(tabSession(undefined, undefined)).toBeUndefined();
  });
});
