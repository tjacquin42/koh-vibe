import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accessTokenOf, fetchUsage, readAccessToken } from '../src/usage/oauth';

// Both native calls are replaced outright, with no passthrough to the real
// implementation (unlike the `node:fs/promises` mock in watcher.test.ts):
// there is no scenario here where falling through to the real `security`
// binary or a real HTTPS request would be a reading worth taking in a test —
// only a bug would make that happen, and a passthrough default would hide
// it behind a call that quietly succeeds or hangs instead of failing loudly.
//
// The handles are read directly off `vi.hoisted`, never through
// `vi.mocked(execFile)`: `execFile`'s type is a long overload chain, and
// matching a hand-written implementation against the right member of it
// fights the compiler for no benefit a plain, loosely-typed mock doesn't
// already give the test.
const { execFileMock, requestMock } = vi.hoisted(() => ({ execFileMock: vi.fn(), requestMock: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile: execFileMock }));
vi.mock('node:https', () => ({ request: requestMock }));

type ExecFileCallback = (error: Error | null, stdout: string, stderr: string) => void;

/** A `ClientRequest` faithful enough for `fetchUsage`: `on`, `end`, `destroy`. */
function fakeClientRequest(): EventEmitter & { end: () => void; destroy: () => void } {
  const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
  req.end = vi.fn();
  req.destroy = vi.fn();
  return req;
}

/** An `IncomingMessage` faithful enough for `fetchUsage`: `statusCode`, `resume`, `setEncoding`, `on`. */
function fakeIncomingMessage(statusCode: number): EventEmitter & {
  statusCode: number;
  resume: () => void;
  setEncoding: () => void;
} {
  const res = new EventEmitter() as EventEmitter & {
    statusCode: number;
    resume: () => void;
    setEncoding: () => void;
  };
  res.statusCode = statusCode;
  res.resume = vi.fn();
  res.setEncoding = vi.fn();
  return res;
}

describe('readAccessToken', () => {
  afterEach(() => {
    execFileMock.mockReset();
  });

  it('asks the keychain for the Claude Code credentials, over execFile rather than a shell', async () => {
    execFileMock.mockImplementation((command: string, args: readonly string[], _options: unknown, callback: ExecFileCallback) => {
      expect(command).toBe('/usr/bin/security');
      expect(args).toEqual(['find-generic-password', '-s', 'Claude Code-credentials', '-w']);
      callback(null, JSON.stringify({ claudeAiOauth: { accessToken: 'le-jeton' } }), '');
      return {} as ChildProcess;
    });
    await expect(readAccessToken()).resolves.toBe('le-jeton');
  });

  it('resolves to undefined, never a rejection, when the keychain refuses (locked, denied)', async () => {
    execFileMock.mockImplementation((_command: string, _args: readonly string[], _options: unknown, callback: ExecFileCallback) => {
      callback(new Error('User interaction is not allowed.'), '', '');
      return {} as ChildProcess;
    });
    await expect(readAccessToken()).resolves.toBeUndefined();
  });

  it('resolves to undefined when the keychain answers with something that is not JSON', async () => {
    execFileMock.mockImplementation((_command: string, _args: readonly string[], _options: unknown, callback: ExecFileCallback) => {
      callback(null, 'not the expected JSON', '');
      return {} as ChildProcess;
    });
    await expect(readAccessToken()).resolves.toBeUndefined();
  });
});

describe('accessTokenOf', () => {
  it('returns undefined on anything that is not the expected shape', () => {
    expect(accessTokenOf('{}')).toBeUndefined();
    expect(accessTokenOf(JSON.stringify({ claudeAiOauth: {} }))).toBeUndefined();
    expect(accessTokenOf(JSON.stringify({ claudeAiOauth: { accessToken: '' } }))).toBeUndefined();
    expect(accessTokenOf(JSON.stringify({ claudeAiOauth: { accessToken: 42 } }))).toBeUndefined();
    expect(accessTokenOf('[]')).toBeUndefined();
  });
});

// What the client does with a response — chunks, errors, timeouts — is tested on a real server
// in cloud-request.test.ts; only what `fetchUsage` itself sends is pinned here.
describe('fetchUsage', () => {
  afterEach(() => {
    requestMock.mockReset();
  });

  it('sends the bearer token and the beta header, to the usage URL', async () => {
    requestMock.mockImplementation((url: URL, options: unknown, onResponse: (res: IncomingMessage) => void) => {
      expect(String(url)).toBe('https://api.anthropic.com/api/oauth/usage');
      expect(options).toMatchObject({
        method: 'GET',
        headers: {
          authorization: 'Bearer le-jeton',
          'anthropic-beta': 'oauth-2025-04-20',
          accept: 'application/json',
        },
      });
      const req = fakeClientRequest();
      const res = fakeIncomingMessage(200);
      queueMicrotask(() => {
        onResponse(res as unknown as IncomingMessage);
        res.emit('data', Buffer.from('{"five_hour":{}}'));
        res.emit('end');
      });
      return req as unknown as ClientRequest;
    });
    await expect(fetchUsage('le-jeton')).resolves.toEqual({ five_hour: {} });
  });
});
