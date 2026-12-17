import type { ReactNode } from 'react';
import type { Snapshot, Surface } from '../../../../src/shared/protocol';
import type { Translate } from '../../i18n';
import type { CountTone } from '../../sections';
import { KEYS, shortcut } from '../../lib/shortcuts';
import { IconButton } from '../atoms/IconButton';
import { StatusCounts } from '../molecules/StatusCounts';
import { BrandLogo, BrandName } from './Brand';

/** What the sidebar's header offers beside its name; the cockpit's has its title alone. */
interface HeaderTools {
  onCockpit(): void;
  onNew(): void;
  newBusy: boolean;
  settingsOpen: boolean;
  onSettings(): void;
}

/**
 * The top of a view. The sidebar's: its name striped with the logo's colours
 * (C2, 14/11) — the logo alone where it is too narrow — its version, its
 * tools, and the counts of the open conversations, but over the settings,
 * which are not about them (14/11). The cockpit's: its title, and nothing
 * else — it counts its chosen folder itself, under its folders (CockpitTop).
 */
export function Header({
  t,
  snapshot,
  surface,
  version,
  tools,
  peek,
}: {
  t: Translate;
  snapshot: Snapshot;
  surface: Surface;
  /** Shown when it is one (not « preview »). */
  version: string;
  tools?: HeaderTools;
  /** Each count, drawn so that it lists its conversations on hover (organisms/StatusPeek.tsx). */
  peek?: (tone: CountTone) => ReactNode;
}) {
  const sidebar = surface === 'sidebar';
  return (
    <header className="head">
      <div className="title">
        <h1>
          <BrandName text={sidebar ? t('app.name') : t('cockpit.title')} striped={sidebar} />
        </h1>
        {sidebar && <BrandLogo label={t('app.name')} />}
        {sidebar && /^\d/.test(version) && <span className="ver mono">v{version}</span>}
        {tools !== undefined && (
          <span className="head-tools">
            <IconButton kind="head" icon="plus" size={16} label={t('action.newSession')} busy={tools.newBusy} onClick={tools.onNew} shortcut={shortcut(KEYS.newSession, t('action.newSession'), t)} />
            <IconButton kind="head" icon="gear" size={16} label={t('settings.title')} pressed={tools.settingsOpen} onClick={tools.onSettings} shortcut={shortcut(KEYS.settings, t('settings.title'), t)} />
            <IconButton kind="head" icon="panel" size={16} label={t('action.cockpit')} onClick={tools.onCockpit} shortcut={shortcut(KEYS.cockpit, t('action.cockpit'), t)} />
          </span>
        )}
      </div>
      {tools !== undefined && !tools.settingsOpen && <StatusCounts sessions={snapshot.sessions} t={t} peek={peek} />}
    </header>
  );
}
