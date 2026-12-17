import type { ViewCtx } from '../context';
import { toneOf } from '../format';
import { useShortcuts } from '../hooks/useShortcuts';
import { KEYS, shortcut } from '../lib/shortcuts';
import { Dot } from '../components/atoms/Icon';
import { IconButton } from '../components/atoms/IconButton';
import { SessionName } from '../components/atoms/SessionName';
import { ListBar } from '../components/molecules/ListBar';
import { Section } from '../components/molecules/Section';
import { MachineStrip } from '../components/organisms/MachineStrip';
import { ProcessRow } from '../components/organisms/ProcessRow';

export function ProcessesTab({ ctx, front = true }: { ctx: ViewCtx; front?: boolean }) {
  const { t, snapshot } = ctx;
  const procs = snapshot.processes;
  const keys = procs === undefined ? [] : snapshot.sessions.filter((s) => (procs.bySession[s.id]?.length ?? 0) > 0).map((s) => `proc:${s.id}`);
  // Live only while the tab is in front, and there is something to fold.
  useShortcuts({ [KEYS.foldAll]: () => ctx.setFolded(keys, true), [KEYS.unfoldAll]: () => ctx.setFolded(keys, false) }, front && keys.length > 0);
  // How the machine is doing, above everything (09/12) — whether or not a conversation runs anything.
  if (procs === undefined) {
    return (
      <>
        <MachineStrip ctx={ctx} />
        <p className="hint pad">{t('processes.reading')}</p>
      </>
    );
  }
  const sessions = snapshot.sessions.filter((s) => (procs.bySession[s.id]?.length ?? 0) > 0);
  // Everything goes through a conversation (15/11): no section for the processes of none.
  return (
    <>
      <MachineStrip ctx={ctx} />
      {sessions.length === 0 ? (
        <p className="hint pad">{t('processes.none')}</p>
      ) : (
        <ListBar className="proc-bar">
          <IconButton icon="unfoldAll" label={t('action.unfoldAll')} onClick={() => ctx.setFolded(keys, false)} shortcut={shortcut(KEYS.unfoldAll, t('action.unfoldAll'), t)} />
          <IconButton icon="foldAll" label={t('action.foldAll')} onClick={() => ctx.setFolded(keys, true)} shortcut={shortcut(KEYS.foldAll, t('action.foldAll'), t)} />
        </ListBar>
      )}
      {sessions.map((s) => {
        const list = procs.bySession[s.id] ?? [];
        return (
          // Each conversation's processes fold under its heading (15/11), remembered like a folder's.
          <Section
            key={s.id}
            title={<SessionName s={s} t={t} animate={ctx.animate} />}
            count={list.length}
            marker={<Dot tone={toneOf(s)} animate={ctx.animate} size={13} />}
            folded={ctx.isFolded(`proc:${s.id}`)}
            onToggle={() => ctx.toggle(`proc:${s.id}`)}
          >
            {list.map((p) => (
              <ProcessRow key={p.pid} ctx={ctx} p={p} />
            ))}
          </Section>
        );
      })}
    </>
  );
}
