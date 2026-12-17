import { describe, expect, it } from 'vitest';
import { agentCallsAfter, agentKey, agentOf, withAgents } from '../src/process/agents';
import type { AgentCall, SpoolEvent } from '../src/events/types';
import { reduce } from '../src/store/reduce';
import { parseSpoolFile } from '../src/events/parse';
import { classify, copyableCommand } from '../src/process/classify';
import { descendantsOf, parsePs, tableOf } from '../src/process/scan';

const ev = (over: Partial<SpoolEvent>): SpoolEvent => ({
  event: 'PreToolUse',
  at: 1000,
  entrypoint: 'claude-vscode',
  termProgram: '',
  sessionId: 's1',
  cwd: '/tmp',
  toolName: 'Bash',
  toolTarget: 'pnpm dev',
  agentId: 'a75a44d961c4d575b',
  agentType: 'general-purpose',
  ...over,
});

describe('agentKey', () => {
  it('collapses every run of whitespace, as the spool already does', () => {
    // Both sides have to agree on the text, or nothing ever matches: the spool
    // normalises a command before storing it, and the process table reports it
    // with its own spacing.
    expect(agentKey('pnpm   dev\n--port 3000')).toBe(agentKey('pnpm dev --port 3000'));
  });

  it('cuts a long command exactly as the spool cut it, so the two still match', () => {
    // The hook side arrives already cut by the spool, its mark of a cut
    // included; the process side arrives whole. Cut differently, a command
    // over eighty characters never matched, and never got its agent's mark.
    const long = `node ${'x'.repeat(200)} --watch`;
    const stored = parseSpoolFile(JSON.stringify({ event: 'PreToolUse', at: 1, payload: { session_id: 's', cwd: '/x', tool_name: 'Bash', tool_input: { command: long } } }))?.toolTarget;
    expect(stored).toHaveLength(80);
    expect(agentKey(long)).toBe(stored);
    expect(agentKey(stored ?? '')).toBe(stored);
  });

  it('is empty for an empty command, which never matches anything', () => {
    expect(agentKey('   ')).toBe('');
  });

  it('joins a real tool shell to the real payload of the same command', () => {
    // Both sides captured from a running subagent, not invented. This is the
    // whole join: no identifier ties a hook event to a process, so if these
    // two ever stop agreeing, nothing is ever marked and nothing says why.
    const shell =
      '/bin/zsh -c source /Users/jack/.claude/shell-snapshots/snapshot-zsh-1789074148577-235peq.sh 2>/dev/null || true && setopt NO_EXTENDED_GLOB NO_BARE_GLOB_QUAL 2>/dev/null || true && eval \'python3 -c "import time; time.sleep(70)  # koh-vibe-marker-eta"\' < /dev/null && pwd -P >| /tmp/claude-1455-cwd';
    const fromHook = 'python3 -c "import time; time.sleep(70) # koh-vibe-marker-eta"';
    expect(agentKey(copyableCommand(shell))).toBe(agentKey(fromHook));
  });
});

const HOUR = 60 * 60 * 1000;

/** The calls a session remembers after a run of events, each applied in turn as the reducer does. */
const after = (...events: SpoolEvent[]): AgentCall[] | undefined =>
  events.reduce<AgentCall[] | undefined>((calls, event) => agentCallsAfter(calls, event, false), undefined);

describe('agentCallsAfter — what a conversation remembers of the commands its subagents run', () => {
  it('remembers the agent behind a command it is about to run', () => {
    expect(after(ev({}))).toEqual([{ target: 'pnpm dev', id: 'a75a44d961c4d575b', type: 'general-purpose', at: 1000 }]);
  });

  it('remembers nothing of a command the conversation runs itself', () => {
    expect(after(ev({ agentId: undefined, agentType: undefined }))).toBeUndefined();
  });

  it('remembers nothing of a tool that starts no process', () => {
    expect(after(ev({ toolName: 'Read', toolTarget: '/tmp/x.ts' }))).toBeUndefined();
  });

  it('forgets a command once it has finished', () => {
    // Otherwise the next identical command, run by the main conversation,
    // would inherit the mark of an agent that is long gone.
    expect(after(ev({}), ev({ event: 'PostToolUse' }))).toBeUndefined();
  });

  it('forgets a command that failed or was stopped, too (21/11)', () => {
    expect(after(ev({}), ev({ event: 'PostToolUseFailure', interrupted: true }))).toBeUndefined();
  });

  it('forgets only the command that finished', () => {
    expect(after(ev({}), ev({ toolTarget: 'pnpm build' }), ev({ event: 'PostToolUse' }))?.map((c) => c.target)).toEqual(['pnpm build']);
  });

  it('keeps the most recent claim when two agents run the same command', () => {
    // Indistinguishable by design — the command is the only link. The later
    // one wins, which at worst puts the right icon on the wrong row of two
    // identical rows.
    expect(after(ev({ agentId: 'first' }), ev({ agentId: 'second' }))?.map((c) => c.id)).toEqual(['second']);
  });

  it('does not take up a call that arrives after later events: its end may already have gone by', () => {
    expect(agentCallsAfter(undefined, ev({}), true)).toBeUndefined();
    // Its end still clears, late or not.
    expect(agentCallsAfter(after(ev({})), ev({ event: 'PostToolUse' }), true)).toBeUndefined();
  });

  it('lets go of a claim nothing ever closed, the next time the list is touched', () => {
    // A subagent killed mid-command sends no closing event.
    const calls = after(ev({ at: 1000 }), ev({ at: 1000 + 7 * HOUR, toolTarget: 'pnpm build' }));
    expect(calls?.map((c) => c.target)).toEqual(['pnpm build']);
  });

  it('keeps a short list, the most recent last: the state does not grow with the conversation', () => {
    const calls = after(...Array.from({ length: 40 }, (_, i) => ev({ at: 1000 + i, toolTarget: `cmd ${i}` })));
    expect(calls).toHaveLength(16);
    expect(calls?.at(-1)?.target).toBe('cmd 39');
  });
});

describe('the reducer keeps those calls with the session, for every window to read', () => {
  it('writes them with the state, and clears them when the conversation ends', () => {
    // They used to live in the memory of whichever window drained the event:
    // the mark showed in that window alone, and never after a reload.
    const running = reduce(reduce(undefined, ev({ event: 'SessionStart' })), ev({ at: 2000 }));
    expect(running?.agentCalls?.map((c) => c.target)).toEqual(['pnpm dev']);
    expect(reduce(running, ev({ event: 'SessionEnd', at: 3000 }))).not.toHaveProperty('agentCalls');
  });

  it('leaves no field on a conversation whose subagents run nothing', () => {
    const s = reduce(reduce(undefined, ev({ event: 'SessionStart' })), ev({ at: 2000, agentId: undefined, agentType: undefined }));
    expect(s).not.toHaveProperty('agentCalls');
    const done = reduce(reduce(s, ev({ at: 3000 })), ev({ event: 'PostToolUse', at: 4000 }));
    expect(done).not.toHaveProperty('agentCalls');
  });
});

describe('agentOf — which agent a running command belongs to', () => {
  const calls = (over: Partial<AgentCall> = {}): AgentCall[] => [{ target: 'pnpm dev', id: 'a1', type: 'general-purpose', at: 1000, ...over }];

  it('names the agent of a command a subagent runs, and none for another command', () => {
    expect(agentOf(calls(), 'pnpm dev', 2000)).toEqual({ id: 'a1', type: 'general-purpose' });
    expect(agentOf(calls(), 'pnpm build', 2000)).toBeUndefined();
    expect(agentOf(undefined, 'pnpm dev', 2000)).toBeUndefined();
  });

  it('matches a command whose spacing differs from the spool text', () => {
    expect(agentOf(calls({ target: 'echo a b' }), 'echo   a\n  b', 2000)).toBeDefined();
  });

  it('marks a command longer than the spool keeps: the claim holds its cut form, the process its whole line', () => {
    const long = `pnpm exec vite --host 127.0.0.1 --port 5391 --strictPort --config ${'deep/'.repeat(20)}vite.config.ts`;
    const stored = parseSpoolFile(JSON.stringify({ event: 'PreToolUse', at: 1, payload: { session_id: 's', cwd: '/x', tool_name: 'Bash', tool_input: { command: long } } }))?.toolTarget;
    expect(agentOf(calls({ target: stored ?? '' }), long, 2000)?.id).toBe('a1');
  });

  it('no longer believes a claim nothing ever closed', () => {
    // Read as it stands in the file: six hours is far longer than any command
    // anyone watches, and far shorter than a conversation left open for a week.
    expect(agentOf(calls(), 'pnpm dev', 1000 + 7 * HOUR)).toBeUndefined();
    expect(agentOf(calls(), 'pnpm dev', 1000 + 60_000)).toBeDefined();
  });
});

describe('withAgents', () => {
  const SNAPSHOT = '/Users/jack/.claude/shell-snapshots/snap.sh';
  const procs = () =>
    classify(
      descendantsOf(
        tableOf(parsePs(
          [
            '100   1  10 1000 0.0 /path/to/claude',
            `200 100  10 1000 0.0 /bin/zsh -c source ${SNAPSHOT} && eval 'pnpm dev' < /dev/null`,
            '201 200  10 1000 0.0 node vite',
            `300 100  10 1000 0.0 /bin/zsh -c source ${SNAPSHOT} && eval 'pnpm build' < /dev/null`,
          ].join('\n'),
        )),
        100,
      ),
    );

  /** Conversation « s1 » has a subagent running `command`; « s2 » has none. */
  const callsOf = (command: string) => (sessionId: string): AgentCall[] | undefined =>
    sessionId === 's1' ? [{ target: command, id: 'a75a44d961c4d575b', type: 'general-purpose', at: 1000 }] : undefined;

  it('marks the shell of a command an agent ran', () => {
    const marked = withAgents(new Map([['s1', procs()]]), callsOf('pnpm dev'), 2000);
    const byPid = new Map((marked.get('s1') ?? []).map((p) => [p.pid, p]));
    expect(byPid.get(200)?.agent?.id).toBe('a75a44d961c4d575b');
  });

  it('marks what that command started, down the whole subtree', () => {
    // The server is the agent's doing as much as the shell above it, and it is
    // the row a reader actually looks at.
    const marked = withAgents(new Map([['s1', procs()]]), callsOf('pnpm dev'), 2000);
    const byPid = new Map((marked.get('s1') ?? []).map((p) => [p.pid, p]));
    expect(byPid.get(201)?.agent?.id).toBe('a75a44d961c4d575b');
  });

  it('leaves the commands the conversation ran itself unmarked', () => {
    const marked = withAgents(new Map([['s1', procs()]]), callsOf('pnpm dev'), 2000);
    const byPid = new Map((marked.get('s1') ?? []).map((p) => [p.pid, p]));
    expect(byPid.get(300)?.agent).toBeUndefined();
  });

  it('marks nothing in another conversation that runs the same command', () => {
    const marked = withAgents(new Map([['s2', procs()]]), callsOf('pnpm dev'), 2000);
    expect((marked.get('s2') ?? []).every((p) => p.agent === undefined)).toBe(true);
  });

  it('returns the very same map when nothing matches, so nothing redraws', () => {
    const before = new Map([['s1', procs()]]);
    expect(withAgents(before, callsOf('pnpm test'), 2000)).toBe(before);
  });
});
