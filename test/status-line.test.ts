import { describe, expect, it } from 'vitest';
import { releaseStatusLine, wrappedStatusLine } from '../src/hooks/installer';
import { wrappedBy } from './status-line';

const BRIDGE = '/Users/dev/.koh-vibe/bin/koh-vibe-statusline';
const FOREIGN = '/Users/dev/.vibe-island/bin/vibe-island-statusline';

const wrapping = (previous: string, bridge = BRIDGE): unknown => ({ statusLine: { type: 'command', command: wrappedBy(bridge, previous) } });

describe('wrappedStatusLine — the entry versions up to 1.5 wrote', () => {
  it('names the command the wrapper found in the spot', () => {
    expect(wrappedStatusLine(wrapping(FOREIGN))).toBe(FOREIGN);
  });

  it('reads back a command full of quotes and apostrophes, which only ever travelled encoded', () => {
    const twisted = `/bin/sh -c 'echo "salut" && jq -r .x'`;
    expect(wrappedStatusLine(wrapping(twisted))).toBe(twisted);
  });

  it('says the spot was free with an empty string, not with undefined', () => {
    expect(wrappedStatusLine(wrapping(''))).toBe('');
  });

  it('does not recognize a foreign command that merely mentions our bridge', () => {
    // The trap that substring recognition would let through: this command
    // would be classified as ours, then removed.
    const settings = { statusLine: { type: 'command', command: `/bin/sh -c 'autre && ${BRIDGE}'` } };
    expect(wrappedStatusLine(settings)).toBeUndefined();
  });

  it('does not recognize a bridge whose name ends differently', () => {
    expect(wrappedStatusLine(wrapping(FOREIGN, '/Users/dev/bin/pas-notre-statusline'))).toBeUndefined();
  });

  it('ignores a missing status line or one of an unexpected shape', () => {
    expect(wrappedStatusLine({})).toBeUndefined();
    expect(wrappedStatusLine({ statusLine: 'une chaîne' })).toBeUndefined();
    expect(wrappedStatusLine({ statusLine: { type: 'command' } })).toBeUndefined();
    expect(wrappedStatusLine(null)).toBeUndefined();
  });
});

describe('releaseStatusLine', () => {
  it('gives the spot back to whoever occupied it', () => {
    expect(releaseStatusLine(wrapping(FOREIGN))).toEqual({ statusLine: { type: 'command', command: FOREIGN } });
  });

  it('removes the key when the wrapper stood alone', () => {
    expect(releaseStatusLine(wrapping(''))).not.toHaveProperty('statusLine');
  });

  it('does not touch a status line that is not ours', () => {
    const settings = { statusLine: { type: 'command', command: FOREIGN } };
    expect(releaseStatusLine(settings)).toEqual(settings);
  });

  it('touches nothing else in the file', () => {
    const before = { ...(wrapping(FOREIGN) as object), model: 'opus', hooks: { Stop: [] } };
    expect(releaseStatusLine(before)).toEqual({ statusLine: { type: 'command', command: FOREIGN }, model: 'opus', hooks: { Stop: [] } });
  });
});
