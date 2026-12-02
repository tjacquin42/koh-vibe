import { projectOf } from '../events/origin';
import { isValidSessionId } from '../events/parse';
import { isRecord, nonEmptyString } from '../lib/json';

/**
 * What one window asks of the others, through a file in `requests/`: only
 * the window that holds a conversation's project can reveal its tab, bring it
 * back, close it or put it to sleep (focus/broker.ts).
 *
 * The file is read by another process, possibly another version: everything
 * in it is checked here, once, and nothing past this module handles the raw
 * JSON.
 */
export const REQUEST_KINDS = ['focus', 'reopen', 'close', 'sleep'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

/** The conversation a request is about, as the asking window knows it. */
export interface RequestSubject {
  id: string;
  cwd: string;
  origin: unknown;
  label: string;
  /** No list holds it yet — a conversation without its first message: only the claim on its folder places it. */
  fresh?: boolean;
}

export interface WindowRequest {
  kind: RequestKind;
  sessionId: string;
  cwd: string;
  label: string;
  /** As the file carries it — never trusted to be an `Origin`: the plans decide what an odd one is worth. */
  origin: unknown;
  fresh: boolean;
  /** When it was asked: past a delay it is no longer honoured. */
  at: number;
}

/** One file per kind and conversation: asking twice replaces the first request. */
export function requestFileName(kind: RequestKind, sessionId: string): string {
  return `${kind}-${sessionId}.json`;
}

export function serializeRequest(subject: RequestSubject, at: number): string {
  return JSON.stringify({
    sessionId: subject.id,
    cwd: subject.cwd,
    label: subject.label,
    origin: subject.origin,
    ...(subject.fresh === true ? { fresh: true } : {}),
    at,
  });
}

/** Which kind of request a file of `requests/` is, by its name — or none: another file, or a request still being staged. */
export function requestKindOf(fileName: string): RequestKind | undefined {
  return REQUEST_KINDS.find((kind) => fileName.startsWith(`${kind}-`) && fileName.endsWith('.json'));
}

/**
 * What a request file asks, or nothing: unreadable, or without what makes it
 * usable — a folder, a date, and an id that can be one. The id ends on a
 * command line (`claude --resume <id>`): anything that is not strictly an id
 * is refused here, whatever wrote it.
 */
export function parseRequest(kind: RequestKind, raw: string): WindowRequest | undefined {
  let root: unknown;
  try {
    root = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(root)) return undefined;
  const sessionId = nonEmptyString(root['sessionId']);
  const cwd = nonEmptyString(root['cwd']);
  const at = root['at'];
  if (sessionId === undefined || !isValidSessionId(sessionId) || cwd === undefined) return undefined;
  if (typeof at !== 'number' || !Number.isFinite(at)) return undefined;
  return {
    kind,
    sessionId,
    cwd,
    // Named after its folder, like a conversation that has no title yet.
    label: nonEmptyString(root['label']) ?? projectOf(cwd),
    origin: root['origin'],
    fresh: root['fresh'] === true,
    at,
  };
}
