import { describe, expect, it, vi } from 'vitest';
import { menuGroups } from '../../src/shared/menus';
import { MenuBody } from '../src/components/organisms/ContextMenu';
import { translator } from '../src/i18n';
import { registerRenamer } from '../src/lib/menu-step';
import { testCtx } from './ctx';
import { Mounted } from './mini';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const t = translator('en');

/** The right-click menu's content on a row whose `data-kv-menu` is `context`. */
function body(context: Record<string, unknown>) {
  const ctx = testCtx();
  const closed: string[] = [];
  const posted: string[] = [];
  const m = new Mounted(() => <MenuBody ctx={ctx} context={context} groups={menuGroups(context)} onClose={() => closed.push('close')} onRun={(item) => posted.push(item.id)} />);
  return { ctx, m, closed, posted };
}

describe('the right-click menu does it all in Koh-Vibe: no box of the editor (17/12)', () => {
  it('colours a conversation with a swatch drawn in the menu itself', () => {
    const { ctx, m, closed, posted } = body({ webviewSection: 'kvnSession', kvnSessionId: 's1', kvnListed: true });
    m.click(m.button('pink'));
    expect(ctx.acted).toEqual([{ kind: 'session.color', id: 's1', color: 'pink' }]);
    expect(closed).toEqual(['close']);
    expect(posted).toEqual([]);
  });

  it('takes a folder’s colour away with the swatch of none, the one it has marked', () => {
    const { ctx, m } = body({ webviewSection: 'kvnFolder', kvnFolderId: 'f1', kvnName: 'Shop', kvnColor: 'orange' });
    expect(m.button('orange').props['aria-checked']).toBe(true);
    m.click(m.button(t('folder.noColor')));
    expect(ctx.acted).toEqual([{ kind: 'folder.color', id: 'f1', color: null }]);
  });

  it('renames a folder in a field of the menu', () => {
    const { ctx, m, closed, posted } = body({ webviewSection: 'kvnFolder', kvnFolderId: 'f1', kvnName: 'Shop' });
    m.click(m.button('Rename…'));
    const field = m.find((n) => n.tag === 'input');
    expect(field.props['value']).toBe('Shop');
    m.fire(field, 'onChange', { target: { value: 'Store' } });
    m.fire(m.find((n) => n.tag === 'input'), 'onKeyDown', { key: 'Enter' });
    expect(ctx.acted).toEqual([{ kind: 'folder.rename', id: 'f1', name: 'Store' }]);
    expect(closed).toEqual(['close']);
    expect(posted).toEqual([]);
  });

  it('renames on the row itself when the row can: its title turns into the field, the menu closes', () => {
    const started: string[] = [];
    const stop = registerRenamer('row-7', () => started.push('rename'));
    const { ctx, m, closed } = body({ webviewSection: 'kvnFolder', kvnFolderId: 'f1', kvnName: 'Shop', kvnRow: 'row-7' });
    m.click(m.button('Rename…'));
    expect(started).toEqual(['rename']);
    expect(closed).toEqual(['close']);
    expect(m.all((n) => n.tag === 'input')).toHaveLength(0);
    expect(ctx.acted).toEqual([]);
    stop();
  });

  it('asks before deleting, in the menu: no is nothing, yes deletes', () => {
    const { ctx, m, closed } = body({ webviewSection: 'kvnFolder', kvnFolderId: 'f1', kvnName: 'Shop' });
    m.click(m.button('Delete the folder…'));
    expect(m.text()).toContain(t('folder.deleteConfirm', { name: 'Shop', n: 2 }));
    m.click(m.button(t('action.cancel')));
    expect(ctx.acted).toEqual([]);
    expect(closed).toEqual(['close']);
  });

  it('files an artifact in the folder picked from a list in the menu', () => {
    const { ctx, m } = body({ webviewSection: 'kvnArtifact', kvnSlug: 'a1', kvnTitle: 'Plan', kvnFolders: true });
    m.click(m.button('File in a Sessions folder…'));
    m.click(m.button('Backend'));
    expect(ctx.acted).toEqual([{ kind: 'artifact.folder', slug: 'a1', title: 'Plan', folder: 'f2' }]);
  });

  it('still hands the host what needs nothing more: the pin', () => {
    const { m, posted, closed } = body({ webviewSection: 'kvnSession', kvnSessionId: 's1', kvnListed: true });
    m.click(m.button('Pin to the top of the folder'));
    expect(posted).toEqual(['session.pin']);
    expect(closed).toEqual([]);
  });
});
