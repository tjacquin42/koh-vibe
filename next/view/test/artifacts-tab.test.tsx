import { describe, expect, it, vi } from 'vitest';
import { translator } from '../src/i18n';
import { ArtifactsTab } from '../src/views/Artifacts';
import { Mounted, textOf, type HostNode } from './mini';
import { testCtx } from './ctx';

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
