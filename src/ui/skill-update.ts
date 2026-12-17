import * as vscode from 'vscode';
import { declineSkill, refreshSkill, replaceSkill, type SkillPaths } from '../skill/install';

/**
 * Brings the installed skill to this version — silently, the usual case. Asks
 * only when the copy there was edited by hand: replacing it keeps the edited
 * one in the backups, keeping it is remembered until the next version.
 */
export async function offerSkillUpdate(paths: SkillPaths): Promise<void> {
  let outcome;
  try {
    outcome = refreshSkill(paths);
  } catch {
    return;
  }
  if (outcome !== 'edited') return;
  const replace = vscode.l10n.t('Replace it');
  const keep = vscode.l10n.t('Keep mine');
  const answer = await vscode.window.showInformationMessage(
    vscode.l10n.t(
      'Koh-Vibe: a new version of the koh-vibe skill is available, but the copy in {0} was edited by hand. Replace it? Your copy is kept in the backups.',
      paths.target,
    ),
    replace,
    keep,
  );
  try {
    if (answer === replace) replaceSkill(paths);
    else if (answer === keep) declineSkill(paths);
  } catch {
    void vscode.window.showWarningMessage(vscode.l10n.t('Koh-Vibe: the koh-vibe skill could not be updated.'));
  }
}
