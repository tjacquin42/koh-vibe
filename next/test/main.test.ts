import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { recorded } from './stubs/vscode';

const started: string[] = [];
vi.mock('../../src/extension', () => ({ activate: async () => void started.push('classic') }));
vi.mock('../src/host/extension', () => ({ activate: () => void started.push('new') }));

const { activate, interfaceOf } = await import('../src/host/main');

const kept = new Map<string, unknown>();
let subscriptions: { dispose(): unknown }[];

async function start(): Promise<void> {
  subscriptions = [];
  const context = {
    subscriptions,
    globalState: {
      get: (k: string): unknown => kept.get(k),
      update: (k: string, v: unknown): Promise<void> => {
        kept.set(k, v);
        return Promise.resolve();
      },
    },
  };
  await activate(context as unknown as vscode.ExtensionContext);
}

const setting = (): unknown => recorded.config.get('kohVibe.interface');
const NOTICE = 'Koh-Vibe 2: a new interface, the same sessions and folders. The classic one is still a setting away.';

beforeEach(() => {
  recorded.reset();
  kept.clear();
  started.length = 0;
});

describe('which interface runs', () => {
  it('is the new one unless the setting says classic', () => {
    expect(interfaceOf({ get: () => undefined })).toBe('new');
    expect(interfaceOf({ get: () => 'new' })).toBe('new');
    expect(interfaceOf({ get: () => 'whatever' })).toBe('new');
    expect(interfaceOf({ get: () => 'classic' })).toBe('classic');
  });

  it('starts the new interface by default, and the classic one only when it is picked', async () => {
    await start();
    expect(started).toEqual(['new']);
    started.length = 0;
    recorded.config.set('kohVibe.interface', 'classic');
    await start();
    expect(started).toEqual(['classic']);
  });
});

describe('the notice of the first start', () => {
  it('is shown once, with the way back', async () => {
    await start();
    expect(recorded.infos).toEqual([NOTICE]);
    await start();
    expect(recorded.infos).toEqual([NOTICE]);
  });

  it('is not shown to someone already on the classic interface', async () => {
    recorded.config.set('kohVibe.interface', 'classic');
    await start();
    expect(recorded.infos).toEqual([]);
  });

  it('puts the classic interface back when the way back is taken', async () => {
    recorded.answers.push('Back to the classic interface');
    await start();
    await vi.waitFor(() => expect(setting()).toBe('classic'));
  });

  it('changes nothing when it is dismissed', async () => {
    await start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(setting()).toBeUndefined();
  });
});

describe('switching interface', () => {
  it('writes the other one: classic from the new, new from the classic', async () => {
    await start();
    await recorded.commands.get('kohVibe.switchInterface')?.();
    expect(setting()).toBe('classic');

    recorded.reset();
    recorded.config.set('kohVibe.interface', 'classic');
    await start();
    await recorded.commands.get('kohVibe.switchInterface')?.();
    expect(setting()).toBe('new');
  });

  it('offers a reload when the setting moved away from the interface that runs, and reloads on a yes', async () => {
    await start();
    let reloaded = 0;
    recorded.commands.set('workbench.action.reloadWindow', () => void reloaded++);
    recorded.config.set('kohVibe.interface', 'classic');
    recorded.infos.length = 0;
    recorded.answers.push('Reload');
    await recorded.configChanged.fire({ affectsConfiguration: (s) => s === 'kohVibe.interface' });
    expect(recorded.infos).toEqual(['Koh-Vibe: the other interface shows once the window reloads.']);
    expect(reloaded).toBe(1);
  });

  it('does not reload when the offer is dismissed', async () => {
    await start();
    let reloaded = 0;
    recorded.commands.set('workbench.action.reloadWindow', () => void reloaded++);
    recorded.config.set('kohVibe.interface', 'classic');
    recorded.infos.length = 0;
    await recorded.configChanged.fire({ affectsConfiguration: (s) => s === 'kohVibe.interface' });
    expect(recorded.infos).toHaveLength(1);
    expect(reloaded).toBe(0);
  });

  it('says nothing for another setting, or for the interface already running', async () => {
    await start();
    recorded.infos.length = 0;
    await recorded.configChanged.fire({ affectsConfiguration: (s) => s === 'editor.fontSize' });
    // `interface` touched but still what runs.
    await recorded.configChanged.fire({ affectsConfiguration: (s) => s === 'kohVibe.interface' });
    expect(recorded.infos).toEqual([]);
  });
});
