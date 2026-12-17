import { useMemo, useRef, useState } from 'react';
import type { ViewCtx } from '../context';
import type { Carry } from '../hooks/useCarry';
import { useDragScroll } from '../hooks/useDragScroll';
import { LANDED_MS, useFlash } from '../hooks/useFlash';
import { useShortcuts } from '../hooks/useShortcuts';
import { KEYS, shortcut } from '../lib/shortcuts';
import { artifactSections, placeIn } from '../sections';
import { Icon } from '../components/atoms/Icon';
import { IconButton } from '../components/atoms/IconButton';
import { SectionLabel } from '../components/atoms/SectionLabel';
import { Section } from '../components/molecules/Section';
import type { ArtifactDnd, ArtifactDrag } from '../components/organisms/artifact-dnd';
import { ArtifactRow } from '../components/organisms/ArtifactRow';
import { CloudBar } from '../components/organisms/CloudBar';
import { NewProject } from '../components/organisms/NewProject';
import { ProjectSection } from '../components/organisms/ProjectSection';

/**
 * The artifacts of claude.ai. `carry`: what takes one picked up here to a
 * folder of conversations, on the Sessions tab (09/12, hooks/useCarry.ts).
 */
export function ArtifactsTab({ ctx, carry, front = true }: { ctx: ViewCtx; carry?: Carry; front?: boolean }) {
  const { t, snapshot } = ctx;
  const items = snapshot.artifacts?.items ?? [];
  // Artifacts move between projects by being dragged there (16/11) — onto a
  // project, onto « Other » to leave theirs, or onto « New project ».
  const [drag, setDrag] = useState<ArtifactDrag | undefined>();
  const [landed, flashLanded] = useFlash<ArtifactDrag>(LANDED_MS);
  // The projects as they are dragged (21/11), by their heading: shown at once, before the host writes it back.
  const [moving, setMoving] = useState<string | undefined>();
  const saved = snapshot.artifacts?.order;
  // Kept until the host's order changes: to this one once written, or to another window's.
  const savedKey = (saved ?? []).join('\n');
  const [placed, setPlaced] = useState<{ order: string[]; over: string } | undefined>();
  const order = placed !== undefined && placed.over === savedKey ? placed.order : (saved ?? []);
  // Dragging near the list's top or bottom edge scrolls it: the projects are many (hooks/useDragScroll.ts).
  const root = useRef<HTMLDivElement>(null);
  useDragScroll(root, drag !== undefined || moving !== undefined);
  // The folders made by hand show though they hold nothing — and though the list is empty.
  const made = snapshot.artifacts?.folders ?? [];
  const s = artifactSections(items, made, order);
  const named = s.projects.flatMap((p) => (p.project === undefined ? [] : [p.project]));
  const dnd = useMemo<ArtifactDnd>(
    () => ({
      drag,
      // In hand here, it is in hand for the folders of conversations too; let go of, for neither.
      setDrag: (d) => {
        setDrag(d);
        if (d === undefined) carry?.drop();
        else carry?.take({ slug: d.slug, title: items.find((a) => a.slug === d.slug)?.title ?? '' });
      },
      landed,
      filedIn: carry?.filed,
      file: (d, project) => {
        setDrag(undefined);
        // Little motion in this tab, on purpose: only where it landed shows, a moment — and nothing with animations off.
        if (ctx.animate) flashLanded({ slug: d.slug, project: project ?? undefined });
        void ctx.track(d.slug, ctx.act({ kind: 'artifact.project', slugs: [d.slug], project }));
      },
      moving,
      setMoving,
      place: (name, target, after) => {
        setMoving(undefined);
        const next = placeIn(named, name, target, after);
        if (next.join('\n') === named.join('\n')) return;
        setPlaced({ order: next, over: savedKey });
        void ctx.act({ kind: 'artifact.orderProjects', order: next });
      },
    }),
    [drag, landed, flashLanded, moving, named.join('\n'), savedKey, ctx, carry, items],
  );
  // Unfold all, fold all (11/12). Pinned and Recent start open and are in the fold list once folded;
  // the projects start folded and are in it once opened (ProjectSection): each set goes its own way.
  const shelves = [...(s.pinned.length > 0 ? ['art:pinned'] : []), ...(items.length > 0 ? ['art:recent'] : [])];
  const projectKeys = s.projects.map((p) => `proj:${p.project ?? ''}`);
  const foldAll = (fold: boolean): void => {
    ctx.setFolded(shelves, fold);
    ctx.setFolded(projectKeys, !fold);
  };
  const canFold = shelves.length + projectKeys.length > 0;
  // Live only while the tab is in front (13/12).
  useShortcuts({ [KEYS.foldAll]: () => foldAll(true), [KEYS.unfoldAll]: () => foldAll(false) }, front && canFold);
  const folds = canFold && (
    <>
      <IconButton icon="unfoldAll" label={t('action.unfoldAll')} onClick={() => foldAll(false)} shortcut={shortcut(KEYS.unfoldAll, t('action.unfoldAll'), t)} />
      <IconButton icon="foldAll" label={t('action.foldAll')} onClick={() => foldAll(true)} shortcut={shortcut(KEYS.foldAll, t('action.foldAll'), t)} />
    </>
  );
  const bar = <CloudBar ctx={ctx} what="artifacts" at={snapshot.artifacts?.at} tools={folds} front={front} />;
  // « New folder » first, then the projects (16/11): at the top, it is seen without scrolling past every project.
  const projects = (
    <>
      <NewProject ctx={ctx} dnd={dnd} />
      {s.projects.map((p) => (
        <ProjectSection key={`proj:${p.project ?? ''}`} ctx={ctx} project={p.project} items={p.items} dnd={dnd} made={p.project !== undefined && made.includes(p.project)} />
      ))}
      {/* « Other » only shows while it holds something: carried, an artifact still needs it to leave its project. */}
      {drag !== undefined && drag.project !== undefined && !s.projects.some((p) => p.project === undefined) && <ProjectSection ctx={ctx} project={undefined} items={[]} dnd={dnd} />}
    </>
  );
  if (items.length === 0) {
    return (
      <div ref={root}>
        {bar}
        <p className="hint pad">{t('artifacts.none')}</p>
        {projects}
      </div>
    );
  }
  return (
    <div ref={root}>
      {bar}
      {/* Pinned and Recent stay on top, open by default; they fold away when they take too much room (14/11). */}
      {s.pinned.length > 0 && (
        <Section title={t('artifacts.pinned')} count={s.pinned.length} marker={<Icon name="pin" size={13} />} folded={ctx.isFolded('art:pinned')} onToggle={() => ctx.toggle('art:pinned')}>
          {s.pinned.map((a) => (
            <ArtifactRow key={a.slug} ctx={ctx} a={a} dnd={dnd} />
          ))}
        </Section>
      )}
      <Section title={t('artifacts.recent')} count={s.recent.length} folded={ctx.isFolded('art:recent')} onToggle={() => ctx.toggle('art:recent')}>
        {s.recent.map((a) => (
          <ArtifactRow key={a.slug} ctx={ctx} a={a} dnd={dnd} />
        ))}
      </Section>
      <SectionLabel>{t('artifacts.byProject')}</SectionLabel>
      {projects}
    </div>
  );
}
