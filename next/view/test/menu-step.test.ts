import { describe, expect, it } from 'vitest';
import type { Action } from '../../src/shared/actions';
import { sampleSnapshot } from '../src/fixture';
import { translator } from '../src/i18n';
import { stepPlan, type StepPlan } from '../src/lib/menu-step';

const t = translator('en');
const snap = sampleSnapshot(0);
const plan = (step: Parameters<typeof stepPlan>[0], context: Record<string, unknown>): StepPlan | undefined => stepPlan(step, context, snap, t);

function renamed(p: StepPlan | undefined, name: string): Action | undefined {
  if (p?.kind !== 'rename') throw new Error('not a rename');
  return p.apply(name);
}

describe('what a right-click shows next, in the menu itself (17/12)', () => {
  it('renames a folder with what was typed, and sends nothing for a blank, too long or unchanged name', () => {
    const p = plan('rename', { webviewSection: 'kvnFolder', kvnFolderId: 'f1', kvnName: 'Shop' });
    expect(p).toMatchObject({ kind: 'rename', initial: 'Shop' });
    expect(renamed(p, '  Store ')).toEqual({ kind: 'folder.rename', id: 'f1', name: 'Store' });
    expect(renamed(p, '   ')).toBeUndefined();
    expect(renamed(p, 'Shop')).toBeUndefined();
    expect(renamed(p, 'x'.repeat(81))).toBeUndefined();
  });

  it('renames an artifact, and a project of artifacts with the pages it holds', () => {
    expect(renamed(plan('rename', { webviewSection: 'kvnArtifact', kvnSlug: 'a1', kvnTitle: 'Old' }), 'New')).toEqual({ kind: 'artifact.rename', slug: 'a1', title: 'New' });
    const project = snap.artifacts?.items.find((a) => a.project !== undefined)?.project;
    if (project === undefined) throw new Error('the sample has no project');
    const slugs = (snap.artifacts?.items ?? []).filter((a) => a.project === project).map((a) => a.slug);
    expect(renamed(plan('rename', { webviewSection: 'kvnArtProject', kvnName: project }), 'Renamed')).toEqual({ kind: 'artifact.renameProject', from: project, to: 'Renamed', slugs });
  });

  it('colours a folder or a conversation, from the colour it has now, or takes it away', () => {
    const f = plan('color', { webviewSection: 'kvnFolder', kvnFolderId: 'f1', kvnColor: 'orange' });
    if (f?.kind !== 'color') throw new Error('not a colour');
    expect(f.current).toBe('orange');
    expect(f.apply('pink')).toEqual({ kind: 'folder.color', id: 'f1', color: 'pink' });
    const s = plan('color', { webviewSection: 'kvnSession', kvnSessionId: 's1' });
    if (s?.kind !== 'color') throw new Error('not a colour');
    expect(s.current).toBeUndefined();
    expect(s.apply(null)).toEqual({ kind: 'session.color', id: 's1', color: null });
  });

  it('asks before deleting a folder, an artifact, or running a routine — as the row’s « ⋯ » does', () => {
    expect(plan('delete', { webviewSection: 'kvnFolder', kvnFolderId: 'f1', kvnName: 'Shop' })).toEqual({
      kind: 'confirm',
      text: t('folder.deleteConfirm', { name: 'Shop', n: 2 }),
      yes: t('folder.delete'),
      danger: true,
      action: { kind: 'folder.delete', id: 'f1' },
    });
    expect(plan('delete', { webviewSection: 'kvnArtifact', kvnSlug: 'a1', kvnTitle: 'Plan' })).toMatchObject({ kind: 'confirm', danger: true, action: { kind: 'artifact.delete', slug: 'a1' }, done: t('artifacts.deleted', { name: 'Plan' }) });
    expect(plan('run', { webviewSection: 'kvnRoutine', kvnRoutineId: 'r1', kvnName: 'Daily' })).toMatchObject({
      kind: 'confirm',
      text: t('routines.runConfirm', { name: 'Daily' }),
      danger: false,
      action: { kind: 'routine.run', id: 'r1' },
    });
  });

  it('lists the folders to file an artifact in, and the way out of the one it is in', () => {
    const out = plan('folder', { webviewSection: 'kvnArtifact', kvnSlug: 'a1', kvnTitle: 'Plan' });
    if (out?.kind !== 'pick') throw new Error('not a pick');
    expect(out.options.map((o) => o.label)).toEqual(snap.folders.map((f) => f.name));
    const inF2 = plan('folder', { webviewSection: 'kvnArtifact', kvnSlug: 'a1', kvnTitle: 'Plan', kvnFolderId: 'f2' });
    if (inF2?.kind !== 'pick') throw new Error('not a pick');
    expect(inF2.options.find((o) => o.current)?.label).toBe('Backend');
    expect(inF2.options.at(-1)).toEqual({ label: t('artifacts.noFolder'), current: false, action: { kind: 'artifact.folder', slug: 'a1', title: 'Plan' } });
  });

  it('shows nothing when the row lacks what the step needs', () => {
    expect(plan('rename', { webviewSection: 'kvnFolder' })).toBeUndefined();
    expect(plan('color', { webviewSection: 'kvnArtifact', kvnSlug: 'a1' })).toBeUndefined();
    expect(plan('run', { webviewSection: 'kvnRoutine' })).toBeUndefined();
  });
});
