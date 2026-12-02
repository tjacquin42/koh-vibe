import { describe, expect, it } from 'vitest';
import type { ClosedEntry } from '../../src/closed/model';
import { openSession, reopenClosed, type OpenSessionDeps, type ReopenDeps } from '../src/host/open-session';

function deps(over: Partial<OpenSessionDeps> = {}) {
  const log: string[] = [];
  const d: OpenSessionDeps = {
    engineRuns: async () => true,
    run: async (cmd, id) => {
      log.push(`${cmd}:${id}`);
    },
    fallback: (id) => log.push(`cockpit:${id}`),
    ...over,
  };
  return { d, log };
}

describe('openSession', () => {
  it('gives the engine the id alone: it knows the conversation as its window shows it, a tab restored at reload included', async () => {
    const { d, log } = deps();
    expect(await openSession('a', d)).toBe('engine');
    expect(log).toEqual(['kohVibe.focusSessionById:a']);
  });

  it('falls back to the cockpit when the engine did not start, or when its command fails', async () => {
    for (const over of [{ engineRuns: async () => false }, { run: async () => Promise.reject(new Error('boom')) }] satisfies Partial<OpenSessionDeps>[]) {
      const { d, log } = deps(over);
      expect(await openSession('a', d)).toBe('fallback');
      expect(log.at(-1)).toBe('cockpit:a');
    }
  });

  it('asks nothing of an engine that did not start', async () => {
    const { d, log } = deps({ engineRuns: async () => false });
    await openSession('a', d);
    expect(log).toEqual(['cockpit:a']);
  });
});

describe('reopenClosed', () => {
  const entry: ClosedEntry = { id: 'c', cwd: '/w', project: 'p', origin: 'vscode', closedAt: 0 };

  function reopenDeps(over: Partial<ReopenDeps> = {}) {
    const log: string[] = [];
    const d: ReopenDeps = {
      read: async (id) => (id === 'c' ? entry : undefined),
      engineRuns: async () => true,
      run: async (cmd, arg) => {
        log.push(`${cmd}:${arg.id}`);
      },
      ...over,
    };
    return { d, log };
  }

  it('hands the stored entry to the engine, which resumes it', async () => {
    const { d, log } = reopenDeps();
    expect(await reopenClosed('c', d)).toBe('opening');
    expect(log).toEqual(['kohVibe.reopenSession:c']);
  });

  it('says why nothing is coming back', async () => {
    expect(await reopenClosed('c', reopenDeps({ engineRuns: async () => false }).d)).toBe('unavailable');
    expect(await reopenClosed('gone', reopenDeps().d)).toBe('gone');
    expect(await reopenClosed('c', reopenDeps({ run: async () => Promise.reject(new Error('boom')) }).d)).toBe('failed');
  });
});
