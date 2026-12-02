/**
 * The transcripts Claude Code keeps on disk (`~/.claude/projects`), and which
 * of them moved lately — where the cockpit's activity and the spend ranking
 * both start. READ ONLY.
 *
 * There are thousands of them on a machine in use, most of them old: what
 * costs is asking the disk about each, so it is asked about several at a
 * time, and never about the subagents of a conversation that did not move.
 */
import { readdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { mapLimit } from '../../../src/lib/pool';

export interface TranscriptFiles {
  listProjectDirs(root: string): Promise<string[]>;
  listJsonl(dir: string): Promise<string[]>;
  stat(path: string): Promise<{ size: number; mtimeMs: number } | undefined>;
}

/** The disk itself. A folder or a file that is not there reads as nothing. */
export const diskFiles: TranscriptFiles = {
  async listProjectDirs(root) {
    try {
      const names = await readdir(root, { withFileTypes: true });
      return names.filter((d) => d.isDirectory()).map((d) => join(root, d.name));
    } catch {
      return [];
    }
  },
  async listJsonl(dir) {
    try {
      return (await readdir(dir)).filter((n) => n.endsWith('.jsonl')).map((n) => join(dir, n));
    } catch {
      return [];
    }
  },
  async stat(path) {
    try {
      const s = await stat(path);
      return { size: s.size, mtimeMs: s.mtimeMs };
    } catch {
      return undefined;
    }
  },
};

/** `<project>/<id>.jsonl` is a conversation; `<project>/<id>/subagents/agent-*.jsonl` belongs to `<id>`. */
function sessionOfPath(path: string): { sessionId: string; subagent: boolean } {
  const dir = dirname(path);
  if (basename(dir) === 'subagents') return { sessionId: basename(dirname(dir)), subagent: true };
  return { sessionId: basename(path, '.jsonl'), subagent: false };
}

export interface RecentTranscript {
  path: string;
  /** The conversation it counts towards: its own id, or its parent's for a subagent. */
  sessionId: string;
  subagent: boolean;
  size: number;
  mtimeMs: number;
}

/** As many as the disk is asked about at a time. */
const AT_ONCE = 8;

/**
 * Every transcript written to since `since`, each conversation followed by
 * its subagents.
 *
 * Subagents live under their parent's id, and a parent writes when it starts
 * one and when one answers: only a conversation that moved is searched.
 */
export async function recentTranscripts(root: string, since: number, files: TranscriptFiles = diskFiles): Promise<RecentTranscript[]> {
  const moved = async (path: string): Promise<RecentTranscript | undefined> => {
    const s = await files.stat(path);
    return s === undefined || s.mtimeMs < since ? undefined : { path, ...sessionOfPath(path), ...s };
  };
  const movedAmong = async (paths: readonly string[]): Promise<RecentTranscript[]> =>
    (await mapLimit(paths, AT_ONCE, moved)).filter((t): t is RecentTranscript => t !== undefined);

  const dirs = await files.listProjectDirs(root);
  const conversations = await movedAmong((await mapLimit(dirs, AT_ONCE, (dir) => files.listJsonl(dir))).flat());
  const subagents = await movedAmong((await mapLimit(conversations, AT_ONCE, (c) => files.listJsonl(subagentsDir(c.path)))).flat());
  const byDir = new Map<string, RecentTranscript[]>();
  for (const s of subagents) byDir.set(dirname(s.path), [...(byDir.get(dirname(s.path)) ?? []), s]);
  return conversations.flatMap((c) => [c, ...(byDir.get(subagentsDir(c.path)) ?? [])]);
}

/** Where the subagents of the conversation at `<project>/<id>.jsonl` write. */
function subagentsDir(conversation: string): string {
  return join(dirname(conversation), basename(conversation, '.jsonl'), 'subagents');
}
