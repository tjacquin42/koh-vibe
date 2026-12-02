import { HOOK_EVENTS, LOCAL_EVENTS, type EventName, type SpoolEvent } from './types';
import { foldedText, isRecord, nonEmptyString } from '../lib/json';
import { isSlug } from '../artifacts/model';

const NAMES: readonly string[] = [...HOOK_EVENTS, ...LOCAL_EVENTS];

/**
 * A value meant for display, read at the boundary where it enters the system
 * — never in one of its readers: whitespace of every kind (spaces, tabs,
 * newlines) folded to single spaces, the ends trimmed, and nothing at all
 * when nothing is left. `currentAction.target` and
 * `pendingPermission.summary` (store/reduce.ts) share the same source
 * (`ev.toolTarget`), and `ev.message` also feeds that second field as a
 * fallback: folding once here covers both, and any future reader, without it
 * having to think about it.
 */
function displayText(v: unknown): string | undefined {
  const folded = foldedText(v);
  return folded.length > 0 ? folded : undefined;
}

/** How much of a tool's target the spool keeps. */
const MAX_TARGET = 80;

/**
 * A tool's target as the spool keeps it: whitespace folded, and cut to eighty
 * characters with the mark of a cut. Exported because it is also a KEY: a
 * running command is tied to the hook event that started it by this very
 * text (process/agents.ts), and the two sides must be cut alike.
 */
export function storedTarget(text: string): string {
  const flat = foldedText(text);
  return flat.length > MAX_TARGET ? `${flat.slice(0, MAX_TARGET - 1)}…` : flat;
}

function isEventName(v: string): v is EventName {
  return NAMES.includes(v);
}

// An allow list, not a block list: the real session_id values observed are
// UUIDs (hex digits and dashes). Any other character — `/`, `\`, a NUL byte,
// a space, an exotic character — is refused by construction, without having
// to enumerate them one by one. A list of forbidden characters always
// misses one (the initial M7 only blocked `/`, `\`, `.` and `..`: a NUL byte
// got through).
const SAFE_SESSION_ID = /^[A-Za-z0-9._-]+$/;

/**
 * `writeSession`/`readSession` use `session_id` as-is in a file name
 * (`sessions/<id>.json`, `.tmp-<id>-<pid>-<seq>`): an id unusable as a path
 * component produces an `ENOENT` on write — malformed data must never make a
 * downstream write throw, it must be refused here, at the boundary.
 *
 * Exported: `closed/model.ts` applies the SAME rule to the entries it reads
 * back from `closed.json`, and an id read from that file ends up on a command
 * line (`claude --resume <id>`). One rule, one place.
 */
export function isValidSessionId(id: string): boolean {
  return id !== '.' && id !== '..' && SAFE_SESSION_ID.test(id);
}

/** The first readable target of a tool call, as the spool keeps it. */
function targetOf(toolInput: Record<string, unknown> | undefined): string | undefined {
  if (toolInput === undefined) return undefined;
  for (const key of ['file_path', 'command', 'path', 'pattern', 'url']) {
    const value = displayText(toolInput[key]);
    if (value !== undefined) return storedTarget(value);
  }
  return undefined;
}

/**
 * The artifact a publish produced, read off the Artifact tool's structured
 * result — the object Claude Code also saves as the call's `toolUseResult`.
 * Its `artifact_id` is the slug the listing uses; the URL beside it carries a
 * short id the listing does not, hence this field and not the link. A refusal
 * comes back as a string, and reads as nothing.
 */
function artifactIdOf(event: string, toolName: string | undefined, payload: Record<string, unknown>): string | undefined {
  if (event !== 'PostToolUse' || toolName !== 'Artifact') return undefined;
  // A publish only — `action` omitted means one. Reading, pinning or opening
  // a page, or uploading an asset to it, says nothing of where it was made.
  const input = payload['tool_input'];
  if (isRecord(input) && ((input['action'] !== undefined && input['action'] !== 'publish') || input['asset'] === true)) {
    return undefined;
  }
  const response = payload['tool_response'];
  if (!isRecord(response)) return undefined;
  const id = response['artifact_id'];
  return isSlug(id) ? id : undefined;
}

/**
 * Validates a spool file. Returns `undefined` for anything that is not
 * usable — a payload from a future version of Claude Code must never make
 * the extension crash.
 */
export function parseSpoolFile(raw: string): SpoolEvent | undefined {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(json)) return undefined;

  const event = nonEmptyString(json['event']);
  const at = typeof json['at'] === 'number' && Number.isFinite(json['at']) ? json['at'] : undefined;
  if (event === undefined || at === undefined || !isEventName(event)) return undefined;

  const payload = isRecord(json['payload']) ? json['payload'] : {};
  const sessionId = nonEmptyString(payload['session_id']);
  const cwd = nonEmptyString(payload['cwd']);
  if (sessionId === undefined || cwd === undefined || !isValidSessionId(sessionId)) return undefined;

  const toolInput = isRecord(payload['tool_input']) ? payload['tool_input'] : undefined;
  const toolName = nonEmptyString(payload['tool_name']);
  const artifactId = artifactIdOf(event, toolName, payload);
  const notification = nonEmptyString(payload['notification_type']);

  return {
    event,
    at,
    entrypoint: nonEmptyString(json['entrypoint']) ?? '',
    termProgram: nonEmptyString(json['termProgram']) ?? '',
    sessionId,
    cwd,
    transcriptPath: nonEmptyString(payload['transcript_path']),
    toolName,
    toolTarget: targetOf(toolInput),
    message: displayText(payload['message']),
    ...(event === 'Notification' && notification !== undefined ? { notification } : {}),
    // Present only on the calls a subagent makes. Read as plain strings and
    // never trusted further: they end up as a map key and as an icon, nothing
    // that touches the filesystem.
    agentId: nonEmptyString(payload['agent_id']),
    agentType: nonEmptyString(payload['agent_type']),
    ...(artifactId === undefined ? {} : { artifactId }),
    ...(event === 'PostToolUseFailure' && payload['is_interrupt'] === true ? { interrupted: true as const } : {}),
  };
}
