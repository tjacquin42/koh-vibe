/**
 * What the editor keeps for Koh-Vibe across starts (its `globalState`), with
 * the keys and the way each is read in one place: the views all read the same
 * values, whichever one changed them.
 */
import { LANGUAGE_CHOICES, MACHINE_LOOKS, type ArtifactOpen, type LanguageChoice, type MachineLook } from '../shared/actions';
import { DEFAULT_THEME, readStoredTheme, storedTheme, type ThemeState } from '../shared/theme';
import { isRecord } from '../shared/record';
import { asCustomizations, type IdeBackup } from './ide-theme';
import { ensureTidyRulesFile } from './tidy';

/** The part of the editor's memento Koh-Vibe uses. */
export interface Memento {
  get(key: string): unknown;
  update(key: string, value: unknown): Thenable<void>;
}

/** The language picked in the settings; `auto` when none. */
const LANGUAGE_KEY = 'kohVibeNext.language';
/** Koh-Vibe's colours (shared/theme.ts), for every view. */
const THEME_KEY = 'kohVibeNext.theme';
/** Where artifacts open (shared/actions.ts ArtifactOpen), for every view. */
const ARTIFACT_OPEN_KEY = 'kohVibeNext.artifactOpen';
/** How the machine's meters are drawn above the processes (machine.ts). */
const MACHINE_LOOK_KEY = 'kohVibeNext.machineLook';
/** Whether those meters also show at the foot of the cockpit. */
const MACHINE_IN_COCKPIT_KEY = 'kohVibeNext.machineInCockpit';
/** The editor's colour customizations as they were before « Adapt to the IDE » (ide-theme.ts). */
const IDE_BACKUP_KEY = 'kohVibeNext.ideColorsBackup';
/** Whether Tidy asks before running the agent (default yes). */
const TIDY_ASK_KEY = 'kohVibeNext.tidyAsk';
/** Where the agent's rules were kept before they moved to a file (tidy.ts): moved there once. */
const OLD_TIDY_RULES_KEY = 'kohVibeNext.tidyRules';

export class Preferences {
  /** `editorLanguage`: what the editor speaks, which `auto` follows. */
  constructor(
    private readonly state: Memento,
    private readonly editorLanguage: () => string,
  ) {}

  languageChoice(): LanguageChoice {
    const v = this.state.get(LANGUAGE_KEY);
    return LANGUAGE_CHOICES.find((c) => c === v) ?? 'auto';
  }

  /** The language Koh-Vibe speaks: the one picked in its settings, else the editor's. */
  language(): string {
    const choice = this.languageChoice();
    return choice === 'auto' ? this.editorLanguage() : choice;
  }

  setLanguage(choice: LanguageChoice): Thenable<void> {
    return this.state.update(LANGUAGE_KEY, choice);
  }

  theme(): ThemeState {
    return readStoredTheme(this.state.get(THEME_KEY)) ?? DEFAULT_THEME;
  }

  setTheme(theme: ThemeState): Thenable<void> {
    return this.state.update(THEME_KEY, storedTheme(theme));
  }

  /** What the editor holds for the place artifacts open — anything, to be read as untrusted (artifact-open.ts). */
  artifactOpen(): unknown {
    return this.state.get(ARTIFACT_OPEN_KEY);
  }

  setArtifactOpen(where: ArtifactOpen): Thenable<void> {
    return this.state.update(ARTIFACT_OPEN_KEY, where);
  }

  /** htop's bars unless rings were picked — and for anything else found kept. */
  machineLook(): MachineLook {
    const kept = this.state.get(MACHINE_LOOK_KEY);
    return MACHINE_LOOKS.find((l) => l === kept) ?? 'bars';
  }

  setMachineLook(look: MachineLook): Thenable<void> {
    return this.state.update(MACHINE_LOOK_KEY, look);
  }

  /** The machine's meters show at the foot of the cockpit unless the person turned them off. */
  machineInCockpit(): boolean {
    return this.state.get(MACHINE_IN_COCKPIT_KEY) !== false;
  }

  setMachineInCockpit(on: boolean): Thenable<void> {
    return this.state.update(MACHINE_IN_COCKPIT_KEY, on);
  }

  /** Tidy asks first unless the person said otherwise. */
  tidyAsk(): boolean {
    return this.state.get(TIDY_ASK_KEY) !== false;
  }

  setTidyAsk(ask: boolean): Thenable<void> {
    return this.state.update(TIDY_ASK_KEY, ask);
  }

  /** What the editor's colours were before they were adapted, if they are. */
  ideBackup(): IdeBackup | undefined {
    const kept = this.state.get(IDE_BACKUP_KEY);
    return isRecord(kept) && 'value' in kept ? { value: asCustomizations(kept['value']) } : undefined;
  }

  setIdeBackup(backup: IdeBackup | undefined): Thenable<void> {
    return this.state.update(IDE_BACKUP_KEY, backup);
  }

  /**
   * The agent's rules once lived here, as a list: they are moved to their file
   * and forgotten. Left in place, with a line saying why, when the file cannot be written.
   */
  async moveOldTidyRules(rulesFile: string, log: (line: string) => void): Promise<void> {
    const old = this.state.get(OLD_TIDY_RULES_KEY);
    if (!Array.isArray(old)) return;
    const rules = old.filter((r): r is string => typeof r === 'string');
    try {
      if (rules.length > 0) await ensureTidyRulesFile(rulesFile, rules);
      await this.state.update(OLD_TIDY_RULES_KEY, undefined);
    } catch (e) {
      log(`tidy rules → not moved to ${rulesFile}: ${String(e)}`);
    }
  }
}
