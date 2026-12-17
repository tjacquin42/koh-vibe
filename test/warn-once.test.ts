import { afterEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { warnOnce } from '../src/ui/warn-once';

describe('warnOnce', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says its warning the first time, and never again — each cause on its own', () => {
    const said = vi.spyOn(vscode.window, 'showWarningMessage');
    const transcript = warnOnce('a transcript could not be read');
    const render = warnOnce('rendering failed');
    transcript();
    transcript();
    render();
    expect(said.mock.calls.map((c) => c[0])).toEqual(['a transcript could not be read', 'rendering failed']);
  });
});
