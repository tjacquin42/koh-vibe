import { listArtifacts } from '../artifacts/api';
import { isArtifact, type Artifact } from '../artifacts/model';
import { artifactsFile, routinesFile } from '../paths';
import { listRoutines } from '../routines/api';
import { isRoutine, type Routine } from '../routines/model';
import { readCredentials, type CloudDeps } from './account';
import { Feed } from './feed';
import { logged } from './log';
import { send } from './request';

/**
 * claude.ai as both interfaces call it: signed with the account Claude Code
 * is signed in to, and every failed call written down — the method, the path,
 * what came back; never the token, never a body (log.ts). The endpoints are
 * undocumented: the day one changes, that line is the only place that tells
 * which call broke, and how.
 */
export function loggedCloud(write: (line: string) => void): CloudDeps {
  return { send: logged(send, write), credentials: () => readCredentials() };
}

/** The two lists read from claude.ai, each on the cache file every window shares (feed.ts). */
export interface CloudFeeds {
  routines: Feed<Routine>;
  artifacts: Feed<Artifact>;
}

export function cloudFeeds(home: string, cloud: CloudDeps, now: () => number = Date.now): CloudFeeds {
  return {
    routines: new Feed<Routine>(routinesFile(home), isRoutine, { fetch: () => listRoutines(cloud), now }),
    artifacts: new Feed<Artifact>(artifactsFile(home), isArtifact, { fetch: () => listArtifacts(cloud), now }),
  };
}
