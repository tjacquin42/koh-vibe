import type { MachineView } from '../../../../src/shared/protocol';
import type { Translate } from '../../i18n';
import type { MachineWords } from '../../lib/machine-words';
import { Gauge, levelOf } from '../atoms/Gauges';

/** How many lines stand in for the cores before the first reading, where the page cannot say how many the machine has. */
const CORES_GUESS = 8;

/**
 * The machine as `htop` sets it out (09/12), drawn: a numbered line per core
 * — a bar as long as the core is busy, its percentage — in two columns, the
 * first half down the left one; then the memory, Claude Code's part of it
 * first; the swap; and what Claude Code takes of the processor, with its
 * memory beside.
 *
 * Before the first reading (`m` undefined) the lines keep their place,
 * empty: as many as the page says the machine has cores.
 */
export function MachineBars({ m, w, t, animate }: { m: MachineView | undefined; w: MachineWords; t: Translate; animate: boolean }) {
  const cores: readonly (number | undefined)[] = m?.cores ?? Array.from<undefined>({ length: (typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency) ?? CORES_GUESS });
  const claude = m?.claude;
  const swap = m?.swap;
  // Until the first reading says otherwise, the swap and Claude Code have their line.
  const waiting = m === undefined;
  return (
    <>
      <div className="mcores" style={{ gridTemplateRows: `repeat(${Math.ceil(cores.length / 2)}, auto)` }} data-tip={w.cpuTip}>
        {cores.map((share, i) => (
          // Cores have no name but their place.
          <div key={i} className="mcore">
            <span className="mnum">{i + 1}</span>
            <Gauge parts={share === undefined ? [] : [{ share, kind: levelOf(share) }]} animate={animate} />
            <span className="mpct">{share === undefined ? '' : w.percent(share)}</span>
          </div>
        ))}
      </div>
      <div className="mrow">
        <span className="mk">{t('machine.memory')}</span>
        <Gauge
          label={t('machine.memoryLong')}
          animate={animate}
          parts={m === undefined ? [] : [{ share: (claude?.memory ?? 0) / m.memory.total, kind: 'claude' }, { share: Math.max(0, m.memory.used - (claude?.memory ?? 0)) / m.memory.total, kind: 'ram' }]}
        />
        <span className="mval">
          {m !== undefined && (
            <>
              {w.amount(m.memory.used)}
              <small>{w.outOf(m.memory.total)}</small>
            </>
          )}
        </span>
      </div>
      {(waiting || swap !== undefined) && (
        <div className="mrow">
          <span className="mk">{t('machine.swap')}</span>
          <Gauge label={t('machine.swapLong')} animate={animate} parts={swap === undefined ? [] : [{ share: w.swapShare(swap), kind: 'swap' }]} />
          <span className="mval">
            {swap !== undefined &&
              // None kept: macOS makes its swap as it needs it.
              (swap.total <= 0 ? (
                w.gb(0)
              ) : (
                <>
                  {w.amount(swap.used)}
                  <small>{w.outOf(swap.total)}</small>
                </>
              ))}
          </span>
        </div>
      )}
      {(waiting || claude !== undefined) && (
        <div className="mrow mclaude" data-tip={w.claudeTip}>
          <span className="mk">{t('machine.claude')}</span>
          <Gauge label={t('machine.claudeLong')} animate={animate} parts={claude === undefined ? [] : [{ share: claude.cpu, kind: 'claude' }]} />
          <span className="mval">{claude !== undefined && `${w.percent(claude.cpu)} · ${w.gb(claude.memory)}`}</span>
        </div>
      )}
    </>
  );
}
