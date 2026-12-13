import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ViewMessage } from '../../src/shared/protocol';
import type { ViewCtx } from '../src/context';
import { translator } from '../src/i18n';
import { SPRING_MS } from '../src/hooks/useSpringOpen';
import { DEFAULT_UI, type UiState } from '../src/ui-state';
import { SidebarPage } from '../src/views/SidebarPage';
import { Mounted, textOf, type Child, type HostNode } from './mini';
import { testCtx } from './ctx';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const t = translator('en');

/** The sidebar over the sample, with its state kept here as the app would keep it. */
function sidebar(over: Parameters<typeof testCtx>[0] = {}, options: { effects?: boolean } = {}) {
  const posted: ViewMessage[] = [];
  const ctx = testCtx({ bridge: { inEditor: false, post: (m) => void posted.push(m), listen: () => () => undefined, load: () => undefined, save: () => undefined }, ...over });
  let ui: UiState = DEFAULT_UI;
  const m = new Mounted(() => <SidebarPage ctx={ctx} version="1" ui={ui} updateUi={(next) => void (ui = next(ui))} />, options);
  return { ctx, m, posted, ui: () => ui };
}
const tab = (m: Mounted, id: string): HostNode => m.find((n) => n.props['data-flip'] === `tab:${id}`);
const tabs = (m: Mounted): HostNode[] => m.all((n) => n.props['role'] === 'tab');

describe('the sidebar page', () => {
  it('shows the tabs in the order kept, the first one selected, and a panel for what is selected', () => {
    const { m } = sidebar();
    expect(tabs(m).map((n) => String(n.props['data-flip']))).toEqual(DEFAULT_UI.tabOrder.map((id) => `tab:${id}`));
    expect(tab(m, 'sessions').props['aria-selected']).toBe(true);
    expect(m.find((n) => n.props['role'] === 'tabpanel').props['id']).toBe('panel');
  });

  it('keeps the tab chosen at a click, and brings the next section in beside the one left', () => {
    const { m, ui } = sidebar();
    m.click(tab(m, 'artifacts'));
    expect(ui().tab).toBe('artifacts');
    // The one left stays (hidden once out of sight) while the new one comes in: two sections drawn.
    expect(m.all((n) => String(n.props['className']).split(' ')[0] === 'pane')).toHaveLength(2);
  });

  it('goes back to a tab before the one in front just as well', () => {
    const { m, ui } = sidebar();
    m.click(tab(m, 'usage'));
    m.click(tab(m, 'sessions'));
    expect(ui().tab).toBe('sessions');
  });

  it('starts a conversation from the header, busy until the host has built it', () => {
    const tracked: [string, number | undefined][] = [];
    const track: ViewCtx['track'] = (key, p, hold) => {
      tracked.push([key, hold]);
      return p;
    };
    const { ctx, m } = sidebar({ track });
    m.click(m.button(t('action.newSession')));
    expect(ctx.acted).toEqual([{ kind: 'session.new' }]);
    expect(tracked).toEqual([['new:', 4_000]]);
  });

  it('opens the cockpit from the header', () => {
    const { m, posted } = sidebar();
    m.click(m.button(t('action.cockpit')));
    expect(posted).toEqual([{ type: 'openCockpit' }]);
  });

  it('puts the settings in place of the search and the tabs, and takes them away again', () => {
    const { m } = sidebar();
    m.click(m.button(t('settings.title')));
    expect(m.text()).toContain(t('settings.title'));
    expect(tabs(m)).toHaveLength(0);
    expect(m.all((n) => n.tag === 'input' && n.props['type'] === 'search')).toHaveLength(0);
    m.click(m.button(t('settings.close')));
    expect(tabs(m)).toHaveLength(DEFAULT_UI.tabOrder.length);
  });

  it('shows what a search finds in place of the tabs, and the tabs again when it is emptied', () => {
    const { m } = sidebar();
    const box = (): HostNode => m.find((n) => n.tag === 'input');
    m.fire(box(), 'onChange', { target: { value: 'flaky' } });
    expect(tabs(m)).toHaveLength(0);
    expect(m.text()).toContain('Fix the flaky date test');
    m.fire(box(), 'onChange', { target: { value: '' } });
    expect(tabs(m)).toHaveLength(DEFAULT_UI.tabOrder.length);
  });
});

/** Every node under `root` for which `match` holds. */
function within(root: HostNode, match: (n: HostNode) => boolean): HostNode[] {
  const out: HostNode[] = [];
  const walk = (c: Child): void => {
    if (typeof c === 'string') return;
    if (match(c)) out.push(c);
    c.kids.forEach(walk);
  };
  root.kids.forEach(walk);
  return out;
}
const classes = (n: HostNode): string[] => String(n.props['className'] ?? '').split(' ');
/** The section in front, and the ones left beside it. */
const front = (m: Mounted): HostNode => m.find((n) => n.props['className'] === 'pane');
const left = (m: Mounted): HostNode[] => m.all((n) => classes(n).includes('pane-left'));
/** An artifact's row in the Artifacts tab, under `root`: the one that is carried by hand. */
const artifactRows = (root: HostNode, slug: string): HostNode[] => within(root, (n) => classes(n).includes('arow') && String(n.props['data-kv-menu']).includes(`"kvnSlug":"${slug}"`));
/** A folder of conversations, under `root`. */
function folderOf(root: HostNode, id: string): HostNode {
  const found = within(root, (n) => n.tag === 'section').find((sec) => within(sec, (n) => n.props['data-flip-anchor'] === id).length > 0);
  if (found === undefined) throw new Error(`no folder ${id}`);
  return found;
}
const dragEvent = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn(), dataTransfer: { effectAllowed: '', setData: vi.fn(), dropEffect: '' }, relatedTarget: null, currentTarget: { contains: () => false } });

/** The sidebar on its Artifacts tab, with « Holiday menu ideas » (a3, in no folder) — or another — in hand. */
function carrying(slug = 'a3', over: Parameters<typeof testCtx>[0] = {}, options: { effects?: boolean } = {}) {
  const s = sidebar(over, options);
  s.m.click(tab(s.m, 'artifacts'));
  const [row] = artifactRows(front(s.m), slug);
  if (row === undefined) throw new Error(`no row for ${slug}`);
  s.m.fire(row, 'onDragStart', dragEvent());
  /** Holds it over the Sessions tab until the tab opens. */
  const open = (): void => {
    s.m.fire(tab(s.m, 'sessions'), 'onDragEnter', dragEvent());
    vi.advanceTimersByTime(SPRING_MS);
    s.m.render();
  };
  return { ...s, open };
}

describe('the sidebar page: an artifact carried to a folder of conversations (09/12)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('lights the Sessions tab up, and says what it is for, while an artifact is in hand', () => {
    const { m } = sidebar();
    m.click(tab(m, 'artifacts'));
    expect(classes(tab(m, 'sessions'))).not.toContain('tab-target');
    expect(m.text()).not.toContain(t('artifacts.dragToFolder'));
    const [row] = artifactRows(front(m), 'a3');
    m.fire(row as HostNode, 'onDragStart', dragEvent());
    expect(classes(tab(m, 'sessions'))).toContain('tab-target');
    expect(m.find((n) => n.props['role'] === 'status' && classes(n).includes('tab-hint')).kids.map(textOf).join('')).toBe(t('artifacts.dragToFolder'));
    // Let go of: the tab is a tab again.
    m.fire(row as HostNode, 'onDragEnd', dragEvent());
    expect(classes(tab(m, 'sessions'))).not.toContain('tab-target');
    expect(m.text()).not.toContain(t('artifacts.dragToFolder'));
  });

  it('lights nothing up when there is no folder to carry it to', () => {
    const snapshot = { ...testCtx().snapshot, folders: [] };
    const { m } = carrying('a3', { snapshot });
    expect(classes(tab(m, 'sessions'))).not.toContain('tab-target');
    expect(m.text()).not.toContain(t('artifacts.dragToFolder'));
  });

  it('takes the artifact over the lit tab — the pointer says it may go there', () => {
    const { m } = carrying();
    const e = dragEvent();
    m.fire(tab(m, 'sessions'), 'onDragOver', e);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(e.dataTransfer.dropEffect).toBe('move');
  });

  it('opens the Sessions tab once the artifact has stayed over it, and says there what to do with it', () => {
    vi.useFakeTimers();
    const { m, ui } = carrying();
    m.fire(tab(m, 'sessions'), 'onDragEnter', dragEvent());
    expect(classes(tab(m, 'sessions'))).toContain('armed');
    vi.advanceTimersByTime(SPRING_MS - 1);
    m.render();
    expect(ui().tab).toBe('artifacts');
    vi.advanceTimersByTime(1);
    m.render();
    expect(ui().tab).toBe('sessions');
    expect(textOf(front(m))).toContain(t('sessions.dropArtifact', { name: 'Holiday menu ideas' }));
    // Arrived: the tab has nothing more to say.
    expect(classes(tab(m, 'sessions'))).not.toContain('tab-target');
  });

  it('stays on the Artifacts tab when the artifact only crossed the lit tab', () => {
    vi.useFakeTimers();
    const { m, ui } = carrying();
    m.fire(tab(m, 'sessions'), 'onDragEnter', dragEvent());
    m.fire(tab(m, 'sessions'), 'onDragLeave', dragEvent());
    expect(classes(tab(m, 'sessions'))).not.toContain('armed');
    vi.advanceTimersByTime(SPRING_MS * 2);
    m.render();
    expect(ui().tab).toBe('artifacts');
  });

  it('files it in the folder it is dropped on, comes back to the Artifacts tab, and says there where it went', async () => {
    vi.useFakeTimers();
    const { ctx, m, ui, open } = carrying();
    open();
    const f1 = folderOf(front(m), 'f1');
    const over = dragEvent();
    m.fire(f1, 'onDragOver', over);
    expect(over.preventDefault).toHaveBeenCalled();
    m.fire(folderOf(front(m), 'f1'), 'onDrop', dragEvent());
    expect(ctx.acted).toEqual([{ kind: 'artifact.folder', slug: 'a3', title: 'Holiday menu ideas', folder: 'f1' }]);
    expect(ui().tab).toBe('artifacts');
    expect(m.text()).not.toContain(t('sessions.dropArtifact', { name: 'Holiday menu ideas' }));
    // Once the host has answered: the row names the folder, a moment.
    await vi.advanceTimersByTimeAsync(0);
    m.render();
    const name = ctx.snapshot.folders.find((f) => f.id === 'f1')?.name ?? '';
    const said = t('artifacts.filedIn', { name });
    expect(artifactRows(front(m), 'a3').every((r) => textOf(r).includes(said))).toBe(true);
    expect(artifactRows(front(m), 'a1').some((r) => textOf(r).includes(said))).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    m.render();
    expect(textOf(front(m))).not.toContain(said);
  });

  it('says nothing on the row when the host could not file it', async () => {
    vi.useFakeTimers();
    const { ctx, m, open } = carrying('a3', { act: async () => ({ ok: false, error: 'failed' as const }) });
    open();
    m.fire(folderOf(front(m), 'f1'), 'onDrop', dragEvent());
    await vi.advanceTimersByTimeAsync(0);
    m.render();
    const name = ctx.snapshot.folders.find((f) => f.id === 'f1')?.name ?? '';
    expect(textOf(front(m))).not.toContain(t('artifacts.filedIn', { name }));
  });

  it('does not offer the folder that already holds it', () => {
    vi.useFakeTimers();
    // « API error budget » (a2) is filed in f2.
    const { m, open } = carrying('a2');
    open();
    const own = dragEvent();
    m.fire(folderOf(front(m), 'f2'), 'onDragOver', own);
    expect(own.preventDefault).not.toHaveBeenCalled();
    const other = dragEvent();
    m.fire(folderOf(front(m), 'f1'), 'onDragOver', other);
    expect(other.preventDefault).toHaveBeenCalled();
  });

  it('comes back to the Artifacts tab when it is let go of anywhere else, and files nothing', () => {
    vi.useFakeTimers();
    const { ctx, m, ui, open } = carrying();
    open();
    // The row it was picked up from is in the section left: it is the one the browser tells the drag has ended.
    const [row] = left(m).flatMap((p) => artifactRows(p, 'a3'));
    m.fire(row as HostNode, 'onDragEnd', dragEvent());
    expect(ui().tab).toBe('artifacts');
    expect(ctx.acted).toEqual([]);
  });

  it('stays on the Artifacts tab when it is let go of without ever leaving it', () => {
    const { m, ui } = carrying();
    const [row] = artifactRows(front(m), 'a3');
    m.fire(row as HostNode, 'onDragEnd', dragEvent());
    expect(ui().tab).toBe('artifacts');
  });

  it('keeps the list of folders still under the artifact: no folder opens by itself, as one does for the conversation in front', () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { requestAnimationFrame: () => 0 });
    vi.stubGlobal('document', new EventTarget());
    // « Write the release notes » is in front, in the folder f1 — folded.
    const toggled: string[] = [];
    const folded = { isFolded: (k: string) => k === 'f1', toggle: (k: string) => void toggled.push(k) };
    const plain = sidebar(folded, { effects: true });
    plain.m.click(tab(plain.m, 'artifacts'));
    toggled.length = 0;
    // Come to by a click, the list opens the folder of the conversation in front.
    plain.m.click(tab(plain.m, 'sessions'));
    expect(toggled).toEqual(['f1']);
    const { open } = carrying('a3', folded, { effects: true });
    toggled.length = 0;
    open();
    expect(toggled).toEqual([]);
  });

  it('keeps the row in hand in the page while its tab is out of sight — the browser ends the drag on it', () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { requestAnimationFrame: () => 0 });
    vi.stubGlobal('document', new EventTarget());
    const { m, open } = carrying('a3', {}, { effects: true });
    open();
    // The Artifacts tab has left and is hidden, yet still drawn: its row is there.
    const gone = (): HostNode[] => m.all((n) => classes(n).includes('pane-gone'));
    expect(gone().flatMap((p) => artifactRows(p, 'a3'))).not.toHaveLength(0);
    const [row] = gone().flatMap((p) => artifactRows(p, 'a3'));
    m.fire(row as HostNode, 'onDragEnd', dragEvent());
    // Nothing in hand any more: what is out of sight is not drawn.
    expect(gone().flatMap((p) => p.kids)).toHaveLength(0);
  });
});
