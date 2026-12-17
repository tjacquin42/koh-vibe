/**
 * The status-line entry Koh-Vibe wrote up to 1.5: its bridge first, with the
 * command it found in the spot base64-encoded as its argument, then that same
 * command as a fallback. Nothing writes it any more — the wrapper was retired
 * in 2.0 — so the tests that check it is still recognised, and given back,
 * build it here.
 */
export function wrappedBy(bridgePath: string, previous: string): string {
  const encoded = Buffer.from(previous, 'utf8').toString('base64');
  return (
    `/bin/sh -c '[ -x "${bridgePath}" ] && exec "${bridgePath}" "${encoded}"; ` +
    `exec /bin/sh -c "$(printf %s "${encoded}" | /usr/bin/base64 -d)"'`
  );
}
