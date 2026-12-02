import * as vscode from 'vscode';

/**
 * A warning said once per cause, however often the cause comes back: what
 * fails in a round of the dashboard fails again two seconds later, and a
 * warning per round buries the editor under the same sentence.
 */
export function warnOnce(message: string): () => void {
  let said = false;
  return () => {
    if (said) return;
    said = true;
    void vscode.window.showWarningMessage(message);
  };
}
