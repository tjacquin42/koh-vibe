import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSpoolFile } from '../src/events/parse';
import { reduce } from '../src/store/reduce';
import { reduceAll } from './reduce-all';
import type { EventName, SpoolEvent } from '../src/events/types';

let clock = 1000;
function ev(event: EventName, extra: Partial<SpoolEvent> = {}): SpoolEvent {
  clock += 10;
  return {
    event,
    at: clock,
    entrypoint: 'claude-vscode',
    termProgram: 'vscode',
    sessionId: 's1',
    cwd: '/Users/dev/projet',
    ...extra,
  };
}

describe('reduce', () => {
  it('creates the session on SessionStart, idle', () => {
    const s = reduce(undefined, ev('SessionStart', { transcriptPath: '/t.jsonl' }));
    expect(s?.status).toBe('idle');
    expect(s?.project).toBe('projet');
    expect(s?.origin).toBe('vscode');
    expect(s?.transcriptPath).toBe('/t.jsonl');
    expect(s?.startedAt).toBeDefined();
  });

  it('creates the session even without SessionStart', () => {
    const s = reduce(undefined, ev('PreToolUse', { toolName: 'Bash' }));
    expect(s?.status).toBe('running');
    expect(s?.startedAt).toBeUndefined();
  });

  it('goes running on the prompt', () => {
    const a = reduce(undefined, ev('SessionStart'));
    expect(reduce(a, ev('UserPromptSubmit'))?.status).toBe('running');
  });

  it('shows the current action and clears it on PostToolUse', () => {
    const a = reduce(undefined, ev('PreToolUse', { toolName: 'Edit', toolTarget: '/x/a.ts' }));
    expect(a?.currentAction).toEqual({ tool: 'Edit', target: '/x/a.ts' });
    expect(a?.inFlightSince).toBeDefined();
    const b = reduce(a, ev('PostToolUse', { toolName: 'Edit' }));
    expect(b?.currentAction).toBeUndefined();
    expect(b?.inFlightSince).toBeUndefined();
    expect(b?.toolCount).toBe(1);
  });

  it('goes to waiting on PermissionRequest, with the detail', () => {
    const a = reduce(undefined, ev('PreToolUse', { toolName: 'Bash' }));
    const b = reduce(a, ev('PermissionRequest', { toolName: 'Bash', toolTarget: 'rm -rf dist' }));
    expect(b?.status).toBe('waiting');
    expect(b?.pendingPermission).toEqual({ tool: 'Bash', summary: 'rm -rf dist' });
  });

  it('goes to waiting on a Notification that asks for something', () => {
    const a = reduce(undefined, ev('UserPromptSubmit'));
    for (const notification of ['permission_prompt', 'elicitation_dialog']) {
      expect(reduce(a, ev('Notification', { notification }))?.status, notification).toBe('waiting');
    }
    // An older Claude Code names no kind: every notification asked for something then.
    expect(reduce(a, ev('Notification', { message: 'attend ton accord' }))?.status).toBe('waiting');
  });

  it('does not take the idle reminder for a question: a finished conversation stays finished', () => {
    // Claude Code sends « Claude is waiting for your input » a minute after a
    // turn ends. It used to flip the row to « waiting for you », chime included.
    const done = reduce(reduce(undefined, ev('UserPromptSubmit')), ev('Stop'));
    expect(reduce(done, ev('Notification', { notification: 'idle_prompt' }))?.status).toBe('done_unseen');
    const seen = reduce(done, ev('Ack'));
    expect(reduce(seen, ev('Notification', { notification: 'idle_prompt' }))?.status).toBe('idle');
    // Nor a sign-in that went through, nor a kind this version does not know.
    expect(reduce(seen, ev('Notification', { notification: 'auth_success' }))?.status).toBe('idle');
    expect(reduce(seen, ev('Notification', { notification: 'something_new' }))?.status).toBe('idle');
  });

  it('follows a real permission prompt from the question to its answer', () => {
    // The sequence a terminal session sent (test/fixtures/hooks): the tool, the
    // request, the notification six seconds later, then the tool once allowed.
    const at = (name: string, sessionId = 's1'): SpoolEvent => {
      const parsed = parseSpoolFile(readFileSync(`test/fixtures/hooks/${name}.json`, 'utf8'));
      if (parsed === undefined) throw new Error(`unreadable fixture ${name}`);
      return { ...parsed, sessionId };
    };
    const asked = reduce(reduce(reduce(undefined, at('PreToolUse')), at('PermissionRequest')), at('Notification'));
    expect(asked?.status).toBe('waiting');
    expect(asked?.pendingPermission).toEqual({ tool: 'Bash', summary: 'touch probe.txt' });
    const allowed = reduce(asked, { ...at('PostToolUse'), toolName: 'Bash', at: at('Notification').at + 5_000 });
    expect(allowed?.status).toBe('running');
    expect(allowed?.pendingPermission).toBeUndefined();
  });

  it('leaves waiting when a tool starts again', () => {
    const a = reduce(undefined, ev('PermissionRequest', { toolName: 'Bash' }));
    const b = reduce(a, ev('PreToolUse', { toolName: 'Bash' }));
    expect(b?.status).toBe('running');
    expect(b?.pendingPermission).toBeUndefined();
  });

  it('leaves waiting as soon as the question is answered — the tool it waited on has run (15/11)', () => {
    const a = reduce(undefined, ev('PreToolUse', { toolName: 'AskUserQuestion' }));
    const b = reduce(a, ev('PermissionRequest', { toolName: 'AskUserQuestion' }));
    const c = reduce(b, ev('PostToolUse', { toolName: 'AskUserQuestion' }));
    expect(c?.status).toBe('running');
    expect(c?.pendingPermission).toBeUndefined();
  });

  it('rests, seen, when the question is closed with its × — the tool interrupted (21/11)', () => {
    const a = reduce(undefined, ev('PreToolUse', { toolName: 'AskUserQuestion' }));
    const b = reduce(a, ev('PermissionRequest', { toolName: 'AskUserQuestion' }));
    const c = reduce(b, ev('PostToolUseFailure', { toolName: 'AskUserQuestion', interrupted: true }));
    expect(c?.status).toBe('idle');
    expect(c?.pendingPermission).toBeUndefined();
    expect(c?.currentAction).toBeUndefined();
    expect(c?.toolCount).toBe(1);
  });

  it('goes on working when the tool waited on fails on its own, and keeps waiting for another', () => {
    const a = reduce(undefined, ev('PermissionRequest', { toolName: 'Bash' }));
    expect(reduce(a, ev('PostToolUseFailure', { toolName: 'Bash' }))?.status).toBe('running');
    expect(reduce(a, ev('PostToolUseFailure', { toolName: 'Read' }))?.status).toBe('waiting');
  });

  it('keeps waiting when another tool finishes meanwhile — the one asked about has not run', () => {
    const a = reduce(undefined, ev('PermissionRequest', { toolName: 'Bash' }));
    const b = reduce(a, ev('PostToolUse', { toolName: 'Read' }));
    expect(b?.status).toBe('waiting');
    expect(b?.pendingPermission?.tool).toBe('Bash');
  });

  it('finishes unread, then idle after acknowledgment', () => {
    const a = reduce(undefined, ev('UserPromptSubmit'));
    const b = reduce(a, ev('Stop'));
    expect(b?.status).toBe('done_unseen');
    expect(reduce(b, ev('Ack'))?.status).toBe('idle');
  });

  it('an Ack on a running session changes nothing', () => {
    const a = reduce(undefined, ev('PreToolUse', { toolName: 'Bash' }));
    expect(reduce(a, ev('Ack'))?.status).toBe('running');
  });

  it('SessionEnd keeps the session, marked finished and idle', () => {
    const a = reduce(undefined, ev('SessionStart'));
    const b = reduce(a, ev('SessionEnd'));
    expect(b?.endedAt).toBe(b?.lastEventAt);
    expect(b?.status).toBe('idle');
  });

  it('a late hook does not revive a finished conversation, but keeps its cumulative effects', () => {
    const a = reduce(undefined, ev('SessionStart'));
    const ended = reduce(a, ev('SessionEnd'));
    const stale = reduce(ended, ev('PostToolUse', { at: (ended?.lastEventAt ?? 0) - 5 }));
    expect(stale?.endedAt).toBe(ended?.endedAt);
    expect(stale?.toolCount).toBe(1);
  });

  it('a late SessionEnd does not finish a conversation that has spoken since (a twin in another editor)', () => {
    const a = reduce(undefined, ev('SessionStart'));
    const b = reduce(a, ev('UserPromptSubmit'));
    const c = reduce(b, ev('SessionEnd', { at: (b?.lastEventAt ?? 0) - 5 }));
    expect(c).not.toHaveProperty('endedAt');
    expect(c?.status).toBe('running');
  });

  it('remembers, at its end, that it was waiting for you or finished unread (19/11)', () => {
    // An editor that quits ends every conversation: what was not seen yet must survive it.
    const done = reduce(reduce(undefined, ev('UserPromptSubmit')), ev('Stop'));
    const ended = reduce(done, ev('SessionEnd'));
    expect(ended?.status).toBe('idle');
    expect(ended?.endedStatus).toBe('done_unseen');
    const asking = reduce(reduce(undefined, ev('UserPromptSubmit')), ev('PermissionRequest', { toolName: 'Bash' }));
    expect(reduce(asking, ev('SessionEnd'))?.endedStatus).toBe('waiting');
    // Nothing to remember for one that was seen, or working.
    expect(reduce(reduce(done, ev('Ack')), ev('SessionEnd'))).not.toHaveProperty('endedStatus');
    expect(reduce(reduce(undefined, ev('UserPromptSubmit')), ev('SessionEnd'))).not.toHaveProperty('endedStatus');
  });

  it('forgets it once seen, or once the conversation speaks again', () => {
    const ended = reduce(reduce(reduce(undefined, ev('UserPromptSubmit')), ev('Stop')), ev('SessionEnd'));
    expect(reduce(ended, ev('Ack'))).not.toHaveProperty('endedStatus');
    const back = reduce(ended, ev('SessionStart'));
    expect(back).not.toHaveProperty('endedStatus');
    expect(back).not.toHaveProperty('endedAt');
    // A late hook changes nothing of it.
    expect(reduce(ended, ev('PostToolUse', { at: (ended?.lastEventAt ?? 0) - 5 }))?.endedStatus).toBe('done_unseen');
  });

  it('shows as unread again on demand — open or ended (19/11)', () => {
    const seen = reduce(reduce(reduce(undefined, ev('UserPromptSubmit')), ev('Stop')), ev('Ack'));
    expect(seen?.status).toBe('idle');
    expect(reduce(seen, ev('Unread'))?.status).toBe('done_unseen');
    const ended = reduce(seen, ev('SessionEnd'));
    const unread = reduce(ended, ev('Unread'));
    // Ended, it stays ended: the mark waits for its tab to come back.
    expect(unread?.status).toBe('idle');
    expect(unread?.endedAt).toBe(ended?.endedAt);
    expect(unread?.endedStatus).toBe('done_unseen');
    // Never over a conversation that works or waits: it is not « read » to begin with.
    const working = reduce(undefined, ev('UserPromptSubmit'));
    expect(reduce(working, ev('Unread'))?.status).toBe('running');
    expect(reduce(undefined, ev('Unread'))).toBeUndefined();
  });

  it('says a conversation was marked unread by hand, until it is seen or speaks again — for the sound (19/11)', () => {
    const seen = reduce(reduce(reduce(undefined, ev('UserPromptSubmit')), ev('Stop')), ev('Ack'));
    expect(seen).not.toHaveProperty('markedUnread');
    const marked = reduce(seen, ev('Unread'));
    expect(marked?.markedUnread).toBe(true);
    expect(reduce(marked, ev('Ack'))).not.toHaveProperty('markedUnread');
    expect(reduce(marked, ev('UserPromptSubmit'))).not.toHaveProperty('markedUnread');
    // A real finish is no longer « by hand ».
    expect(reduce(reduce(marked, ev('UserPromptSubmit')), ev('Stop'))).not.toHaveProperty('markedUnread');
    // Ended, it is marked too: its tab brings it back unread, silently.
    expect(reduce(reduce(seen, ev('SessionEnd')), ev('Unread'))?.markedUnread).toBe(true);
  });

  it('an Ack on an absent session creates nothing: only a hook event can bring a session into being', () => {
    expect(reduce(undefined, ev('Ack'))).toBeUndefined();
  });

  describe('Gone — its process is gone and never said so (claude/lost.ts)', () => {
    it('ends the conversation as its own SessionEnd would have, dated when it last spoke', () => {
      const working = reduce(reduce(undefined, ev('UserPromptSubmit')), ev('PreToolUse', { toolName: 'Bash', toolTarget: 'pnpm dev' }));
      const gone = reduce(working, { ...ev('Gone'), at: working!.lastEventAt });
      expect(gone?.status).toBe('idle');
      expect(gone?.endedAt).toBe(working!.lastEventAt);
      expect(gone?.lastEventAt).toBe(working!.lastEventAt);
      expect(gone?.inFlightSince).toBeUndefined();
      expect(gone?.currentAction).toBeUndefined();
    });

    it('keeps what had not been seen yet, like any other end', () => {
      const waiting = reduce(reduce(undefined, ev('UserPromptSubmit')), ev('PermissionRequest', { toolName: 'Bash' }));
      const gone = reduce(waiting, { ...ev('Gone'), at: waiting!.lastEventAt });
      expect(gone?.endedStatus).toBe('waiting');
      expect(gone?.pendingPermission).toBeUndefined();
    });

    it('is ignored for a conversation that has spoken since the look that found it gone', () => {
      const before = reduce(undefined, ev('UserPromptSubmit'));
      const finding: SpoolEvent = { ...ev('Gone'), at: before!.lastEventAt };
      const spoke = reduce(before, ev('PreToolUse', { toolName: 'Read' }));
      expect(reduce(spoke, finding)).toEqual(spoke);
    });

    it('is ignored for a conversation that has ended meanwhile', () => {
      const ended = reduce(reduce(undefined, ev('UserPromptSubmit')), ev('SessionEnd'));
      expect(reduce(ended, { ...ev('Gone'), at: ended!.lastEventAt })).toEqual(ended);
    });

    it('takes a hidden one away for good: its file was only kept because its process ran', () => {
      const hidden = { ...reduce(undefined, ev('UserPromptSubmit'))!, hidden: true as const };
      expect(reduce(hidden, { ...ev('Gone'), at: hidden.lastEventAt })).toBeUndefined();
    });

    it('creates nothing: there is no conversation to end', () => {
      expect(reduce(undefined, ev('Gone'))).toBeUndefined();
    });
  });

  it('a late event does not regress the status', () => {
    const a = reduce(undefined, ev('Stop'));
    const late: SpoolEvent = { ...ev('UserPromptSubmit'), at: 1 };
    expect(reduce(a, late)?.status).toBe('done_unseen');
  });

  it('but its cumulative effects still count', () => {
    const a = reduce(undefined, ev('Stop'));
    const late: SpoolEvent = { ...ev('PostToolUse'), at: 1 };
    expect(reduce(a, late)?.toolCount).toBe(1);
    expect(reduce(a, late)?.lastEventAt).toBe(a?.lastEventAt);
  });

  it('keeps track of several sessions and a worktree', () => {
    const map = reduceAll([
      ev('SessionStart', { sessionId: 'a' }),
      ev('PreToolUse', { sessionId: 'b', cwd: '/Users/dev/projet/.worktrees/feat-seo' }),
      ev('Stop', { sessionId: 'a' }),
    ]);
    expect(map.size).toBe(2);
    expect(map.get('a')?.status).toBe('done_unseen');
    expect(map.get('b')?.branch).toBe('feat-seo');
    expect(map.get('b')?.project).toBe('projet');
  });
});
