import type * as vscode from 'vscode';
import { describe, expect, it } from 'vitest';
import type { Engine } from '../../src/extension';
import { startEngine } from '../src/host/engine';
import { interfaceOf } from '../src/host/main';

describe('starting the engine under the web views', () => {
  const ctx = { extensionPath: '/ext', subscriptions: [] } as unknown as vscode.ExtensionContext;
  const engine: Engine = { agents: { markOf: () => undefined }, transcripts: new Map(), named: Promise.resolve() };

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

describe('the interface', () => {
  it('is the new one unless the settings say classic', () => {
    const with_ = (v: unknown) => ({ get: () => v });
    expect(interfaceOf(with_(undefined))).toBe('new');
    expect(interfaceOf(with_('new'))).toBe('new');
    expect(interfaceOf(with_('classic'))).toBe('classic');
    expect(interfaceOf(with_('v1'))).toBe('new');
  });
});
