import type { ViewCtx } from '../../context';
import { formatGb } from '../../format';
import { useMachine } from '../../hooks/useMachine';
import { cx } from '../../lib/cx';
import { CoreBars, levelOf, MemoryCells, Sparkline } from '../atoms/Gauges';

/**
 * How the machine is doing, above the processes (09/12) — `htop`'s header,
 * drawn: the processor with a bar per core over the curve of its last two
 * minutes, the memory in cells; under them the load average and the swap, as
 * `htop` says them; and under each what Claude Code takes of it —
 * the conversations and everything they started, which is what `htop` does
 * not tell apart. Short words throughout — CPU, RAM, Claude: two tiles share
 * the width of a sidebar, and a hover says the rest.
 *
 * It keeps its place before the first reading, so the list under it does not
 * jump when the numbers come.
 */
export function MachineStrip({ ctx }: { ctx: ViewCtx }) {
  const { t, language } = ctx;
  const m = useMachine(ctx.bridge);
  const percent = (share: number): string => t('machine.percent', { n: Math.round(share * 100) });
  const claude = m?.claude;
  const number = (n: number): string => n.toLocaleString(language, { maximumFractionDigits: 2 });
  const swap = m?.swap;
  const claudeTip = claude === undefined ? undefined : t('machine.claudeTip', { n: claude.processes });
  const cpuTip =
    m === undefined
      ? undefined
      : m.load === undefined
        ? t('machine.cores', { n: m.cores.length })
        : t('machine.cpuTip', { cores: m.cores.length, load: number(m.load) });
  return (
    <section className={cx('machine', ctx.animate && 'moving')} aria-label={t('machine.label')} aria-busy={m === undefined ? true : undefined}>
      <div className="mtile" data-tip={cpuTip}>
        <div className="mhead">
          <span className="mk">{t('machine.cpu')}</span>
          {m !== undefined && (
            <b className="mv" data-level={levelOf(m.cpu)}>
              {percent(m.cpu)}
            </b>
          )}
        </div>
        <div className="mgraph">
          {m !== undefined && (
            <>
              <Sparkline points={m.history} />
              <CoreBars cores={m.cores} animate={ctx.animate} />
            </>
          )}
        </div>
        {m?.load !== undefined && (
          <div className="mfoot mline">
            <i className="mdot load" />
            <span>{t('machine.load')}</span>
            <b>{number(m.load)}</b>
          </div>
        )}
        {claude !== undefined && (
          <div className="mfoot" data-tip={claudeTip}>
            <i className="mdot" />
            <span>{t('machine.claude')}</span>
            <b>{percent(claude.cpu)}</b>
          </div>
        )}
      </div>
      <div className="mtile">
        <div className="mhead">
          <span className="mk">{t('machine.memory')}</span>
          {m !== undefined && (
            <b className="mv">
              {formatGb(m.memory.used, language)}
              <small>{t('machine.ofGb', { n: formatGb(m.memory.total, language) })}</small>
            </b>
          )}
        </div>
        <div className="mgraph">{m !== undefined && <MemoryCells memory={m.memory} claude={claude?.memory ?? 0} label={t('machine.memoryLong')} animate={ctx.animate} />}</div>
        {swap !== undefined && (
          <div className="mfoot mline">
            <i className="mdot swap" />
            <span>{t('machine.swap')}</span>
            {/* None kept: macOS makes its swap as it needs it. */}
            <b>{swap.total <= 0 ? t('machine.gb', { n: '0' }) : `${formatGb(swap.used, language)}${t('machine.ofGb', { n: formatGb(swap.total, language) })}`}</b>
          </div>
        )}
        {claude !== undefined && (
          <div className="mfoot" data-tip={claudeTip}>
            <i className="mdot" />
            <span>{t('machine.claude')}</span>
            <b>{t('machine.gb', { n: formatGb(claude.memory, language) })}</b>
          </div>
        )}
      </div>
    </section>
  );
}
