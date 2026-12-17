import { describe, expect, it } from 'vitest';
import { parseRequest, requestFileName, requestKindOf, serializeRequest } from '../src/focus/request';

const AT = 1_700_000_000_000;
const body = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ sessionId: 's1', cwd: '/Users/dev/projet', label: 'Refonte', origin: 'vscode', at: AT, ...over });

describe('a request from one window to the others', () => {
  it('is read back as it was written, its kind told by its file name', () => {
    const subject = { id: 's1', cwd: '/Users/dev/projet', origin: 'vscode', label: 'Refonte' };
    expect(requestFileName('reopen', 's1')).toBe('reopen-s1.json');
    expect(parseRequest('reopen', serializeRequest(subject, AT))).toEqual({
      kind: 'reopen',
      sessionId: 's1',
      cwd: '/Users/dev/projet',
      label: 'Refonte',
      origin: 'vscode',
      fresh: false,
      at: AT,
    });
    expect(parseRequest('focus', serializeRequest({ ...subject, fresh: true }, AT))?.fresh).toBe(true);
  });

  it.each(['focus', 'reopen', 'close', 'sleep'] as const)('knows a %s request by its file name', (kind) => {
    expect(requestKindOf(requestFileName(kind, 's1'))).toBe(kind);
  });

  it('takes no other file for a request: another name, or a request still being staged', () => {
    expect(requestKindOf('notes.json')).toBeUndefined();
    expect(requestKindOf('.tmp-focus-s1.json-123-1')).toBeUndefined();
    expect(requestKindOf('focus-s1')).toBeUndefined();
  });

  it('is nothing when it cannot be read', () => {
    expect(parseRequest('focus', '{ cassé')).toBeUndefined();
    expect(parseRequest('focus', '[]')).toBeUndefined();
    expect(parseRequest('focus', 'null')).toBeUndefined();
  });

  it.each([
    ['none', undefined],
    ['an empty one', ''],
    ['a number', 42],
    ['a command', 's1; touch /tmp/pwned'],
    ['a path', '../../etc/passwd'],
  ])('is nothing without an id that can be one — %s: it ends on a command line', (_what, sessionId) => {
    expect(parseRequest('reopen', body({ sessionId }))).toBeUndefined();
  });

  it('is nothing without a folder, or without the date that lets it grow stale', () => {
    expect(parseRequest('focus', body({ cwd: undefined }))).toBeUndefined();
    expect(parseRequest('focus', body({ cwd: '' }))).toBeUndefined();
    expect(parseRequest('focus', body({ at: undefined }))).toBeUndefined();
    expect(parseRequest('focus', body({ at: 'hier' }))).toBeUndefined();
  });

  it('names the conversation after its folder when the request carries no label, and takes the origin as it comes', () => {
    // An origin is never trusted to be one: the plans decide what an odd one is worth.
    const request = parseRequest('focus', body({ label: undefined, origin: undefined }));
    expect(request?.label).toBe('projet');
    expect(request?.origin).toBeUndefined();
    expect(parseRequest('focus', body({ origin: 42 }))?.origin).toBe(42);
  });
});
