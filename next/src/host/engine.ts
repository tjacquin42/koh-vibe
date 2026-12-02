/**
 * Koh-Vibe 2 runs the engine itself — the spool drained, the sessions
 * written, the chimes, the hooks and the skill kept up to date, every
 * `kohVibe.*` command — without its tree views (src/ui/view-host.ts), and
 * keeps a handle on it for what only the engine knows.
 */
import type * as vscode from 'vscode';
import { activate as runEngine, type Engine } from '../../../src/extension';
import { noViews } from '../../../src/ui/view-host';

/** `output`: the channel the views write to, which the engine writes to as well. */
export type StartEngine = (context: vscode.ExtensionContext, output: vscode.OutputChannel) => Promise<Engine>;

export const realEngine: StartEngine = (context, output) => runEngine(context, { ...noViews, output: () => output });

/** Starts the engine. A failure is logged, never thrown: the views still show what is on disk. */
export async function startEngine(
  context: vscode.ExtensionContext,
  start: (context: vscode.ExtensionContext) => Promise<Engine>,
  log: (line: string) => void,
): Promise<Engine | undefined> {
  try {
    const engine = await start(context);
    log('engine → started');
    return engine;
  } catch (err) {
    log(`engine → could not start: ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}
