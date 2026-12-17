/**
 * The right-click menus (21/11): Koh-Vibe's own, drawn by the view in its
 * style and its language — no longer the editor's native menu. A row says
 * what it is in `data-kv-menu` (view/src/lib/menu-context.ts): its section,
 * the ids the actions need, and a few flags. The view lists the items of that
 * section whose flags hold; a click is posted to the host (protocol.ts
 * `menu`), which runs it (host/menus.ts `runMenu`) — what needs a word or a
 * yes there asks with the editor's own boxes.
 */

/** A row's kind, carried as `webviewSection`, the name it had under the native menus. */
export const SECTIONS = ['kvnSession', 'kvnClosed', 'kvnFolder', 'kvnUnfiled', 'kvnArtifact', 'kvnArtProject', 'kvnRoutine', 'kvnProcess', 'kvnMachine'] as const;
export type Section = (typeof SECTIONS)[number];

/** The icons a menu line may carry: all in the view's set (atoms/Icon.tsx) — the compiler checks it there. */
type MenuIcon = 'chat' | 'sheet' | 'moon' | 'close' | 'unread' | 'copy' | 'resume' | 'plus' | 'doc' | 'edit' | 'palette' | 'trash' | 'external' | 'panel' | 'pin' | 'play' | 'pause' | 'term' | 'list' | 'bars' | 'ring';

export type MenuStep = 'rename' | 'color' | 'delete' | 'folder' | 'run';

export interface MenuItem {
  /** What the host runs (host/menus.ts `runMenu`). */
  id: string;
  section: Section;
  /** Flags of the row that must hold — `!flag`: must not. */
  when?: readonly string[];
  /** Items of different groups are separated by a line. */
  group: number;
  icon: MenuIcon;
  /** Red: it destroys something. */
  danger?: true;
  /**
   * Done in the view, never posted to the host (17/12): what needs a word, a
   * colour, a pick or a yes opens the row's own field, swatches, list or
   * question — the same as its « ⋯ » — rather than a box of the editor.
   * `color` draws the swatches inside the menu itself.
   */
  step?: MenuStep;
  en: string;
  fr: string;
}

export const MENU_ITEMS: readonly MenuItem[] = [
  { id: 'session.open', section: 'kvnSession', group: 1, icon: 'chat', en: 'Go to the conversation', fr: 'Aller à la conversation' },
  { id: 'session.sheet', section: 'kvnSession', group: 1, icon: 'sheet', en: 'Open its sheet', fr: 'Ouvrir sa fiche' },
  // Its own pin and colour (17/12): on top of its folder, its title in the colour.
  { id: 'session.pin', section: 'kvnSession', when: ['kvnListed', '!kvnPinned'], group: 2, icon: 'pin', en: 'Pin to the top of the folder', fr: 'Épingler en haut du dossier' },
  { id: 'session.unpin', section: 'kvnSession', when: ['kvnListed', 'kvnPinned'], group: 2, icon: 'pin', en: 'Unpin', fr: 'Désépingler' },
  { id: 'session.color', section: 'kvnSession', when: ['kvnListed'], group: 2, icon: 'palette', step: 'color', en: 'Color', fr: 'Couleur' },
  { id: 'session.sleep', section: 'kvnSession', when: ['!kvnEnded', 'kvnFiled'], group: 3, icon: 'moon', en: 'Put to sleep', fr: 'Mettre en veille' },
  { id: 'session.close', section: 'kvnSession', group: 3, icon: 'close', en: 'Close', fr: 'Fermer' },
  { id: 'session.unread', section: 'kvnSession', when: ['kvnCanUnread'], group: 4, icon: 'unread', en: 'Mark as unread', fr: 'Afficher comme non lu' },
  { id: 'session.copyId', section: 'kvnSession', group: 9, icon: 'copy', en: 'Copy the ID', fr: 'Copier l’ID' },
  { id: 'closed.reopen', section: 'kvnClosed', when: ['kvnResumable'], group: 1, icon: 'resume', en: 'Resume', fr: 'Reprendre' },
  { id: 'closed.copyId', section: 'kvnClosed', group: 9, icon: 'copy', en: 'Copy the ID', fr: 'Copier l’ID' },
  { id: 'folder.newSession', section: 'kvnFolder', group: 1, icon: 'plus', en: 'New conversation here', fr: 'Nouvelle conversation ici' },
  { id: 'unfiled.newSession', section: 'kvnUnfiled', group: 1, icon: 'plus', en: 'New conversation', fr: 'Nouvelle conversation' },
  { id: 'folder.addRule', section: 'kvnFolder', group: 2, icon: 'chat', en: 'Add a rule', fr: 'Ajouter une règle' },
  { id: 'folder.openRules', section: 'kvnFolder', group: 2, icon: 'doc', en: 'See the rules', fr: 'Voir les règles' },
  { id: 'folder.rename', section: 'kvnFolder', group: 3, icon: 'edit', step: 'rename', en: 'Rename…', fr: 'Renommer…' },
  { id: 'folder.color', section: 'kvnFolder', group: 3, icon: 'palette', step: 'color', en: 'Color', fr: 'Couleur' },
  { id: 'folder.delete', section: 'kvnFolder', group: 9, icon: 'trash', step: 'delete', danger: true, en: 'Delete the folder…', fr: 'Supprimer le dossier…' },
  { id: 'artifact.open', section: 'kvnArtifact', when: ['!kvnBrowserHere'], group: 1, icon: 'external', en: 'Open on claude.ai', fr: 'Ouvrir sur claude.ai' },
  // Where the editor has a browser of its own (artifact-open.ts), the right-click picks where it opens (02/12); the click keeps the settings' choice.
  { id: 'artifact.openEditor', section: 'kvnArtifact', when: ['kvnBrowserHere'], group: 1, icon: 'panel', en: 'Open in the editor', fr: 'Ouvrir dans l’éditeur' },
  { id: 'artifact.openBrowser', section: 'kvnArtifact', when: ['kvnBrowserHere'], group: 1, icon: 'external', en: 'Open in the browser', fr: 'Ouvrir dans le navigateur' },
  { id: 'artifact.pin', section: 'kvnArtifact', when: ['!kvnPinned'], group: 2, icon: 'pin', en: 'Pin', fr: 'Épingler' },
  { id: 'artifact.unpin', section: 'kvnArtifact', when: ['kvnPinned'], group: 2, icon: 'pin', en: 'Unpin', fr: 'Désépingler' },
  { id: 'artifact.rename', section: 'kvnArtifact', group: 2, icon: 'edit', step: 'rename', en: 'Rename…', fr: 'Renommer…' },
  // A folder of conversations (05/12): the same gesture as the row's « ⋯ », which a right-click did not offer — and the way out of the folder, on a row that is in one.
  { id: 'artifact.toFolder', section: 'kvnArtifact', when: ['kvnFolders'], group: 3, icon: 'list', step: 'folder', en: 'File in a Sessions folder…', fr: 'Ranger dans un dossier de conversations…' },
  { id: 'artifact.outOfFolder', section: 'kvnArtifact', when: ['kvnInFolder'], group: 3, icon: 'close', en: 'Take out of its folder', fr: 'Sortir de son dossier' },
  { id: 'artifact.copyLink', section: 'kvnArtifact', group: 8, icon: 'copy', en: 'Copy the link', fr: 'Copier le lien' },
  { id: 'artifact.delete', section: 'kvnArtifact', group: 9, icon: 'trash', step: 'delete', danger: true, en: 'Delete…', fr: 'Supprimer…' },
  { id: 'artProject.rename', section: 'kvnArtProject', group: 1, icon: 'edit', step: 'rename', en: 'Rename…', fr: 'Renommer…' },
  { id: 'routine.run', section: 'kvnRoutine', when: ['kvnCanRun'], group: 1, icon: 'play', step: 'run', en: 'Run now…', fr: 'Lancer maintenant…' },
  { id: 'routine.pause', section: 'kvnRoutine', when: ['kvnEnabled'], group: 1, icon: 'pause', en: 'Pause', fr: 'Mettre en pause' },
  { id: 'routine.resume', section: 'kvnRoutine', when: ['kvnCanResume'], group: 1, icon: 'play', en: 'Resume', fr: 'Reprendre' },
  { id: 'routine.open', section: 'kvnRoutine', group: 2, icon: 'external', en: 'Open on claude.ai', fr: 'Ouvrir sur claude.ai' },
  { id: 'routine.copyLink', section: 'kvnRoutine', group: 8, icon: 'copy', en: 'Copy the link', fr: 'Copier le lien' },
  { id: 'process.copyCommand', section: 'kvnProcess', group: 8, icon: 'term', en: 'Copy the command', fr: 'Copier la commande' },
  { id: 'process.copyPid', section: 'kvnProcess', group: 8, icon: 'copy', en: 'Copy the pid', fr: 'Copier le pid' },
  { id: 'process.kill', section: 'kvnProcess', group: 9, icon: 'close', danger: true, en: 'Terminate…', fr: 'Terminer…' },
  // The machine's meters, above the processes (09/12): htop's bars, or rings — the one not shown is offered.
  { id: 'machine.rings', section: 'kvnMachine', when: ['!kvnRings'], group: 1, icon: 'ring', en: 'Show as rings', fr: 'Afficher en anneaux' },
  { id: 'machine.bars', section: 'kvnMachine', when: ['kvnRings'], group: 1, icon: 'bars', en: 'Show as bars', fr: 'Afficher en barres' },
];

const IDS: ReadonlySet<string> = new Set(MENU_ITEMS.map((m) => m.id));

export function isMenuId(v: unknown): v is string {
  return typeof v === 'string' && IDS.has(v);
}

function holds(flag: string, context: Readonly<Record<string, unknown>>): boolean {
  return flag.startsWith('!') ? context[flag.slice(1)] !== true : context[flag] === true;
}

/** What a right-click on a row offers, in groups, in the list's order. Empty: no menu at all. */
export function menuGroups(context: Readonly<Record<string, unknown>>): MenuItem[][] {
  const section = context['webviewSection'];
  const groups = new Map<number, MenuItem[]>();
  for (const m of MENU_ITEMS) {
    if (m.section !== section || !(m.when ?? []).every((f) => holds(f, context))) continue;
    const g = groups.get(m.group);
    if (g === undefined) groups.set(m.group, [m]);
    else g.push(m);
  }
  return [...groups.entries()].sort(([a], [b]) => a - b).map(([, items]) => items);
}
