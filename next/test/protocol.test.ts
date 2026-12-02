import { describe, expect, it } from 'vitest';
import { isHostMessage, parseViewMessage } from '../src/shared/protocol';
import { builtHtml, devHtml, makeNonce } from '../src/host/webview-html';
import { isRelevant } from '../src/host/watch';

describe('parseViewMessage', () => {
  it('takes a right-click item only by an id it lists, with a numbered request and a row (21/11)', () => {
    const context = { webviewSection: 'kvnSession', kvnSessionId: 'a' };
    expect(parseViewMessage({ type: 'menu', req: 2, item: 'session.close', context })).toEqual({ type: 'menu', req: 2, item: 'session.close', context });
    expect(parseViewMessage({ type: 'menu', req: 2, item: 'rm -rf', context })).toBeUndefined();
    expect(parseViewMessage({ type: 'menu', req: 1.5, item: 'session.close', context })).toBeUndefined();
    expect(parseViewMessage({ type: 'menu', req: 2, item: 'session.close', context: 'x' })).toBeUndefined();
  });

  it('accepts the known messages', () => {
    expect(parseViewMessage({ type: 'ready' })).toEqual({ type: 'ready' });
    expect(parseViewMessage({ type: 'reload' })).toEqual({ type: 'reload' });
    expect(parseViewMessage({ type: 'openCockpit' })).toEqual({ type: 'openCockpit' });
    expect(parseViewMessage({ type: 'openCockpit', sessionId: 'abc' })).toEqual({ type: 'openCockpit', sessionId: 'abc' });
    expect(parseViewMessage({ type: 'tab', tab: 'processes' })).toEqual({ type: 'tab', tab: 'processes' });
    expect(parseViewMessage({ type: 'openSession', sessionId: 'a' })).toEqual({ type: 'openSession', sessionId: 'a' });
    expect(parseViewMessage({ type: 'openArtifact', slug: 'a_b-9' })).toEqual({ type: 'openArtifact', slug: 'a_b-9' });
    expect(parseViewMessage({ type: 'reopenClosed', sessionId: 'c' })).toEqual({ type: 'reopenClosed', sessionId: 'c' });
    expect(parseViewMessage({ type: 'sheet', sessionId: 'c' })).toEqual({ type: 'sheet', sessionId: 'c' });
    expect(parseViewMessage({ type: 'sheet', sessionId: null })).toEqual({ type: 'sheet', sessionId: null });
  });

  it('drops anything malformed', () => {
    for (const bad of [null, 'ready', [], {}, { type: 'rm -rf' }, { type: 'openCockpit', sessionId: 3 }, { type: 'openCockpit', sessionId: '' }, { type: 'tab', tab: 'settings' }, { type: 'openArtifact', slug: 'a/b' }, { type: 'openArtifact', slug: '' }, { type: 'openArtifact' }, { type: 'openSession' }, { type: 'openSession', sessionId: 7 }, { type: 'reopenClosed' }, { type: 'reopenClosed', sessionId: '' }, { type: 'sheet' }, { type: 'sheet', sessionId: '' }]) {
      expect(parseViewMessage(bad)).toBeUndefined();
    }
  });
});

describe('isHostMessage', () => {
  it('recognises init and snapshot only', () => {
    expect(isHostMessage({ type: 'snapshot', snapshot: {} })).toBe(true);
    expect(isHostMessage({ type: 'init', snapshot: {}, context: {} })).toBe(true);
    expect(isHostMessage({ type: 'init', snapshot: {} })).toBe(false);
    expect(isHostMessage({ type: 'reopen', sessionId: 'c', outcome: 'opening' })).toBe(true);
    expect(isHostMessage({ type: 'reopen', sessionId: 'c', outcome: 'maybe' })).toBe(false);
    expect(isHostMessage({ type: 'showSheet', sessionId: 'c' })).toBe(true);
    expect(isHostMessage({ type: 'other' })).toBe(false);
  });
});

describe('web view HTML', () => {
  const base = { cspSource: 'vscode-resource:', nonce: 'N0NCE' };

  it('built: everything local, every script carries the nonce', () => {
    const html = builtHtml({ ...base, kind: 'built', scriptUri: 'res/main.js', styleUri: 'res/main.css' });
    expect(html).toContain("script-src 'nonce-N0NCE'");
    expect(html).toContain('<script type="module" nonce="N0NCE" src="res/main.js">');
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toContain('unsafe-inline');
  });

  it('dev: modules and hot reload from the Vite server', () => {
    const html = devHtml({ ...base, kind: 'dev', devUrl: 'http://localhost:5199' });
    expect(html).toContain('connect-src http://localhost:5199 ws://localhost:5199');
    expect(html).toContain('src="http://localhost:5199/@vite/client"');
    expect(html).toContain('src="http://localhost:5199/src/main.tsx"');
    expect(html).not.toContain('fonts.googleapis.com');
  });

  it('makes a fresh, unguessable nonce each time', () => {
    const a = makeNonce();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(makeNonce()).not.toBe(a);
  });
});

describe('isRelevant', () => {
  it('ignores the spool, backups, the drain lock and temporary files', () => {
    expect(isRelevant('events/123.json')).toBe(false);
    expect(isRelevant('backups/x')).toBe(false);
    // Taken and given back at every drain: nothing a view shows.
    expect(isRelevant('locks/drain')).toBe(false);
    expect(isRelevant('sessions/.tmp-a-1-2')).toBe(false);
    expect(isRelevant('sessions/a.json')).toBe(true);
    expect(isRelevant('groups.json')).toBe(true);
    expect(isRelevant(null)).toBe(true);
  });
});
