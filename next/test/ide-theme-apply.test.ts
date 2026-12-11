import { describe, expect, it } from 'vitest';
import { applyIdeTheme, type Customizations, type IdeBackup } from '../src/host/ide-theme';
import { DEFAULT_TUNE } from '../src/shared/theme';

/** The editor's `workbench` settings and the backup, as a test can watch them. */
function editor(held: Customizations | undefined) {
  const state = { held, backup: undefined as IdeBackup | undefined, writes: 0 };
  const deps = {
    customizations: (): unknown => state.held,
    colorTheme: (): string | undefined => 'Monokai',
    write: (value: Customizations | undefined): Promise<void> => {
      state.held = value;
      state.writes++;
      return Promise.resolve();
    },
    backup: (): IdeBackup | undefined => state.backup,
    keepBackup: (b: IdeBackup | undefined): Promise<void> => {
      state.backup = b;
      return Promise.resolve();
    },
    tune: () => DEFAULT_TUNE,
  };
  return { state, deps };
}

describe('adapting the editor’s colours, and giving them back', () => {
  it('keeps what the user had, once, and puts it back whole', async () => {
    const mine = { 'statusBar.background': '#123456' };
    const { state, deps } = editor(mine);
    await applyIdeTheme('adapt', deps);
    expect(state.backup).toEqual({ value: mine });
    expect(state.held?.['editor.background']).toBeDefined();
    // Adapting again starts from the same original, not from our own colours.
    await applyIdeTheme('adapt', deps);
    expect(state.backup).toEqual({ value: mine });
    await applyIdeTheme('restore', deps);
    expect(state.held).toEqual(mine);
    expect(state.backup).toBeUndefined();
  });

  it('removes the setting when the user had none', async () => {
    const { state, deps } = editor(undefined);
    await applyIdeTheme('adapt', deps);
    expect(state.backup).toEqual({ value: null });
    await applyIdeTheme('restore', deps);
    expect(state.held).toBeUndefined();
  });

  it('has nothing to give back when nothing was adapted, and touches nothing', async () => {
    const { state, deps } = editor({ 'statusBar.background': '#123456' });
    await applyIdeTheme('restore', deps);
    expect(state.writes).toBe(0);
    expect(state.held).toEqual({ 'statusBar.background': '#123456' });
  });
});
