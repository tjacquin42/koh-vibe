/**
 * What the new views (next/src/host) ask of the engine: its commands by
 * name, and the rows those commands are handed. Said here once and used by
 * both sides — the engine registers under these names and reads these rows —
 * so that a rename one side makes and the other does not follow fails to
 * compile, instead of failing at the click.
 */
export const ENGINE_COMMANDS = {
  /** A click on a conversation, by its id (ui/session-commands.ts). */
  focusById: 'kohVibe.focusSessionById',
  /** A closed conversation brought back: takes the closed entry. */
  reopen: 'kohVibe.reopenSession',
  sleep: 'kohVibe.sleepSession',
  close: 'kohVibe.closeSession',
  markUnread: 'kohVibe.markUnread',
  newSession: 'kohVibe.newSession',
  newSessionInFolder: 'kohVibe.newSessionInGroup',
  addFolderRule: 'kohVibe.addFolderRule',
  openFolderRules: 'kohVibe.openFolderRules',
  installHooks: 'kohVibe.installHooks',
} as const;

/** A conversation's row, as its commands read it (ui/tree.ts `sessionIdOfNode`). */
export function sessionRow(id: string): { kind: 'session'; session: { id: string } } {
  return { kind: 'session', session: { id } };
}

/** A folder's row, as its commands read it (ui/tree.ts `groupIdOfNode`). */
export function folderRow(id: string): { kind: 'group'; group: { id: string } } {
  return { kind: 'group', group: { id } };
}
