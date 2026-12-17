import type { MachineView } from '../../../src/shared/protocol';
import type { Translate } from '../i18n';
import { formatGb } from '../format';

/**
 * What the machine's meters say, whichever way they are drawn (bars or
 * rings, 09/12): the same words for the same reading.
 */
export interface MachineWords {
  /** A share as a percentage: « 46 % ». */
  percent(share: number): string;
  /** Bytes as gigabytes with their unit: « 2,1 Go ». */
  gb(bytes: number): string;
  /** Bytes as gigabytes, bare: « 12,9 ». */
  amount(bytes: number): string;
  /** What follows an amount to say its whole: « / 16 Go ». */
  outOf(bytes: number): string;
  /** How much of the swap is in use, 0 to 1 — nothing of a swap that keeps no room. */
  swapShare(swap: { used: number; total: number }): number;
  /** On hover over the processor: the whole of it, the cores, and the load where the system keeps one. */
  cpuTip: string | undefined;
  /** On hover over Claude Code's share: what it counts. */
  claudeTip: string | undefined;
}

export function machineWords(m: MachineView | undefined, t: Translate, language: string): MachineWords {
  const percent = (share: number): string => t('machine.percent', { n: Math.round(share * 100) });
  const cpuTip =
    m === undefined
      ? undefined
      : m.load === undefined
        ? t('machine.coresTip', { cpu: percent(m.cpu), cores: m.cores.length })
        : t('machine.cpuTip', { cpu: percent(m.cpu), cores: m.cores.length, load: m.load.toLocaleString(language, { maximumFractionDigits: 2 }) });
  return {
    percent,
    gb: (bytes) => t('machine.gb', { n: formatGb(bytes, language) }),
    amount: (bytes) => formatGb(bytes, language),
    outOf: (bytes) => t('machine.ofGb', { n: formatGb(bytes, language) }),
    swapShare: (swap) => (swap.total <= 0 ? 0 : swap.used / swap.total),
    cpuTip,
    claudeTip: m?.claude === undefined ? undefined : t('machine.claudeTip', { n: m.claude.processes }),
  };
}
