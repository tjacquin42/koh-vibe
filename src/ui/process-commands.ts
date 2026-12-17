import * as vscode from 'vscode';
import { copyableCommand, type SessionProcess } from '../process/classify';
import { killPlan } from '../process/kill';

export interface ProcessCommandDeps {
  /**
   * The process a row stands for, with the list it sits in — which says what
   * dies with it. As the row was rendered, not from a fresh scan: what the
   * user agrees to stop, or copies, is what they were looking at.
   */
  at(node: unknown): { proc: SessionProcess; among: SessionProcess[] } | undefined;
  /** Signals the processes, and says how many it reached (process/kill.ts `killAll`). */
  kill(targets: readonly SessionProcess[]): number;
  render(): Promise<void>;
}

/** The gestures on a process row: stop it, copy its pid, copy its command. */
export function registerProcessCommands(deps: ProcessCommandDeps): vscode.Disposable[] {
  return [
    /**
     * Terminates a process a session started — and, with it, everything that
     * process started (see process/kill.ts).
     *
     * Always behind a modal confirmation naming the command: this is the only
     * gesture in the whole view that destroys something outside the extension,
     * and a row in a dashboard is an easy thing to click by accident.
     *
     * A process that exited in between simply is not there any more, which
     * `killAll` treats as the ordinary race it is.
     */
    vscode.commands.registerCommand('kohVibe.killProcess', async (node: unknown) => {
      const found = deps.at(node);
      if (found === undefined) return;
      const plan = killPlan(found.among, found.proc);
      const confirm = vscode.l10n.t('Terminate');
      const answer = await vscode.window.showWarningMessage(
        plan.message,
        { modal: true, ...(plan.detail === undefined ? {} : { detail: plan.detail }) },
        confirm,
      );
      if (answer !== confirm) return;
      const killed = deps.kill(plan.targets);
      vscode.window.setStatusBarMessage(
        killed > 1 ? vscode.l10n.t('Koh-Vibe: {0} processes terminated', killed) : vscode.l10n.t('Koh-Vibe: process terminated'),
        3000,
      );
      // The row must go now rather than at the next tick: a signal takes a
      // moment to be acted on, and a row that lingers reads as a kill that
      // did not work — and invites a second click.
      await deps.render();
    }),
    /**
     * The pid and the command line of a process row, for use outside the
     * editor — a `kill -9` the view deliberately does not offer, an `lsof`, a
     * command to rerun in a terminal.
     */
    vscode.commands.registerCommand('kohVibe.copyProcessPid', async (node: unknown) => {
      const found = deps.at(node);
      if (found === undefined) return;
      await vscode.env.clipboard.writeText(String(found.proc.pid));
      vscode.window.setStatusBarMessage(vscode.l10n.t('Koh-Vibe: pid {0} copied', found.proc.pid), 3000);
    }),
    vscode.commands.registerCommand('kohVibe.copyProcessCommand', async (node: unknown) => {
      const found = deps.at(node);
      if (found === undefined) return;
      const command = copyableCommand(found.proc.command);
      // Nothing to copy is not a failure worth a dialog, but silently leaving
      // the previous clipboard content in place would look like the copy
      // worked and pasted the wrong thing.
      if (command.length === 0) {
        vscode.window.setStatusBarMessage(vscode.l10n.t('Koh-Vibe: this process has no command line'), 3000);
        return;
      }
      await vscode.env.clipboard.writeText(command);
      vscode.window.setStatusBarMessage(vscode.l10n.t('Koh-Vibe: command copied'), 3000);
    }),
  ];
}
