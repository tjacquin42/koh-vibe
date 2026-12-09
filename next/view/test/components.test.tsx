import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SessionView } from '../../src/shared/protocol';
import { Hint } from '../src/components/atoms/Hint';
import { Dot } from '../src/components/atoms/Icon';
import { IconButton } from '../src/components/atoms/IconButton';
import { Meter } from '../src/components/atoms/Meter';
import { BootBrand, BrandName } from '../src/components/organisms/Brand';
import { WORDMARK } from '../src/assets/wordmark';
import { Pressable } from '../src/components/atoms/Pressable';
import { Segmented } from '../src/components/atoms/Segmented';
import { SessionName } from '../src/components/atoms/SessionName';
import { Switch } from '../src/components/atoms/Switch';
import { ArtifactLine } from '../src/components/molecules/ArtifactLine';
import { Gauge, LineGauge } from '../src/components/molecules/Gauge';
import { Menu, MenuItem } from '../src/components/molecules/Menu';
import { Section } from '../src/components/molecules/Section';
import { ProcessRow } from '../src/components/organisms/ProcessRow';
import { SubGroup } from '../src/components/molecules/SubGroup';
import { Choice, SwitchRow } from '../src/components/molecules/SettingRow';
import { StatusCount, StatusCounts } from '../src/components/molecules/StatusCounts';
import { TabBar } from '../src/components/molecules/TabBar';
import { translator } from '../src/i18n';
import { cx } from '../src/lib/cx';
import { menuBusyKey, menuContext, readMenuContext } from '../src/lib/menu-context';
import { menuPoint } from '../src/components/organisms/ContextMenu';
import { placeAt, placeBeside } from '../src/components/molecules/Popover';
import { NOW, testCtx } from './ctx';

const html = (el: ReactElement): string => renderToStaticMarkup(el);
const noop = (): void => undefined;
const session = (extra: Partial<SessionView>): SessionView => ({ id: 'i', project: 'proj', status: 'idle', origin: 'vscode', toolCount: 0, lastEventAt: 0, ...extra });

describe('cx', () => {
  it('joins what is there and leaves out the rest', () => {
    expect(cx('row', false, undefined, 'busy', '')).toBe('row busy');
    expect(cx(false, undefined)).toBe('');
  });
});

describe('menuContext', () => {
  it('says the row’s kind and its ids, leaving out what it does not have', () => {
    expect(JSON.parse(menuContext('kvnSession', { kvnSessionId: 'a', kvnName: undefined }))).toEqual({ webviewSection: 'kvnSession', kvnSessionId: 'a' });
  });

  it('reads a row back, and nothing that is not one', () => {
    expect(readMenuContext(menuContext('kvnFolder', { kvnFolderId: 'g' }))).toEqual({ webviewSection: 'kvnFolder', kvnFolderId: 'g' });
    expect(readMenuContext(undefined)).toBeUndefined();
    expect(readMenuContext('[1]')).toBeUndefined();
    expect(readMenuContext('{oops')).toBeUndefined();
  });

  it('marks the folder a new conversation is asked for in, as its button does (21/11)', () => {
    expect(menuBusyKey('folder.newSession', { kvnFolderId: 'g' })).toBe('new:g');
    expect(menuBusyKey('folder.addRule', { kvnFolderId: 'g' })).toBe('new:g');
    expect(menuBusyKey('unfiled.newSession', {})).toBe('new:');
    expect(menuBusyKey('folder.rename', { kvnFolderId: 'g' })).toBeUndefined();
  });
});

describe('atoms', () => {
  it('Dot: each one draws its own glow — an id shared with a dot inside a hidden box would leave it without one', () => {
    const out = html(
      <>
        <Dot tone="run" animate={false} />
        <Dot tone="run" animate={false} />
      </>,
    );
    const defined = [...out.matchAll(/<radialGradient id="([^"]+)"/g)].map((m) => m[1]);
    const used = [...out.matchAll(/fill="url\(#([^)]+)\)"/g)].map((m) => m[1]);
    expect(defined).toHaveLength(2);
    expect(new Set(defined).size).toBe(2);
    // Each svg paints with the gradient it defines itself.
    expect(used).toEqual(defined);
  });

  it('IconButton: named by its label, small in a row and framed in the header', () => {
    const tool = html(<IconButton icon="trash" label="Close" onClick={noop} className="danger" />);
    expect(tool).toContain('class="tbtn danger"');
    expect(tool).toContain('aria-label="Close"');
    // What it is not is not said: no state it does not have.
    expect(tool).not.toMatch(/aria-(pressed|expanded|busy)/);
    const head = html(<IconButton kind="head" icon="plus" label="New" onClick={noop} busy pressed={false} expanded />);
    expect(head).toContain('class="ibtn busy"');
    expect(head).toContain('aria-busy="true"');
    expect(head).toContain('aria-pressed="false"');
    expect(head).toContain('aria-expanded="true"');
  });

  it('Switch: on or off, named by the label it points to', () => {
    expect(html(<Switch on labelledBy="set-x" onChange={noop} />)).toContain('role="switch" aria-checked="true" aria-labelledby="set-x"');
    expect(html(<Switch on={false} labelledBy="set-x" onChange={noop} />)).toContain('aria-checked="false"');
  });

  it('Segmented: one choice checked, a choice out of reach greyed', () => {
    const out = html(<Segmented label="Where" options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B', disabled: true }]} value="a" onChange={noop} />);
    expect(out).toContain('role="radiogroup" aria-label="Where"');
    expect(out).toMatch(/aria-checked="true"[^>]*>A</);
    expect(out).toMatch(/aria-checked="false" disabled=""[^>]*>B</);
  });

  it('Pressable: a card that is a button, loading while what it started is under way', () => {
    const idle = html(<Pressable className="card" onPress={noop}>x</Pressable>);
    expect(idle).toContain('class="card" role="button" tabindex="0" aria-busy="false"');
    const busy = html(<Pressable className="card" busy context="{}" onPress={noop}>x</Pressable>);
    expect(busy).toContain('class="card opening"');
    expect(busy).toContain('aria-busy="true"');
    expect(busy).toContain('data-kv-menu="{}"');
  });

  it('Meter: the use, and the pace mark only where there is a pace', () => {
    const plain = html(<Meter label="5 hours" percent={42} tone="run" />);
    expect(plain).toContain('role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="42" aria-label="5 hours"');
    expect(plain).toContain('class="fill tone-run" style="width:42%"');
    expect(plain).not.toContain('pace');
    expect(html(<Meter label="5 hours" percent={90} tone="wait" pace={50} paceLabel="at most 50 %" />)).toContain('class="pace" style="--pace:50%" title="at most 50 %"');
  });

  it('SessionName: the title, or « New » in every language for one with nothing written yet', () => {
    const t = translator('fr');
    expect(html(<SessionName s={session({ title: 'Fix the test' })} t={t} animate />)).toBe('Fix the test');
    expect(html(<SessionName s={session({ fresh: true })} t={t} animate />)).toBe('<em class="new-name moving">New</em>');
    expect(html(<SessionName s={session({ fresh: true })} t={t} animate={false} />)).toBe('<em class="new-name">New</em>');
    // A title wins over « fresh »: something was written since.
    expect(html(<SessionName s={session({ fresh: true, title: 'Named' })} t={t} animate />)).toBe('Named');
    expect(html(<SessionName s={session({ branch: 'main' })} t={t} animate />)).toBe('proj · main');
  });

  it('Hint: sentences, a bullet per « - » line, and the option’s name in bold', () => {
    const out = html(<Hint text={'What it does.\nOn two lines.\n- Browser: opens outside.\n- Editor : opens inside.\n- no name here'} />);
    expect(out).toContain('<p>What it does. On two lines.</p>');
    expect(out).toContain('<li><b>Browser</b> opens outside.</li>');
    expect(out).toContain('<li><b>Editor</b> opens inside.</li>');
    expect(out).toContain('<li>no name here</li>');
    // Read whole by a screen reader, without the list's dashes — and a label needs a role to be heard on a div.
    expect(out).toContain('role="img" tabindex="0" aria-label="What it does. On two lines. Browser: opens outside. Editor : opens inside. no name here"');
  });
});

describe('molecules', () => {
  it('StatusCounts: the three counts of the open conversations, named in English in every language', () => {
    const sessions = [session({ id: 'a', status: 'waiting' }), session({ id: 'b', status: 'waiting' }), session({ id: 'c', status: 'done_unseen' }), session({ id: 'd', status: 'running', endedAt: 5 })];
    const out = html(<StatusCounts sessions={sessions} t={translator('fr')} />);
    expect(out).toContain('<div class="count tone-wait"><span class="count-ink"><b>2</b><span>waiting for you</span></span></div>');
    // The one that worked is closed: it counts for nothing.
    expect(out).toContain('<div class="count tone-run"><span class="count-ink"><b>0</b><span>working</span></span></div>');
    expect(out).toContain('<div class="count tone-done"><span class="count-ink"><b>1</b><span>finished</span></span></div>');
  });

  it('StatusCount: the same drawing as a plain box and as a button — the cockpit’s count and the sidebar’s are one component', () => {
    const t = translator('en');
    const plain = html(<StatusCount n={3} tone="wait" t={t} />);
    const pressed = html(<StatusCount n={3} tone="wait" t={t} className="peekable" button={{ 'aria-expanded': false }} />);
    const ink = '<span class="count-ink"><b>3</b><span>waiting for you</span></span>';
    expect(plain).toBe(`<div class="count tone-wait">${ink}</div>`);
    expect(pressed).toBe(`<button type="button" class="count tone-wait peekable" aria-expanded="false">${ink}</button>`);
  });

  it('Section: folds only when it can, and keeps its tools outside the fold button', () => {
    const fixed = html(<Section title="Recent">body</Section>);
    expect(fixed).not.toContain('sec-btn');
    expect(fixed).toContain('body');
    const folded = html(
      <Section title="Shop" count={3} folded onToggle={noop} tools={<i>tool</i>}>
        body
      </Section>,
    );
    expect(folded).toContain('aria-expanded="false"');
    expect(folded).toContain('<span class="n">3</span>');
    expect(folded).toContain('</button><span class="sec-tools"><i>tool</i></span>');
    expect(folded).not.toContain('body');
    expect(html(<Section title="Shop" folded={false} onToggle={noop}>body</Section>)).toContain('aria-expanded="true"');
  });

  it('Section and SubGroup: the block that folds is named after its heading, for the motion of what is under it (19/11)', () => {
    const folder = html(
      <Section title="Shop" folded={false} onToggle={noop} headProps={{ 'data-flip-anchor': 'f1', 'data-flip-folded': 'false' }}>
        body
      </Section>,
    );
    expect(folder).toMatch(/<section class="group" data-flip-section="f1">/);
    // A section with no heading to fold into has nothing to animate.
    expect(html(<Section title="Recent">body</Section>)).not.toContain('data-flip-section');
    const closed = html(
      <SubGroup folded={false} onToggle={noop} label="2 closed" marker={null} count={2} headProps={{ 'data-flip-anchor': 'f1:ended' }}>
        rows
      </SubGroup>,
    );
    expect(closed).toContain('class="sub-group" data-flip-section="f1:ended"');
  });

  it('Menu: lines with an icon, red for what destroys', () => {
    const out = html(
      <Menu label="Shop">
        <MenuItem icon="edit" onClick={noop}>
          Rename
        </MenuItem>
        <MenuItem icon="trash" danger onClick={noop}>
          Delete
        </MenuItem>
      </Menu>,
    );
    expect(out).toContain('class="fmenu" role="group" aria-label="Shop"');
    expect(out).toMatch(/class="fm-btn"><svg[^]*<\/svg> Rename</);
    expect(out).toMatch(/class="fm-btn danger"><svg[^]*<\/svg> Delete</);
  });

  it('SettingRow: a switch named by its row, a choice greyed when out of use', () => {
    const row = html(<SwitchRow id="set-animate" label="Animations" hint="Moves things." on onChange={noop} />);
    expect(row).toContain('<b id="set-animate">Animations</b>');
    expect(row).toContain('aria-labelledby="set-animate"');
    expect(row).toContain('class="hint-i"');
    const off = html(<Choice label="Colour" off>x</Choice>);
    expect(off).toContain('class="set-row set-choice off" aria-disabled="true"');
    // Nothing to explain: no (i).
    expect(off).not.toContain('hint-i');
    expect(html(<Choice label="Colour">x</Choice>)).not.toContain('aria-disabled');
  });

  it('TabBar: the tabs in the order given, their whole name beside the icon, one selected — or none', () => {
    const bar = (selected: 'a' | 'b' | undefined): string =>
      html(<TabBar className="tabs" label="Tabs" order={['b', 'a']} selected={selected} icon={{ a: 'chat', b: 'doc' }} name={(id) => (id === 'a' ? 'Sessions' : 'Artifacts')} flipKey="tab" controls="panel" animate onSelect={noop} onOrder={noop} />);
    const out = bar('a');
    expect(out.indexOf('data-flip="tab:b"')).toBeLessThan(out.indexOf('data-flip="tab:a"'));
    expect(out).toMatch(/data-flip="tab:a" data-name="Sessions" aria-selected="true" aria-controls="panel"/);
    expect(out).toMatch(/data-flip="tab:b" data-name="Artifacts" aria-selected="false"/);
    // The whole name or none of it: never one cut short (15/11).
    expect(out).toContain('<span>Sessions</span>');
    expect(out).not.toContain('…');
    expect(bar(undefined)).not.toContain('aria-selected="true"');
  });

  it('ArtifactLine: the page and its age — and, just filed in a folder, a tick and where it went (16/11)', () => {
    const ctx = testCtx();
    const plain = html(<ArtifactLine ctx={ctx} slug="a1" name="Release plan" age="40 min" />);
    expect(plain).toContain(`aria-label="Release plan — ${ctx.t('action.openOnClaude')}"`);
    expect(plain).toContain('<span class="tm">40 min</span>');
    expect(plain).not.toContain('filed-in');
    const filed = html(<ArtifactLine ctx={ctx} slug="a1" name="Release plan" age="40 min" filedIn="→ Shop" />);
    // Where it went takes the place of its age for a moment, said to a screen reader too.
    expect(filed).toContain('<span class="tm filed-in" role="status">→ Shop</span>');
    expect(filed).not.toContain('40 min');
    // No age to show, none shown: the line of a folder's artifact.
    expect(html(<ArtifactLine ctx={ctx} slug="a2" name="Notes" />)).not.toContain('class="tm');
  });

  it('Gauge: the reading as gaugeOf gives it, the pace mark where there is a pace, the reset only while it is ahead', () => {
    const ctx = testCtx();
    const hour = 3_600_000;
    const calm = html(<Gauge ctx={ctx} label="5 hours" w={{ percent: 41.6, resetsAt: NOW + 2.5 * hour }} span={5 * hour} />);
    expect(calm).toContain('<span class="mono">42 %</span>');
    expect(calm).toContain('fill tone-run');
    // Half the window gone: the pace mark stands at half the bar.
    expect(calm).toContain('class="pace" style="--pace:50%"');
    expect(calm).toContain('class="g-l2"');
    const past = html(<Gauge ctx={ctx} label="Week" w={{ percent: 30, resetsAt: NOW - 1 }} span={5 * hour} />);
    expect(past).not.toContain('pace');
    expect(past).not.toContain('g-l2');
    // On one line, no reset to count down to: the cell stays, empty.
    expect(html(<LineGauge ctx={ctx} label="5 h" w={{ percent: 85 }} span={5 * hour} />)).toContain('<span class="lg-r"></span>');
  });
});

describe('the name (C2)', () => {
  it('is the large drawing as one image in the sidebar, named for screen readers by its button', () => {
    const out = html(<BrandName text="Koh-Vibe" striped />);
    expect(out).toContain('aria-label="Koh-Vibe"');
    expect(out).toContain('class="brand-img"');
    expect(out).toContain('alt=""');
    expect(out).toContain(WORDMARK.slice(0, 40));
    // The rainbow's mask is the same image.
    expect(out).toContain('--brand-mask');
  });

  it('stays text in the cockpit', () => {
    const out = html(<BrandName text="Cockpit" />);
    expect(out).toContain('>Cockpit</button>');
    expect(out).not.toContain('brand-img');
  });

  it('shows the same image while loading, with its rainbow cut to the image', () => {
    const out = html(<BootBrand label="Waiting" />);
    expect(out).toContain('role="status"');
    expect(out).toContain('class="brand-img"');
    expect(out).toContain('brand-band brand-band-mask boot-band');
  });
});

describe('the right-click menu’s place (21/11)', () => {
  const win = { width: 300, height: 600 };
  it('opens right and down from the pointer, inside the window', () => {
    expect(placeAt({ x: 40, y: 100 }, 180, 200, win)).toEqual({ top: 100, left: 40, maxHeight: 492, transformOrigin: 'top left' });
  });
  it('opens to the left when the right side has no room, never past the left edge', () => {
    expect(placeAt({ x: 250, y: 100 }, 180, 200, win).left).toBe(70);
    expect(placeAt({ x: 100, y: 100 }, 280, 200, win).left).toBe(8);
  });
  it('opens upwards near the bottom, when there is more room above', () => {
    expect(placeAt({ x: 40, y: 560 }, 180, 200, win)).toEqual({ bottom: 40, left: 40, maxHeight: 552, transformOrigin: 'bottom left' });
  });
  it('from the keyboard, opens under the row rather than at the window’s corner', () => {
    expect(menuPoint({ clientX: 0, clientY: 0 }, { left: 10, bottom: 50 })).toEqual({ x: 22, y: 50 });
    expect(menuPoint({ clientX: 70, clientY: 90 }, { left: 10, bottom: 50 })).toEqual({ x: 70, y: 90 });
  });
});

describe('a popover by its button', () => {
  const win = { width: 300, height: 600 };
  const button = { top: 100, bottom: 124, right: 280 };
  it('opens under the button, right-aligned on it, with the room below as its height', () => {
    expect(placeBeside(button, 200, 150, win)).toEqual({ top: 128, right: 20, maxHeight: 600 - 124 - 4 - 8 });
  });
  it('opens above when it does not fit below and there is more room above', () => {
    const low = { top: 500, bottom: 524, right: 280 };
    expect(placeBeside(low, 200, 300, win)).toEqual({ bottom: 104, right: 20, maxHeight: 500 - 4 - 8, transformOrigin: 'bottom right' });
  });
  it('is held inside the window by the left edge, when right-aligned it would stick out', () => {
    expect(placeBeside({ top: 100, bottom: 124, right: 120 }, 250, 150, win).right).toBe(300 - 8 - 250);
  });
  it('keeps its margin from the right edge when the button is against it', () => {
    expect(placeBeside({ top: 100, bottom: 124, right: 300 }, 100, 150, win).right).toBe(8);
  });
});

describe('ProcessRow', () => {
  const p = { pid: 4388, label: 'pnpm test --watch', kind: 'shell' as const, elapsed: 300, rss: 12_000, depth: 0 };
  const t = translator('en');

  it('names what kind of process it is', () => {
    const out = html(<ProcessRow ctx={testCtx()} p={p} />);
    expect(out).toContain(`aria-label="${t('processes.kind.shell')}"`);
    expect(out).not.toContain('by-agent');
  });

  it('says a subagent started it, and which kind, in place of the process kind', () => {
    const out = html(<ProcessRow ctx={testCtx()} p={{ ...p, agent: 'general-purpose' }} />);
    expect(out).toContain(`aria-label="${t('processes.byAgent', { agent: 'general-purpose' })}"`);
    expect(out).toContain('by-agent');
    expect(out).not.toContain(`aria-label="${t('processes.kind.shell')}"`);
  });
});
