import { describe, expect, it } from 'vitest';
import { artifactsFile, claudeConfigFile, claudeHome, claudeSessionsDir, claudeSettingsFile, closedFile, groupsFile, kohVibeHome, routinesFile, spoolDirs, usageFile } from '../src/paths';

describe('paths', () => {
  it('uses KOH_VIBE_HOME when it is set', () => {
    expect(kohVibeHome({ KOH_VIBE_HOME: '/tmp/koh' })).toBe('/tmp/koh');
  });

  it('falls back to ~/.koh-vibe', () => {
    expect(kohVibeHome({ HOME: '/Users/x' })).toBe('/Users/x/.koh-vibe');
  });

  it('derives the five subfolders', () => {
    expect(spoolDirs('/tmp/koh').events).toBe('/tmp/koh/events');
    expect(spoolDirs('/tmp/koh').sessions).toBe('/tmp/koh/sessions');
    expect(spoolDirs('/tmp/koh').requests).toBe('/tmp/koh/requests');
    expect(spoolDirs('/tmp/koh').rejected).toBe('/tmp/koh/events/rejected');
    expect(spoolDirs('/tmp/koh').backups).toBe('/tmp/koh/backups');
  });

  it('puts the folder classification file at the root of the state', () => {
    expect(groupsFile('/tmp/koh')).toBe('/tmp/koh/groups.json');
  });

  it('puts the closed list at the root of the koh-vibe home', () => {
    expect(closedFile('/home/x/.koh-vibe')).toBe('/home/x/.koh-vibe/closed.json');
  });

  it('puts the usage cache at the root too', () => {
    expect(usageFile('/home/x/.koh-vibe')).toBe('/home/x/.koh-vibe/usage.json');
  });
});

describe('claude paths', () => {
  it('finds Claude Code’s settings where Claude Code reads them: under its configuration root, relocated or not', () => {
    expect(claudeSettingsFile({ HOME: '/home/x' })).toBe('/home/x/.claude/settings.json');
    expect(claudeSettingsFile({ HOME: '/home/x', CLAUDE_CONFIG_DIR: '/elsewhere' })).toBe('/elsewhere/settings.json');
  });

  it('honours CLAUDE_CONFIG_DIR, the variable Claude Code itself reads', () => {
    expect(claudeHome({ CLAUDE_CONFIG_DIR: '/tmp/claude', HOME: '/Users/x' })).toBe('/tmp/claude');
  });

  it('falls back to ~/.claude', () => {
    expect(claudeHome({ HOME: '/Users/x' })).toBe('/Users/x/.claude');
    expect(claudeHome({ HOME: '/Users/x', CLAUDE_CONFIG_DIR: '' })).toBe('/Users/x/.claude');
  });

  it('finds the session registry under it', () => {
    expect(claudeSessionsDir('/Users/x/.claude')).toBe('/Users/x/.claude/sessions');
  });
});

describe('cloud paths', () => {
  it('puts the two cloud caches at the root of the state, beside the usage reading', () => {
    expect(routinesFile('/home/x/.koh-vibe')).toBe('/home/x/.koh-vibe/routines.json');
    expect(artifactsFile('/home/x/.koh-vibe')).toBe('/home/x/.koh-vibe/artifacts.json');
  });

  it('finds Claude Code global configuration beside ~/.claude, or inside CLAUDE_CONFIG_DIR', () => {
    expect(claudeConfigFile({ HOME: '/Users/x' })).toBe('/Users/x/.claude.json');
    expect(claudeConfigFile({ HOME: '/Users/x', CLAUDE_CONFIG_DIR: '/tmp/claude' })).toBe('/tmp/claude/.claude.json');
    expect(claudeConfigFile({ HOME: '/Users/x', CLAUDE_CONFIG_DIR: '' })).toBe('/Users/x/.claude.json');
  });
});
