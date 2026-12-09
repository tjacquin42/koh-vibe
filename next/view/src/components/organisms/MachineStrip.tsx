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
 * jump when the numbers come. `foot`: at the foot of the cockpit, edge to
 * edge, as the usage stands at the foot of the sidebar.
 */
export function MachineStrip({ ctx, foot = false }: { ctx: ViewCtx; foot?: boolean }) {
  const { t, language, snapshot } = ctx;
  const m = useMachine(ctx.bridge);
  const rings = snapshot.machineLook === 'rings';
  const w = machineWords(m, t, language);
  const Look = rings ? MachineRings : MachineBars;
  return (
    <section
      className={cx('machine', rings ? 'look-rings' : 'look-bars', foot && 'foot')}
      aria-label={t('machine.label')}
      aria-busy={m === undefined ? true : undefined}
      data-kv-menu={menuContext('kvnMachine', { kvnRings: rings })}
    >
      {/* What is laid out: across where the box is wide — the cockpit's foot — down where it is not (app.css). */}
      <div className="mbody">
        <Look m={m} w={w} t={t} animate={ctx.animate} />
      </div>
    </section>
  );
}
