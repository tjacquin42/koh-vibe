import { memo, useMemo, useRef, useState } from 'react';
import type { SidebarTab } from '../../../src/shared/protocol';
import type { ViewCtx } from '../context';
import { useCarry, type Carry } from '../hooks/useCarry';
import { usePaneNav } from '../hooks/usePaneNav';
import { usePeekGroup } from '../hooks/usePeekGroup';
import { useScrollKeep } from '../hooks/useScrollKeep';
import { useShortcuts } from '../hooks/useShortcuts';
import { KEYS, tabKey } from '../lib/shortcuts';
import { search } from '../search';
import type { UiState } from '../ui-state';
import type { IconName } from '../components/atoms/Icon';
import { SearchBox } from '../components/molecules/SearchBox';
import { TabBar } from '../components/molecules/TabBar';
import { StatusPeek } from '../components/organisms/StatusPeek';
import { Header } from '../components/organisms/Header';
import { UsageStrip } from '../components/organisms/UsageStrip';
import { ArtifactsTab } from './Artifacts';
import { ProcessesTab } from './Processes';
import { Results } from './Results';
import { RoutinesTab } from './Routines';
import { SessionsTab } from './Sessions';
import { SettingsPanel } from './Settings';
import { UsageTab } from './Usage';

const TAB_ICON: Record<SidebarTab, IconName> = { sessions: 'chat', artifacts: 'doc', routines: 'clock', processes: 'term', usage: 'bars' };

/** The key of the header's « new conversation », for its busy mark (busy.ts). */
const NEW = 'new:';

/**
 * W1: the sidebar. Its header, then the settings in place of everything
 * else, or: the search, the tabs — a search's results in their place — the
 * chosen tab, and the usage at the foot.
 */
export function SidebarPage({ ctx, version, ui, updateUi }: { ctx: ViewCtx; version: string; ui: UiState; updateUi(next: (prev: UiState) => UiState): void }) {
  const { t, snapshot } = ctx;
  const [query, setQuery] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const results = useMemo(() => search(snapshot, query), [snapshot, query]);
  // The three counts share one bubble (hooks/usePeekGroup.ts).
  const peeks = usePeekGroup();
  // Two fingers left or right: the next or the previous tab, pushed in as macOS moves
  // between its spaces (21/11) — and the same push on a click on a tab.
  const panel = useRef<HTMLElement>(null);
  // An artifact picked up in the Artifacts tab goes to a folder of conversations by way of the Sessions tab (09/12).
  const { panes, select } = usePaneNav(panel, ui.tabOrder, ui.tab, ctx.animate, (tab) => updateUi((prev) => ({ ...prev, tab })), !settingsOpen && results === undefined);
  // The folders show from their top, and the artifacts are found again where they were left (hooks/useScrollKeep.ts).
  const place = useScrollKeep(panel, ui.tab);
  const carry = useCarry({
    open: () => {
      place.leave();
      select('sessions');
    },
    back: () => {
      place.back();
      select('artifacts');
    },
  });
  const carrying = carry.artifact !== undefined;
  const searchField = useRef<HTMLInputElement>(null);
  const openCockpit = (): void => ctx.bridge.post({ type: 'openCockpit' });
  const startNew = (): void => void ctx.track(NEW, ctx.act({ kind: 'session.new' }), 4_000);
  // The sidebar's keys (lib/shortcuts.ts): the header's, the search, the tabs by their number — over the settings, only theirs.
  const keys: Record<string, () => void> = {
    [KEYS.newSession]: startNew,
    [KEYS.cockpit]: openCockpit,
    [KEYS.settings]: () => setSettingsOpen((v) => !v),
  };
  if (settingsOpen) keys[KEYS.close] = () => setSettingsOpen(false);
  else keys[KEYS.search] = () => searchField.current?.focus();
  if (!settingsOpen && results === undefined) {
    ui.tabOrder.forEach((tab, i) => {
      const key = tabKey(i);
      if (key !== undefined) keys[key] = () => select(tab);
    });
  }
  useShortcuts(keys);
  return (
    <>
      <Header
        t={t}
        snapshot={snapshot}
        surface="sidebar"
        version={version}
        peek={(tone) => <StatusPeek ctx={ctx} tone={tone} sessions={snapshot.sessions} group={peeks} />}
        tools={{
          onCockpit: openCockpit,
          onNew: startNew,
          newBusy: ctx.isBusy(NEW),
          settingsOpen,
          onSettings: () => setSettingsOpen((v) => !v),
        }}
      />
      {settingsOpen ? (
        <main className="body">
          <SettingsPanel
            ctx={ctx}
            onClose={() => setSettingsOpen(false)}
            showUsage={ui.showUsage}
            onShowUsage={(showUsage) => updateUi((prev) => ({ ...prev, showUsage }))}
            onSort={(sort) => updateUi((prev) => ({ ...prev, sort }))}
            onArchives={(archives) => updateUi((prev) => ({ ...prev, archives }))}
          />
        </main>
      ) : (
        <>
          <SearchBox t={t} query={query} onChange={setQuery} inputRef={searchField} />
          {results === undefined && (
            <TabBar
              className="tabs"
              label={t('tabs.label')}
              order={ui.tabOrder}
              selected={ui.tab}
              icon={TAB_ICON}
              name={(id) => t(`tab.${id}`)}
              flipKey="tab"
              controls="panel"
              animate={ctx.animate}
              numbered
              onSelect={(tab) => select(tab)}
              onOrder={(tabOrder) => updateUi((prev) => ({ ...prev, tabOrder }))}
              // Lit only when there is a folder to carry it to.
              dropTarget={carrying && snapshot.folders.length > 0 ? { id: 'sessions', hint: t('artifacts.dragToFolder'), onOpen: carry.open } : undefined}
            />
          )}
          <main ref={panel} className="body" id="panel" role={results === undefined ? 'tabpanel' : undefined}>
            {results !== undefined ? (
              <Results ctx={ctx} results={results} query={query} />
            ) : (
              <div className="panes">
                {panes.panes.map((p) => (
                  <div key={p.id} {...panes.props(p)}>
                    {/* The row in hand stays in the page though its tab is out of sight: the browser ends the drag on it, and tells nobody if it is gone. */}
                    {(!panes.hidden(p) || (carrying && p.key === 'artifacts')) && <TabBody ctx={ctx} tab={p.key} carry={carry} front={p.key === ui.tab} />}
                  </div>
                ))}
              </div>
            )}
          </main>
          {ui.tab !== 'usage' && ui.showUsage && <UsageStrip ctx={ctx} />}
        </>
      )}
    </>
  );
}

/** Drawn again only when what it shows changed — not at each key typed in the search, nor when a toast comes and goes. */
const TabBody = memo(function TabBody({ ctx, tab, carry, front }: { ctx: ViewCtx; tab: SidebarTab; carry: Carry; front: boolean }) {
  switch (tab) {
    case 'sessions':
      return <SessionsTab ctx={ctx} carry={carry} />;
    case 'artifacts':
      return <ArtifactsTab ctx={ctx} carry={carry} front={front} />;
    case 'routines':
      return <RoutinesTab ctx={ctx} front={front} />;
    case 'processes':
      return <ProcessesTab ctx={ctx} front={front} />;
    case 'usage':
      return <UsageTab ctx={ctx} />;
  }
});
