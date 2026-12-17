import { describe, expect, it, vi } from 'vitest';
import { translator } from '../src/i18n';
import { ArtifactsTab } from '../src/views/Artifacts';
import { Mounted, textOf, type HostNode } from './mini';
import { testCtx } from './ctx';
import { renameInRow } from '../src/lib/menu-step';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const t = translator('en');

/** What the buttons of the bar over the list say, in the order they stand. */
function barButtons(m: Mounted): string[] {
  const act = m.find((n) => n.props['className'] === 'cloudbar-act');
  const out: string[] = [];
  const walk = (n: HostNode | string): void => {
    if (typeof n === 'string') return;
    if (n.tag === 'button') out.push(typeof n.props['aria-label'] === 'string' ? n.props['aria-label'] : textOf(n).trim());
    else n.kids.forEach(walk);
  };
  act.kids.forEach(walk);
  return out;
}

describe('the bar over the artifacts (11/12)', () => {
  const withTidy = () => {
    const base = testCtx();
    return { ...base.snapshot, tidy: { ask: true, rules: [] } };
  };

  it('offers, in this order: unfold all, fold all, the tidying rules, Tidy', () => {
    const m = new Mounted(() => <ArtifactsTab ctx={testCtx({ snapshot: withTidy() })} />);
    expect(barButtons(m)).toEqual([t('action.unfoldAll'), t('action.foldAll'), t('tidy.rulesTitle'), t('tidy.button')]);
  });

  it('folds every section at once — Pinned and Recent, which start open, and every project, which start folded', () => {
    const calls: [string[], boolean][] = [];
    const m = new Mounted(() => <ArtifactsTab ctx={testCtx({ snapshot: withTidy(), setFolded: (keys, on) => void calls.push([[...keys], on]) })} />);
    m.click(m.button(t('action.foldAll')));
    const shelves = calls.find(([, on]) => on);
    const projects = calls.find(([, on]) => !on);
    expect(shelves?.[0].sort()).toEqual(['art:pinned', 'art:recent']);
    // The fold list holds the projects that are OPEN: folding them takes them out of it.
    expect(projects?.[0].sort()).toEqual(['proj:', 'proj:api', 'proj:shop-front', 'proj:Veille'].sort());
  });

  it('unfolds every section at once', () => {
    const calls: [string[], boolean][] = [];
    const m = new Mounted(() => <ArtifactsTab ctx={testCtx({ snapshot: withTidy(), setFolded: (keys, on) => void calls.push([[...keys], on]) })} />);
    m.click(m.button(t('action.unfoldAll')));
    expect(calls.find(([, on]) => !on)?.[0].sort()).toEqual(['art:pinned', 'art:recent']);
    expect(calls.find(([, on]) => on)?.[0].sort()).toEqual(['proj:', 'proj:api', 'proj:shop-front', 'proj:Veille'].sort());
  });
});

describe('renamed from the right-click on their own line (17/12)', () => {
  const contexts = (m: Mounted, section: string): Record<string, unknown>[] =>
    m
      .all((n) => typeof n.props['data-kv-menu'] === 'string' && String(n.props['data-kv-menu']).includes(`"${section}"`))
      .map((n) => JSON.parse(String(n.props['data-kv-menu'])) as Record<string, unknown>);

  it('turns a project’s title into its field', () => {
    const m = new Mounted(() => <ArtifactsTab ctx={testCtx()} />, { effects: true });
    const [project] = contexts(m, 'kvnArtProject');
    if (project === undefined) throw new Error('no project heading');
    expect(renameInRow(project)).toBe(true);
    m.render();
    expect(m.find((n) => n.tag === 'input').props['value']).toBe(project['kvnName']);
    m.unmount();
  });

  it('turns an artifact’s title into its field', () => {
    const m = new Mounted(() => <ArtifactsTab ctx={testCtx()} />, { effects: true });
    const [artifact] = contexts(m, 'kvnArtifact');
    if (artifact === undefined) throw new Error('no artifact row');
    expect(renameInRow(artifact)).toBe(true);
    m.render();
    expect(m.find((n) => n.tag === 'input').props['value']).toBe(artifact['kvnTitle']);
    m.unmount();
  });
});
