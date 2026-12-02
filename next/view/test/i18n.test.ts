import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACTION_ERRORS, ARTIFACT_OPENS, EDITOR_TABS, LANGUAGE_CHOICES, SETTING_TOGGLES } from '../../src/shared/actions';
import { REOPEN_OUTCOMES, SIDEBAR_TABS, type ActivityKind, type ProcessKind, type RoutineGroup, type SessionOrigin, type SessionView } from '../../src/shared/protocol';
import { GROUNDS, TEXTURES } from '../../src/shared/theme';
import { OUTPUT_CHANNEL } from '../../../src/ui/view-host';
import { DICTIONARIES, translator } from '../src/i18n';
import { SESSION_SORTS } from '../src/sections';
import { COCKPIT_VIEWS, SPEND_WINDOWS } from '../src/ui-state';

const en = DICTIONARIES['en'] ?? {};
const keys = Object.keys(en);

/** Every source file of the view, but the dictionary itself. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) && e.name !== 'i18n.ts' ? [readFileSync(path, 'utf8')] : [];
  });
}

/** The values of a union that has no array to read them from — a Record over it stops compiling when one is added or dropped. */
const valuesOf = <T extends string>(all: Record<T, true>): T[] => Object.keys(all) as T[];
const KINDS = valuesOf<ProcessKind>({ mcp: true, shell: true, work: true });
const ORIGINS = valuesOf<SessionOrigin>({ vscode: true, terminal: true, desktop: true, sdk: true, unknown: true });
const GROUPS = valuesOf<RoutineGroup>({ today: true, tomorrow: true, week: true, later: true, paused: true });
const STATES = valuesOf<SessionView['status'] | 'ended'>({ waiting: true, running: true, done_unseen: true, idle: true, ended: true });
const ACTIVITY = valuesOf<Exclude<ActivityKind, 'tool'>>({ prompt: true, text: true });

/**
 * Every string the view asks for by building its key at the call (`tab.${id}`),
 * from the values of the enum it is built from: the keys themselves, not their
 * beginning, so a value added to an enum with no string, or a string left for a
 * value that is gone, shows up here.
 */
const BUILT: Record<string, readonly string[]> = {
  'act.': ACTION_ERRORS,
  'closed.': REOPEN_OUTCOMES.filter((o) => o !== 'opening'),
  'cockpit.view.': COCKPIT_VIEWS,
  // A tool call shows its tool's name, not a word.
  'feed.': ACTIVITY,
  'origin.': ORIGINS,
  'processes.kind.': KINDS,
  'routines.': GROUPS,
  'settings.': SETTING_TOGGLES.flatMap((key) => [key, `${key}.hint`]),
  'settings.artifactOpen.': ARTIFACT_OPENS,
  'settings.editorTabs.': EDITOR_TABS,
  'settings.language.': LANGUAGE_CHOICES,
  'settings.sort.': SESSION_SORTS,
  'status.': STATES,
  'tab.': SIDEBAR_TABS,
  'theme.ground.': GROUNDS,
  'theme.texture.': TEXTURES,
  'usage.top.': SPEND_WINDOWS,
};
const built = Object.entries(BUILT).flatMap(([prefix, values]) => values.map((value) => `${prefix}${value}`));

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();

describe('the view’s strings', () => {
  const others = Object.entries(DICTIONARIES).filter(([language]) => language !== 'en');

  /**
   * Said in English in every language, on purpose: the product's name, the
   * cockpit's views, and everything that names a conversation's state — the
   * counts, the board's columns, the dot's own label (14/11, 16/11).
   */
  const ENGLISH_ONLY = [
    'app.name',
    'board.done',
    'board.rest',
    'board.run',
    'board.wait',
    'cockpit.count.done',
    'cockpit.count.running',
    'cockpit.count.waiting',
    'cockpit.view.board',
    'cockpit.view.feed',
    'cockpit.view.timeline',
    'cockpit.view.wall',
    'status.done_unseen',
    'status.ended',
    'status.idle',
    'status.running',
    'status.waiting',
  ];

  it.each(others)('%s says everything English says — but what stays in English on purpose — and nothing else', (_language, dict) => {
    const said = new Set(Object.keys(dict));
    expect(keys.filter((k) => !said.has(k)).sort()).toEqual(ENGLISH_ONLY);
    expect([...said].filter((k) => !keys.includes(k))).toEqual([]);
  });

  it.each(others)('%s fills the same blanks as English, string by string', (_language, dict) => {
    const off = Object.entries(dict).filter(([k, text]) => placeholders(text).join() !== placeholders(en[k as keyof typeof en] ?? '').join());
    expect(off).toEqual([]);
  });

  it('says a string for every value of every enum it builds a key from', () => {
    expect(built.filter((k) => !keys.includes(k))).toEqual([]);
  });

  it('builds no key at the call that the list above does not know — add its enum there', () => {
    const code = sources(join(__dirname, '../src')).join('\n');
    const starts = new Set([...code.matchAll(/`([\w.]+\.)\$\{/g)].map((m) => m[1] ?? ''));
    expect([...starts].filter((start) => !(start in BUILT)).sort()).toEqual([]);
  });

  it('holds no string the view no longer shows', () => {
    const code = sources(join(__dirname, '../src')).join('\n');
    const unused = keys.filter((k) => !code.includes(`'${k}'`) && !built.includes(k));
    expect(unused).toEqual([]);
  });

  it('sends the user to the output channel under the name the editor lists it by', () => {
    // The channel is the product's (src/ui/view-host.ts): a string that named another sent the user to a panel that does not exist.
    for (const [language, dict] of Object.entries(DICTIONARIES)) {
      for (const key of ['act.engine', 'act.cloud'] as const) expect(dict[key], `${language} ${key}`).toContain(`« ${OUTPUT_CHANNEL} »`);
    }
  });

  it('never leaves a string empty, in any language', () => {
    for (const [language, dict] of Object.entries(DICTIONARIES)) {
      const empty = Object.entries(dict).filter(([, text]) => text.trim() === '');
      expect(empty, language).toEqual([]);
    }
  });

  it('leaves a blank it is given nothing for as it is, rather than dropping it', () => {
    expect(translator('en')('cloud.age')).toContain('{age}');
  });
});
