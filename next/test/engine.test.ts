import type * as vscode from 'vscode';
import { describe, expect, it } from 'vitest';
import type { Engine } from '../../src/extension';
import { startEngine } from '../src/host/engine';

describe('starting the engine under the web views', () => {
  const ctx = { extensionPath: '/ext', subscriptions: [] } as unknown as vscode.ExtensionContext;
  const engine: Engine = { transcripts: new Map(), named: Promise.resolve() };

  it('hands back the engine it started, and says so', async () => {
    const log: string[] = [];
    expect(await startEngine(ctx, async () => engine, (l) => log.push(l))).toBe(engine);
    expect(log).toEqual(['engine → started']);
  });

  it('hands back nothing when it cannot start, says why, and never throws: the views still show what is on disk', async () => {
    const log: string[] = [];
    expect(await startEngine(ctx, () => Promise.reject(new Error('boom')), (l) => log.push(l))).toBeUndefined();
    expect(log.at(-1)).toContain('boom');
  });
});
