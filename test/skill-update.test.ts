import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { installSkill, refreshSkill, type SkillPaths } from '../src/skill/install';
import { offerSkillUpdate } from '../src/ui/skill-update';

let root: string;
let p: SkillPaths;

const write = (dir: string, text: string): void => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), text);
};
const installed = (): string => readFileSync(join(p.target, 'SKILL.md'), 'utf8');

/** A skill installed at v1, edited by hand, with a v2 now in the package. */
function editedThenOutdated(): void {
  installSkill(p);
  write(p.target, 'my notes');
  write(p.source, 'v2');
}

/** Answers the question with the button of that rank — or closes it. */
const answer = (button: number | undefined) =>
  vi.spyOn(vscode.window, 'showInformationMessage').mockImplementation(async (...args: unknown[]) => (button === undefined ? undefined : (args[button + 1] as never)));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'koh-skill-update-'));
  p = { source: join(root, 'ext', 'skill', 'koh-vibe'), target: join(root, 'claude', 'skills', 'koh-vibe'), marker: join(root, 'koh', 'skill.json'), backups: join(root, 'koh', 'backups') };
  write(p.source, 'v1');
  vi.restoreAllMocks();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('offerSkillUpdate — the installed skill follows the version, and asks before touching an edited copy', () => {
  it('brings an untouched copy up to date without a word', async () => {
    installSkill(p);
    write(p.source, 'v2');
    const asked = answer(undefined);
    await offerSkillUpdate(p);
    expect(installed()).toBe('v2');
    expect(asked).not.toHaveBeenCalled();
  });

  it('asks, naming the folder, and replaces the edited copy only on a yes', async () => {
    editedThenOutdated();
    const asked = answer(0);
    await offerSkillUpdate(p);
    expect(String(asked.mock.calls[0]?.[0])).toContain(p.target);
    expect(installed()).toBe('v2');
  });

  it('keeps the edited copy on « keep mine », and does not ask again for that version', async () => {
    editedThenOutdated();
    answer(1);
    await offerSkillUpdate(p);
    expect(installed()).toBe('my notes');
    expect(refreshSkill(p)).toBe('unchanged');
  });

  it('touches nothing when the question is closed, and asks again next time', async () => {
    editedThenOutdated();
    answer(undefined);
    await offerSkillUpdate(p);
    expect(installed()).toBe('my notes');
    expect(refreshSkill(p)).toBe('edited');
  });

  it('never fails the start of the extension: an unreadable package is no update, a failed replacement a warning', async () => {
    installSkill(p);
    rmSync(p.source, { recursive: true });
    await expect(offerSkillUpdate(p)).resolves.toBeUndefined();

    write(p.source, 'v1');
    editedThenOutdated();
    answer(0);
    // The backups cannot be made under a regular file: the replacement throws.
    mkdirSync(join(root, 'koh'), { recursive: true });
    rmSync(p.backups, { recursive: true, force: true });
    writeFileSync(p.backups, 'not a folder');
    const warned = vi.spyOn(vscode.window, 'showWarningMessage');
    await offerSkillUpdate(p);
    expect(String(warned.mock.calls[0]?.[0])).toContain('could not be updated');
    expect(installed()).toBe('my notes');
  });
});
