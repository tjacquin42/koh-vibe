import type { MachineView, SessionSheetView, Snapshot } from '../../src/shared/protocol';

/**
 * Sample data for the browser preview (the page opened straight from Vite,
 * outside the editor). Invented on purpose: nothing here is read from disk.
 */
export function sampleSnapshot(now: number): Snapshot {
  const ago = (min: number): number => now - min * 60_000;
  const later = (min: number): number => now + min * 60_000;
  return {
    sessions: [
      {
        id: 's1',
        title: 'Rename the export button',
        project: 'shop-front',
        branch: 'feat/export',
        status: 'waiting',
        origin: 'vscode',
        toolCount: 14,
        lastEventAt: ago(2),
        startedAt: ago(40),
        pendingPermission: { tool: 'Bash', summary: 'pnpm test' },
        tokens: { input: 182_400, output: 9_800 },
      },
      {
        id: 's2',
        title: 'Fix the flaky date test',
        project: 'api',
        branch: 'fix/dates',
        status: 'running',
        origin: 'terminal',
        toolCount: 31,
        lastEventAt: ago(0),
        startedAt: ago(18),
        currentAction: { tool: 'Edit', target: 'src/dates.ts' },
        tokens: { input: 64_000, output: 3_100 },
      },
      { id: 's3', title: 'Write the release notes', project: 'docs', status: 'done_unseen', origin: 'vscode', toolCount: 6, lastEventAt: ago(12) },
      { id: 's4', project: 'scratch', status: 'idle', origin: 'desktop', toolCount: 0, lastEventAt: ago(2), expiresAt: later(3 * 60), fresh: true },
      { id: 's5', title: 'Audit the dependencies', project: 'api', status: 'idle', origin: 'vscode', toolCount: 22, lastEventAt: ago(300), endedAt: ago(240) },
      { id: 's6', title: 'Migrate the old orders table', project: 'api', status: 'idle', origin: 'vscode', toolCount: 41, lastEventAt: ago(2_000), endedAt: ago(1_900) },
      { id: 's7', title: 'Draft the pricing page', project: 'shop-front', status: 'idle', origin: 'terminal', toolCount: 9, lastEventAt: ago(3_000), endedAt: ago(2_900) },
    ],
    folders: [
      { id: 'f1', name: 'Shop', color: 'orange', sessionIds: ['s1', 's3'] },
      { id: 'f2', name: 'Backend', color: 'blue', sessionIds: ['s2', 's5'], artifacts: [{ slug: 'a2', title: 'API error budget' }] },
      { id: 'f3', name: 'Docs', color: 'purple', sessionIds: ['s6', 's7'] },
    ],
    unfiled: ['s4'],
    usage: {
      at: ago(1),
      fiveHour: { percent: 42, resetsAt: later(134) },
      weekly: { percent: 18, resetsAt: later(3 * 24 * 60) },
      models: [{ name: 'Opus', percent: 88, resetsAt: later(3 * 24 * 60) }],
    },
    // As in Antigravity: no integrated browser, so artifacts open in the browser only.
    editor: { name: 'Antigravity IDE', integratedBrowser: false },
    spend: {
      windows: {
        '5h': [
          { sessionId: 's1', share: 0.46 },
          { sessionId: 's2', share: 0.31 },
          { sessionId: 's3', share: 0.15 },
          { sessionId: 'gone-1', share: 0.08, title: 'An old conversation' },
        ],
        '24h': [
          { sessionId: 's2', share: 0.52 },
          { sessionId: 's1', share: 0.3 },
          { sessionId: 's5', share: 0.18 },
        ],
        '7d': [],
      },
    },
    artifacts: {
      at: ago(3),
      // A folder made by hand, still empty.
      folders: ['Veille'],
      items: [
        { slug: 'a1', title: 'Release plan', pinned: true, updatedAt: ago(40), project: 'shop-front' },
        { slug: 'a2', title: 'API error budget', pinned: false, updatedAt: ago(90), project: 'api' },
        { slug: 'a3', title: 'Holiday menu ideas', pinned: false, updatedAt: ago(60 * 26) },
      ],
    },
    routines: {
      at: ago(3),
      items: [
        { id: 'r1', name: 'Morning digest', enabled: true, nextRunAt: later(600), group: 'tomorrow', cron: '0 7 * * *', repos: ['me/digest'], spent: false, runningSince: ago(4) },
        { id: 'r2', name: 'Dependency check', enabled: false, group: 'paused', cron: '0 9 * * 1', repos: [], spent: false },
      ],
    },
    closed: [
      { sessionId: 'c1', title: 'Try the new router', project: 'shop-front', closedAt: ago(80), resumable: true },
      { sessionId: 'c2', title: 'Nightly import script', project: 'data-jobs', closedAt: ago(300), resumable: false },
    ],
    settings: { animate: true, persistent: true, expireTemporary: true, volume: 60 },
    editorTabs: 'multiple',
    tidy: { ask: true, rules: ['Les recettes vont dans Cuisine'] },
    // The tab in front: « Write the release notes » (sections.ts activeSessionId).
    activeTab: { label: 'Write the release notes', sessionId: 's3' },
    activity: {
      sessions: [
        {
          id: 's2',
          title: 'Fix the flaky date test',
          project: 'api',
          tokens: { input: 4_000, output: 61_000, cacheWrite: 420_000, cacheRead: 9_800_000 },
          subagentTokens: { input: 900, output: 12_000, cacheWrite: 90_000, cacheRead: 2_100_000 },
          subagents: 2,
          busy: [[ago(300), ago(240)], [ago(95), ago(70)], [ago(18), now]],
          tail: [
            { at: ago(18), sessionId: 's2', kind: 'prompt', text: 'The date test fails once in ten, find out why', subagent: false },
            { at: ago(12), sessionId: 's2', kind: 'tool', tool: 'Read', text: 'dates.test.ts', subagent: false },
            { at: ago(6), sessionId: 's2', kind: 'text', text: 'The test builds its date in local time and compares in UTC.', subagent: false },
            { at: ago(1), sessionId: 's2', kind: 'tool', tool: 'Edit', text: 'dates.ts', subagent: false },
            // A long MCP name: it must stay inside its box (14/11).
            { at: ago(1), sessionId: 's2', kind: 'tool', tool: 'mcp__vercel__get_access_to_vercel_url', text: 'preview', subagent: false },
          ],
          lastAt: ago(0),
        },
        {
          id: 's1',
          title: 'Rename the export button',
          project: 'shop-front',
          tokens: { input: 2_000, output: 30_000, cacheWrite: 210_000, cacheRead: 4_200_000 },
          subagentTokens: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 },
          subagents: 0,
          busy: [[ago(200), ago(150)], [ago(40), ago(2)]],
          tail: [
            { at: ago(40), sessionId: 's1', kind: 'prompt', text: 'Rename “Export” to “Download” everywhere', subagent: false },
            { at: ago(10), sessionId: 's1', kind: 'tool', tool: 'Grep', text: 'Export', subagent: false },
            { at: ago(2), sessionId: 's1', kind: 'tool', tool: 'Bash', text: 'pnpm test', subagent: false },
          ],
          lastAt: ago(2),
        },
        {
          id: 's3',
          title: 'Write the release notes',
          project: 'docs',
          tokens: { input: 600, output: 9_000, cacheWrite: 60_000, cacheRead: 700_000 },
          subagentTokens: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 },
          subagents: 0,
          busy: [[ago(30), ago(12)]],
          tail: [{ at: ago(12), sessionId: 's3', kind: 'text', text: 'The notes are in CHANGELOG.md.', subagent: false }],
          lastAt: ago(12),
        },
      ],
      feed: [
        { at: ago(1), sessionId: 's2', kind: 'tool', tool: 'Edit', text: 'dates.ts', subagent: false },
        { at: ago(2), sessionId: 's1', kind: 'tool', tool: 'Bash', text: 'pnpm test', subagent: false },
        { at: ago(4), sessionId: 's2', kind: 'tool', tool: 'Grep', text: 'toISOString', subagent: true },
        { at: ago(6), sessionId: 's2', kind: 'text', text: 'The test builds its date in local time and compares in UTC.', subagent: false },
        { at: ago(10), sessionId: 's1', kind: 'tool', tool: 'Grep', text: 'Export', subagent: false },
        { at: ago(12), sessionId: 's3', kind: 'text', text: 'The notes are in CHANGELOG.md.', subagent: false },
        { at: ago(18), sessionId: 's2', kind: 'prompt', text: 'The date test fails once in ten, find out why', subagent: false },
      ],
    },
    processes: {
      bySession: {
        s2: [
          { pid: 4120, label: 'node mcp-server.js', kind: 'mcp', elapsed: 1080, rss: 82_000, depth: 0 },
          { pid: 4388, label: 'pnpm test --watch', kind: 'shell', elapsed: 300, rss: 12_000, depth: 0 },
          { pid: 4390, label: 'vitest', kind: 'work', elapsed: 298, rss: 240_000, depth: 1 },
          { pid: 4512, label: 'pnpm dev', kind: 'shell', elapsed: 95, rss: 9_000, depth: 0, agent: 'general-purpose' },
          { pid: 4514, label: 'vite --port 5173', kind: 'work', elapsed: 94, rss: 310_000, depth: 1, agent: 'general-purpose' },
        ],
      },
    },
  };
}

/** A made-up sheet for the browser preview, where no host builds one. */
export function sampleSheet(id: string, now: number): SessionSheetView {
  const ago = (min: number): number => now - min * 60_000;
  const tok = (input: number, output: number, cacheRead: number) => ({ input, output, cacheWrite: Math.round(input / 4), cacheRead });
  return {
    id,
    toolCount: 9,
    tools: [
      { at: ago(0.5), tool: 'Bash', target: 'pnpm test src/dates.test.ts' },
      { at: ago(1), tool: 'Edit', target: 'dates.ts' },
      { at: ago(2), tool: 'Read', target: 'dates.test.ts', agent: 'a1' },
      { at: ago(3), tool: 'Grep', target: 'toISOString', agent: 'a1' },
      { at: ago(4), tool: 'Agent', target: 'Find every date parsed in UTC' },
      { at: ago(6), tool: 'Edit', target: 'format.ts' },
      { at: ago(7), tool: 'Read', target: 'format.ts' },
      { at: ago(9), tool: 'Bash', target: 'git log --oneline -5' },
      { at: ago(11), tool: 'Read', target: 'dates.ts' },
    ],
    agents: [
      { id: 'a1', label: 'Find every date parsed in UTC', type: 'Explore', model: 'haiku', tokens: tok(4_200, 900, 61_000), tools: 2, lastAt: ago(2), finished: true },
    ],
    files: [
      { path: 'src/dates.ts', writes: 2, lastAt: ago(1) },
      { path: 'src/format.ts', writes: 1, lastAt: ago(6) },
    ],
    tokens: tok(18_000, 6_400, 410_000),
    subagentTokens: tok(4_200, 900, 61_000),
    lastPrompt: { at: ago(12), text: 'The date test fails on CI only — find out why and fix it' },
  };
}

/** How busy the sample machine's cores are at a reading: slow waves, the first four cores the busiest. */
function sampleCores(tick: number): number[] {
  return Array.from({ length: 10 }, (_, i) => {
    const wave = 0.5 + 0.5 * Math.sin(tick * (0.31 + i * 0.04) + i * 1.7);
    return Math.round((0.05 + (i < 4 ? 0.7 : 0.25) * wave) * 1_000) / 1_000;
  });
}
const mean = (xs: readonly number[]): number => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1_000) / 1_000;

/** The machine at the reading `tick`, for the browser preview (hooks/useMachine.ts): the same at the same tick. */
export function sampleMachine(tick: number): MachineView {
  const cores = sampleCores(tick);
  const history = Array.from({ length: Math.min(tick + 1, 60) }, (_, k) => mean(sampleCores(tick - (Math.min(tick + 1, 60) - 1 - k))));
  const gb = 2 ** 30;
  return {
    cores,
    cpu: mean(cores),
    history,
    memory: { used: (11.6 + 0.8 * Math.sin(tick * 0.07)) * gb, total: 16 * gb },
    swap: { used: (1.0 + 0.3 * Math.sin(tick * 0.04)) * gb, total: 2 * gb },
    load: Math.round((2.1 + 1.4 * Math.sin(tick * 0.05)) * 100) / 100,
    claude: { cpu: Math.round(mean(cores) * 0.35 * 1_000) / 1_000, memory: 2.3 * gb, processes: 14 },
  };
}
