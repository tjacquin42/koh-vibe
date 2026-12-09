import { execFile } from 'node:child_process';

/**
 * Runs a command and gives back what it wrote, and whether it ended well.
 *
 * Never rejects: a command that is missing, slow, killed or unhappy is an
 * answer like another — `ok: false`, with whatever it had written, since
 * some tools say the most on the way to a non-zero exit (`lsof`). The one
 * place a system command is run from: `execFile`, never a shell.
 *
 * `timeout`, in milliseconds, is the reason most callers come here: they
 * read on a timer, and a command that hangs would otherwise hold a tick open
 * until the editor closes.
 */
export function execText(file: string, args: readonly string[], options: { timeout?: number; maxBuffer?: number } = {}): Promise<{ ok: boolean; stdout: string }> {
  return new Promise((resolve) => {
    execFile(file, [...args], options, (err, stdout) => resolve({ ok: err === null, stdout: typeof stdout === 'string' ? stdout : '' }));
  });
}
