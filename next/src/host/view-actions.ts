/**
 * What each view's messages can ask of the extension, beyond the hub: one set
 * per view, since the tab a view shows is its own.
 */
import { runMenu, type MenuDeps } from './menus';
import type { ArtifactOpener } from './artifact-open';
import type { CloudActions } from './cloud';
import type { Hub } from './hub';
import type { Machine } from './machine';
import type { HostActions } from './host-actions';
import type { Surface } from '../shared/protocol';
import type { ViewActions } from './surfaces';
import type { ViewState } from './view-state';

interface ViewActionsDeps {
  view: ViewState;
  hub: Pick<Hub, 'refresh'>;
  cloud: Pick<CloudActions, 'refresh'>;
  artifacts: Pick<ArtifactOpener, 'open'>;
  host: Pick<HostActions, 'act' | 'focus' | 'reopen'> & { menuDeps: MenuDeps };
  openCockpit(sessionId?: string): void;
  machine: Pick<Machine, 'read'>;
}

export function viewActions(surface: Surface, deps: ViewActionsDeps): ViewActions {
  const { view, hub, cloud, artifacts, host, openCockpit, machine } = deps;
  const key = {};
  return {
    act: host.act,
    openCockpit: (sessionId) => openCockpit(sessionId),
    sheet(sessionId) {
      view.sheetFor = sessionId ?? undefined;
      void hub.refresh();
    },
    ready(post) {
      if (surface !== 'cockpit' || view.pendingSheet === undefined) return;
      post({ type: 'showSheet', sessionId: view.pendingSheet });
      view.pendingSheet = undefined;
    },
    openSession: host.focus,
    reopenClosed: host.reopen,
    openArtifact: (slug) => void artifacts.open(slug),
    menu: (item, ctx) => runMenu(item, ctx, host.menuDeps),
    machine: () => machine.read(),
    async showTab(tab) {
      const shown = tab !== undefined && view.showing(tab);
      view.show(key, tab);
      // A cloud tab just shown: its list may be stale; refresh(false) asks
      // claude.ai only if the shared cache is older than five minutes.
      if (tab === 'artifacts' || tab === 'routines') void cloud.refresh(tab, false);
      // A tab no view showed yet, with a reading of its own: the processes,
      // the conversations' spending (spend.ts) — read now, not at the next build.
      if ((tab === 'usage' || tab === 'processes') && !shown) await hub.refresh();
    },
  };
}
