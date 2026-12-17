/**
 * claude.ai for the web views: the artifacts and routines lists, and the
 * calls that change them — the engine's own modules, wired the way the
 * classic interface wires them (src/ui/cloud-views.ts).
 *
 * The lists are `Feed`s on the shared cache files (src/cloud/feed.ts): at
 * most one request every five minutes whichever window asks, and only while
 * a view shows them (`cloud-cache-5min`, kept in the triage).
 */
import { deleteArtifact, renameArtifact, setArtifactPinned } from '../../../src/artifacts/api';
import type { CloudDeps } from '../../../src/cloud/account';
import { cloudFeeds } from '../../../src/cloud/feeds';
import { runRoutine, setRoutineEnabled } from '../../../src/routines/api';
import type { Routine } from '../../../src/routines/model';

/** What actions.ts needs of claude.ai — an interface, so its tests need no network. */
export interface CloudActions {
  renameArtifact(slug: string, title: string): Promise<boolean>;
  pinArtifact(slug: string, pinned: boolean): Promise<boolean>;
  deleteArtifact(slug: string): Promise<boolean>;
  runRoutine(id: string): Promise<boolean>;
  setRoutineEnabled(id: string, enabled: boolean): Promise<boolean>;
  /** The routine as the freshest list knows it — a row's copy may be stale. */
  routine(id: string): Promise<Routine | undefined>;
  refresh(what: 'artifacts' | 'routines', force: boolean): Promise<void>;
}

export function cloudActions(home: string, cloud: CloudDeps, now: () => number = Date.now): CloudActions {
  const { routines, artifacts } = cloudFeeds(home, cloud, now);
  return {
    renameArtifact: (slug, title) => renameArtifact(slug, title, cloud),
    pinArtifact: (slug, pinned) => setArtifactPinned(slug, pinned, cloud),
    deleteArtifact: (slug) => deleteArtifact(slug, cloud),
    runRoutine: (id) => runRoutine(id, cloud),
    setRoutineEnabled: (id, enabled) => setRoutineEnabled(id, enabled, cloud),
    async routine(id) {
      const view = await routines.read();
      return view.kind === 'ready' ? view.snapshot.items.find((r) => r.id === id) : undefined;
    },
    refresh: (what, force) => (what === 'artifacts' ? artifacts : routines).refresh(force),
  };
}
