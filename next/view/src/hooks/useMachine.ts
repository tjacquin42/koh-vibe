import { useEffect, useState } from 'react';
import type { MachineView } from '../../../src/shared/protocol';
import type { Bridge } from '../bridge';

/** How often the meters ask the host again. */
export const MACHINE_EVERY_MS = 2_000;

/**
 * How the machine is doing (09/12), asked of the host for as long as
 * something shows it — at once, then every two seconds — and not while the
 * page is out of sight: the host measures only when asked (host machine.ts).
 * `undefined` until the first answer.
 *
 * In the browser preview no host answers: sample readings move in its place.
 */
export function useMachine(bridge: Bridge): MachineView | undefined {
  const [machine, setMachine] = useState<MachineView | undefined>();
  useEffect(() => {
    if (!bridge.inEditor) {
      let gone = false;
      let timer: ReturnType<typeof setInterval> | undefined;
      // Loaded apart, as the sample snapshot is (main.tsx): it stays out of the editor's page.
      void import('../fixture').then(({ sampleMachine }) => {
        if (gone) return;
        let tick = 60;
        setMachine(sampleMachine(tick));
        timer = setInterval(() => setMachine(sampleMachine(++tick)), MACHINE_EVERY_MS);
      });
      return () => {
        gone = true;
        clearInterval(timer);
      };
    }
    const stop = bridge.listen((m) => {
      if (m.type === 'machine') setMachine(m.machine);
    });
    const ask = (): void => {
      if (typeof document !== 'undefined' && document.hidden) return;
      bridge.post({ type: 'machine' });
    };
    ask();
    const timer = setInterval(ask, MACHINE_EVERY_MS);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [bridge]);
  return machine;
}
