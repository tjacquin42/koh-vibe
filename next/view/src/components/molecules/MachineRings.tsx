import type { ReactNode } from 'react';
import type { MachineView } from '../../../../src/shared/protocol';
import type { Translate } from '../../i18n';
import { cx } from '../../lib/cx';
import type { MachineWords } from '../../lib/machine-words';
import type { BarTone } from '../atoms/Bar';
import { loadTone, Ring } from '../atoms/Ring';

/**
 * The machine as four rings (09/12): the processor, the memory, the swap,
 * then what Claude Code takes of the processor — each its share in the
 * middle, what it is and how much under it, and the rest on hover. A ring
 * the system has nothing to say of is left out.
 *
 * Before the first reading (`m` undefined) the four keep their place, empty.
 */
export function MachineRings({ m, w, t, animate }: { m: MachineView | undefined; w: MachineWords; t: Translate; animate: boolean }) {
  const ring = (name: string, long: string, tone: BarTone, share: number | undefined, sub: ReactNode, tip: string | undefined, claude = false): ReactNode => (
    <div className={cx('mring', claude && 'mclaude')} data-tip={tip}>
      <Ring share={share} tone={tone} label={long} animate={animate}>
        {share === undefined ? undefined : w.percent(share)}
      </Ring>
      <span className="mk">{name}</span>
      <span className="msub">{sub}</span>
    </div>
  );
  if (m === undefined) {
    return (
      <>
        {ring(t('machine.cpu'), t('machine.cpuLong'), 'run', undefined, '', undefined)}
        {ring(t('machine.memory'), t('machine.memoryLong'), 'ram', undefined, '', undefined)}
        {ring(t('machine.swap'), t('machine.swapLong'), 'swap', undefined, '', undefined)}
        {ring(t('machine.claude'), t('machine.claudeLong'), 'claude', undefined, '', undefined, true)}
      </>
    );
  }
  const { memory, swap, claude } = m;
  return (
    <>
      {ring(t('machine.cpu'), t('machine.cpuLong'), loadTone(m.cpu), m.cpu, t('machine.cores', { n: m.cores.length }), w.cpuTip)}
      {ring(t('machine.memory'), t('machine.memoryLong'), 'ram', memory.total <= 0 ? 0 : memory.used / memory.total, w.gb(memory.used), `${w.amount(memory.used)}${w.outOf(memory.total)}`)}
      {swap !== undefined && ring(t('machine.swap'), t('machine.swapLong'), 'swap', w.swapShare(swap), w.gb(swap.used), `${w.amount(swap.used)}${w.outOf(swap.total)}`)}
      {claude !== undefined && ring(t('machine.claude'), t('machine.claudeLong'), 'claude', claude.cpu, w.gb(claude.memory), w.claudeTip, true)}
    </>
  );
}
