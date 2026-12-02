import type { SidebarTab } from '../shared/protocol';

/**
 * What the open views are showing, which decides what is worth reading: the
 * tab each shows (what only one tab shows is read only while a view has it
 * open — the processes, the conversations' spending, the lists of claude.ai),
 * whether a cockpit is open, and the conversation whose sheet it shows.
 */
export class ViewState {
  private readonly tabs = new Map<object, SidebarTab>();
  /** Whether a cockpit tab is open: the transcripts are read only then. */
  cockpitOpen = false;
  /**
   * The cockpit is open but not in front (its page is kept alive while hidden):
   * the transcripts are not read again for a page nobody sees, until it shows.
   */
  cockpitHidden = false;
  /** The conversation whose sheet the cockpit shows. */
  sheetFor: string | undefined;
  /** A sheet asked for before the cockpit was ready to hear it. */
  pendingSheet: string | undefined;

  showing(tab: SidebarTab): boolean {
    return [...this.tabs.values()].includes(tab);
  }

  /** `view` now shows `tab`, or no tab with `undefined`. */
  show(view: object, tab: SidebarTab | undefined): void {
    if (tab === undefined) this.tabs.delete(view);
    else this.tabs.set(view, tab);
  }

  /** The last cockpit is gone: its sheet goes with it. */
  closeCockpit(): void {
    this.cockpitOpen = false;
    this.cockpitHidden = false;
    this.sheetFor = undefined;
    this.pendingSheet = undefined;
  }
}
