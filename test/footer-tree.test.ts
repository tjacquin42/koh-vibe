import { describe, expect, it } from 'vitest';
import * as vscode from 'vscode';
import { TABS_MODES } from '../src/settings/tabs';
import { FooterTree, SETTING_TOGGLES, tabsModeLabel, tabsRowLabel, toggleLabel, toggleTooltip, volumeRowLabel } from '../src/ui/footer-tree';

describe('the settings view — one flat list', () => {
  it('holds the list settings, the editor tabs, then the volume — and nothing else', () => {
    // The two chimes are fixed: there is no sound to choose, only how loud.
    expect(new FooterTree().getChildren().map((n) => n.kind)).toEqual(['toggle', 'toggle', 'toggle', 'tabs', 'volume']);
  });

  it('makes every row clickable, to its own command', () => {
    const f = new FooterTree();
    expect(f.getChildren().map((n) => f.getTreeItem(n).command?.command)).toEqual([
      'kohVibe.toggleSetting',
      'kohVibe.toggleSetting',
      'kohVibe.toggleSetting',
      'kohVibe.chooseTabs',
      'kohVibe.chooseVolume',
    ]);
  });

  it('gives an explicit color to every icon, as everywhere else', () => {
    const f = new FooterTree();
    for (const node of f.getChildren()) {
      const icon = f.getTreeItem(node).iconPath as { color?: { id: string } };
      expect(icon.color?.id).toBeTruthy();
    }
  });

  it('has no children at all: it is a list, not a tree', () => {
    const f = new FooterTree();
    for (const node of f.getChildren()) expect(f.getChildren(node)).toEqual([]);
  });
});

describe('the settings view — the checkboxes', () => {
  it('puts them first, all checked until someone turns one off', () => {
    const tree = new FooterTree();
    expect(tree.getChildren().slice(0, SETTING_TOGGLES.length)).toEqual(SETTING_TOGGLES.map((key) => ({ kind: 'toggle', key, on: true })));
    const item = tree.getTreeItem({ kind: 'toggle', key: 'persistent', on: true });
    expect(item.label).toBe('Persistent sessions');
    expect(item.checkboxState).toBe(vscode.TreeItemCheckboxState.Checked);
    expect(item.command).toEqual({ command: 'kohVibe.toggleSetting', title: 'Toggle this setting', arguments: ['persistent'] });
  });

  it('explains each one where the mouse rests, both ways round', () => {
    for (const key of SETTING_TOGGLES) {
      const item = new FooterTree().getTreeItem({ kind: 'toggle', key, on: false });
      expect(item.checkboxState).toBe(vscode.TreeItemCheckboxState.Unchecked);
      expect(item.label).toBe(toggleLabel(key));
      expect(item.tooltip).toBe(toggleTooltip(key));
      expect(toggleTooltip(key)).toContain('Unchecked');
    }
    expect(toggleTooltip('persistent')).toContain('greyed');
    expect(toggleTooltip('persistent')).toContain('already greyed stay');
    expect(toggleTooltip('expireTemporary')).toContain('24 hours');
    expect(toggleTooltip('expireTemporary')).toContain('folder');
  });

  it('gives each checkbox an icon of its own', () => {
    // The third toggle was added after the icon ternary was written, and fell
    // into the second one's branch: a clock for the animation of the dots.
    const icons = SETTING_TOGGLES.map((key) => {
      const icon = new FooterTree().getTreeItem({ kind: 'toggle', key, on: true }).iconPath;
      return icon instanceof vscode.ThemeIcon ? icon.id : undefined;
    });
    expect(icons.every((id) => id !== undefined)).toBe(true);
    expect(new Set(icons).size).toBe(SETTING_TOGGLES.length);
  });

  it('follows the settings, and redraws only when one changes', () => {
    const tree = new FooterTree();
    let fired = 0;
    tree.onDidChangeTreeData(() => {
      fired += 1;
    });
    tree.setToggles({ persistent: false, expireTemporary: true, animate: true });
    tree.setToggles({ persistent: false, expireTemporary: true, animate: true });
    expect(fired).toBe(1);
    expect(tree.getChildren()[0]).toEqual({ kind: 'toggle', key: 'persistent', on: false });
    expect(tree.getChildren()[1]).toEqual({ kind: 'toggle', key: 'expireTemporary', on: true });
  });
});

describe('the settings view — the tabs row', () => {
  it('sits right after the checkboxes, and states the current choice', () => {
    const tree = new FooterTree();
    tree.setTabs('single');
    const row = tree.getChildren().find((n) => n.kind === 'tabs')!;
    expect(row).toEqual({ kind: 'tabs', mode: 'single' });
    const item = tree.getTreeItem(row);
    expect(item.label).toBe(tabsRowLabel('single'));
    expect(item.label).toBe('Editor tabs: one');
    expect(item.tooltip).toContain('workbench.editor.showTabs');
  });

  it('names every mode, each differently', () => {
    expect(new Set(TABS_MODES.map(tabsModeLabel)).size).toBe(TABS_MODES.length);
  });

  it('redraws only when the mode changes', () => {
    const tree = new FooterTree();
    let fired = 0;
    tree.onDidChangeTreeData(() => {
      fired += 1;
    });
    tree.setTabs('none');
    tree.setTabs('none');
    expect(fired).toBe(1);
  });
});

describe('the settings view — the volume row', () => {
  it('states the current volume rather than vaguely inviting one', () => {
    expect(volumeRowLabel(0.5)).toBe('Volume: 50 %');
    expect(volumeRowLabel(0)).toBe('Volume: 0 %');
    const tree = new FooterTree();
    tree.setVolume(0.4);
    const row = tree.getChildren().find((n) => n.kind === 'volume')!;
    expect(tree.getTreeItem(row).label).toBe('Volume: 40 %');
  });

  it('reports nothing when nothing has changed', () => {
    // Same rule as the sessions tree: the render runs every two seconds, and
    // reporting for nothing would sweep the tooltip out from under the mouse.
    const tree = new FooterTree();
    tree.setVolume(0.4);
    let heard = 0;
    tree.onDidChangeTreeData(() => {
      heard += 1;
    });
    for (let i = 0; i < 5; i++) tree.setVolume(0.4);
    expect(heard).toBe(0);
    tree.setVolume(0.6);
    expect(heard).toBe(1);
  });
});
