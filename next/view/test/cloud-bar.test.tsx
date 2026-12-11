import { describe, expect, it, vi } from 'vitest';
import { CloudBar } from '../src/components/organisms/CloudBar';
import type { ViewCtx } from '../src/context';
import { translator } from '../src/i18n';
import { Mounted, textOf } from './mini';
import { NOW, testCtx } from './ctx';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./mini')).hooks }));

const t = translator('en');

describe('the bar showing how old claude.ai’s list is', () => {
  const bar2 = (what: 'artifacts' | 'routines', at: number | undefined, over = {}) => {
    const ctx = testCtx(over);
    return { ctx, m: new Mounted(() => <CloudBar ctx={ctx} what={what} at={at} />) };
  };
  const withTidy = (ask: boolean, rules: string[] = ['Recipes go to Cooking']) => {
    const base = testCtx();
    return { snapshot: { ...base.snapshot, tidy: { ask, rules } } };
  };

  it('says how old the list is, or that it was never read', () => {
    expect(bar2('routines', NOW - 120_000).m.text()).toContain(t('cloud.age', { age: '2 min' }));
    expect(bar2('routines', undefined).m.text()).toContain(t('cloud.never'));
  });

  it('asks the host to read the routines again at its button', () => {
    const { ctx, m } = bar2('routines', NOW);
    m.click(m.button(t('cloud.refresh')));
    expect(ctx.acted).toEqual([{ kind: 'cloud.refresh', what: 'routines' }]);
  });

  it('is busy from the click, through the host’s own busy mark, while the list is being read again', () => {
    const marked = new Set<string>();
    const track: ViewCtx['track'] = (key, p) => {
      marked.add(key);
      return p;
    };
    const { m } = bar2('routines', NOW, { track, isBusy: (k: string) => marked.has(k) });
    expect(m.button(t('cloud.refresh')).props['disabled']).toBe(false);
    m.click(m.button(t('cloud.refresh')));
    expect([...marked]).toEqual(['cloud:routines']);
    expect(m.button(t('cloud.refreshing')).props['disabled']).toBe(true);
  });

  it('offers no tidying on the routines', () => {
    const { m } = bar2('routines', NOW, withTidy(false));
    expect(m.all((n) => n.tag === 'button' && n.props['aria-label'] === t('tidy.rulesTitle'))).toHaveLength(0);
    expect(m.button(t('cloud.refresh'))).toBeDefined();
  });

  it('tidies at once when the person asked not to be asked, and says how many pages it filed', async () => {
    const notes: string[] = [];
    const { ctx, m } = bar2('artifacts', NOW, { ...withTidy(false), act: async () => ({ ok: true, count: 3 }), notify: (s: string) => notes.push(s) });
    void ctx;
    m.click(m.button(t('tidy.button')));
    await vi.waitFor(() => expect(notes).toEqual([t('tidy.done', { n: 3 })]));
  });

  it('says nothing was filed when nothing was', async () => {
    const notes: string[] = [];
    const { m } = bar2('artifacts', NOW, { ...withTidy(false), act: async () => ({ ok: true }), notify: (s: string) => notes.push(s) });
    m.click(m.button(t('tidy.button')));
    await vi.waitFor(() => expect(notes).toEqual([t('tidy.none')]));
  });

  it('says nothing when the tidying failed', async () => {
    const notes: string[] = [];
    const acts: unknown[] = [];
    const { m } = bar2('artifacts', NOW, {
      ...withTidy(false),
      act: async (a: unknown) => {
        acts.push(a);
        return { ok: false, error: 'failed' };
      },
      notify: (s: string) => notes.push(s),
    });
    m.click(m.button(t('tidy.button')));
    await vi.waitFor(() => expect(acts).toEqual([{ kind: 'artifact.tidy' }]));
    await Promise.resolve();
    expect(notes).toEqual([]);
  });

  it('shows the tidying under way, from the host’s own busy mark', () => {
    const { m } = bar2('artifacts', NOW, { ...withTidy(false), isBusy: (k: string) => k === 'tidy' });
    expect(m.button(t('tidy.running')).props['disabled']).toBe(true);
  });

  it('asks first when it is told to: what it does, and three ways out', () => {
    const { ctx, m } = bar2('artifacts', NOW, withTidy(true));
    m.click(m.button(t('tidy.button')));
    expect(m.text()).toContain(t('tidy.explain'));
    m.click(m.button(t('action.cancel')));
    expect(m.all((n) => n.props['role'] === 'dialog')).toHaveLength(0);
    expect(ctx.acted).toEqual([]);
  });

  it('runs the tidying from its question, and no longer asks when the box is ticked', async () => {
    const { ctx, m } = bar2('artifacts', NOW, withTidy(true));
    m.click(m.button(t('tidy.button')));
    m.fire(m.find((n) => n.tag === 'input' && n.props['type'] === 'checkbox'), 'onChange', { target: { checked: true } });
    m.click(m.button(t('tidy.run')));
    await vi.waitFor(() => expect(ctx.acted).toEqual([{ kind: 'tidy.settings', ask: false }, { kind: 'artifact.tidy' }]));
    expect(m.all((n) => n.props['role'] === 'dialog')).toHaveLength(0);
  });

  it('runs it, still asking next time, when the box is left alone', async () => {
    const { ctx, m } = bar2('artifacts', NOW, withTidy(true));
    m.click(m.button(t('tidy.button')));
    m.click(m.button(t('tidy.run')));
    await vi.waitFor(() => expect(ctx.acted).toEqual([{ kind: 'artifact.tidy' }]));
  });

  it('only lists the artifacts again when that is all that is wanted', () => {
    const { ctx, m } = bar2('artifacts', NOW, withTidy(true));
    m.click(m.button(t('tidy.button')));
    m.click(m.button(t('tidy.listOnly')));
    expect(ctx.acted).toEqual([{ kind: 'cloud.refresh', what: 'artifacts' }]);
  });

  it('adds a rule or opens the rules from the question, closing it', () => {
    const { ctx, m } = bar2('artifacts', NOW, withTidy(true));
    m.click(m.button(t('tidy.button')));
    m.click(m.button(t('tidy.addRule')));
    expect(m.all((n) => n.props['role'] === 'dialog')).toHaveLength(0);
    m.click(m.button(t('tidy.button')));
    m.click(m.button(t('tidy.openRules')));
    expect(ctx.acted).toEqual([
      { kind: 'tidy.rules', mode: 'add' },
      { kind: 'tidy.rules', mode: 'open' },
    ]);
  });

  it('keeps the rules at hand beside the button: their list, and the way to add one or open the file', () => {
    const { ctx, m } = bar2('artifacts', NOW, withTidy(false));
    const rulesButton = (): ReturnType<Mounted['button']> => m.button(t('tidy.rulesTitle'));
    m.click(rulesButton());
    expect(m.all((n) => n.tag === 'li').map(textOf)).toEqual(['Recipes go to Cooking']);
    m.click(m.button(t('tidy.addRule')));
    expect(m.all((n) => n.tag === 'li')).toHaveLength(0);
    m.click(rulesButton());
    m.click(m.button(t('tidy.openRules')));
    expect(ctx.acted).toEqual([
      { kind: 'tidy.rules', mode: 'add' },
      { kind: 'tidy.rules', mode: 'open' },
    ]);
    // A second click on the button shuts them.
    m.click(rulesButton());
    m.click(rulesButton());
    expect(m.all((n) => n.tag === 'li')).toHaveLength(0);
  });
});
