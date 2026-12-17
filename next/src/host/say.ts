import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRecord } from '../../../src/lib/json';
import { hostTranslator } from './menus';

/** What the host says, in Koh-Vibe's language (`hostSay`). */
export type Say = (message: string, ...args: (string | number)[]) => string;

/** The French strings of the host, read once: the file ships with the extension and does not move. */
export function frenchBundle(extensionPath: string): Record<string, string> | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(extensionPath, 'l10n', 'bundle.l10n.fr.json'), 'utf8'));
    return isRecord(parsed) ? Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string')) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What the host itself says — a picker, a confirmation, a line in the status
 * bar — in Koh-Vibe's language (19/11): the views it answers speak that one,
 * and `vscode.l10n` only follows the editor's. The language is asked at each
 * use, since it can change; English for any other than French, or when the
 * bundle cannot be read.
 */
export function hostSay(language: () => string, extensionPath: string): Say {
  let french: { bundle: Record<string, string> | undefined } | undefined;
  return (message, ...args) => {
    const bundle = language().toLowerCase().startsWith('fr') ? (french ??= { bundle: frenchBundle(extensionPath) }).bundle : undefined;
    return hostTranslator(bundle)(message, ...args);
  };
}
