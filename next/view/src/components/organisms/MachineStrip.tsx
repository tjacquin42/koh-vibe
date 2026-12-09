import type { ViewCtx } from '../../context';
import { useMachine } from '../../hooks/useMachine';
import { cx } from '../../lib/cx';
import { machineWords } from '../../lib/machine-words';
import { menuContext } from '../../lib/menu-context';
import { MachineBars } from '../molecules/MachineBars';
import { MachineRings } from '../molecules/MachineRings';

/**
 * How the machine is doing, above the processes (09/12) — `htop`'s header,
 * drawn: each core, the memory, the swap, and what Claude Code takes — the
 * conversations and everything they started, which is what `htop` does not
 * tell apart.
 *
 * Two ways to draw it: bars, a line per core (molecules/MachineBars.tsx),
 * unless rings were picked (molecules/MachineRings.tsx). A right-click
 * offers the other (shared/menus.ts), kept for every window.
 *
 * It keeps its place before the first reading, so the list under it does not
 * jump when the numbers come.
 */
export function MachineStrip({ ctx }: { ctx: ViewCtx }) {
  const { t, language, snapshot } = ctx;
  const m = useMachine(ctx.bridge);
  const rings = snapshot.machineLook === 'rings';
  const w = machineWords(m, t, language);
  const Look = rings ? MachineRings : MachineBars;
  return (
    <section
      className={cx('machine', rings ? 'look-rings' : 'look-bars')}
      aria-label={t('machine.label')}
      aria-busy={m === undefined ? true : undefined}
      data-kv-menu={menuContext('kvnMachine', { kvnRings: rings })}
    >
      <Look m={m} w={w} t={t} animate={ctx.animate} />
    </section>
  );
}
