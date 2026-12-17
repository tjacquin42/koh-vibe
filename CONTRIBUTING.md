# Contributing

*[Version française](CONTRIBUTING.fr.md)*

Outside contributions are welcome. This page says what the repository expects, so that a pull
request does not get sent back over something nobody told you.

## Before writing code

Open an issue first for anything beyond a fix. The extension has a deliberately narrow scope —
watching Claude Code sessions — and the fastest way to have work rejected is to widen it
without discussion.

For a bug, say which editor and which macOS version, and what `~/.koh-vibe/events/` contains
at the moment of the problem. **Never paste a hook payload as-is**: it holds absolute paths,
prompts and sometimes secrets. Say what is in it, not what it says.

## The flow

Branch off `dev`, open your pull request against `dev`. `main` only ever receives `dev`, and
one merged pull request there is one released version.

```bash
git switch -c fix/what-you-are-fixing dev
```

Before pushing:

```bash
pnpm typecheck   # src and test alike
pnpm test
pnpm package     # proves the extension still builds and packages
```

CI runs those three on macOS, which is the only platform this extension supports. It reads no
secret, so it runs on pull requests from forks like any other.

The repository holds one extension in two packages. The root is the manifest, the engine
(`src/`) and its tests. `next/` is the web views and their host, with a lockfile and tests of
its own — the same three commands there:

```bash
pnpm -C next install
pnpm -C next typecheck
pnpm -C next test
```

The rest of the scripts:

```bash
pnpm build       # stamps the build, then bundles: out/main.js, out/install-hooks.cjs, dist/view
pnpm dev         # the same bundles in watch mode, and the view served by Vite — what F5 starts
pnpm test:watch  # the tests again at every save
```

Nothing is compiled file by file: the type checker only checks, and what ships is bundled
from the sources by `next/scripts/build.mjs`. The tests need no build at all — the installer
that « Install hooks » runs is called in their own process, against a throwaway home.

Tests do not start VSCode: `vscode` resolves to a stub (`test/stubs/vscode.ts`), which makes
the tree, the commands and the bridge testable in milliseconds. The type checker, however,
works against the real API — a stub that drifted from its signatures would prove nothing.

`scripts/make-icons.cjs` regenerates both icons from the point table it contains: that table
is the source of the drawing.

The hook payloads under `test/fixtures/hooks` are real ones. `python3 scripts/capture-fixtures.py`
captures a fresh set: it drives one short Claude Code session through a pseudo-terminal, in a
throwaway folder with a spool of its own — the permission prompt and the two notifications
included, which a headless run never raises. Nothing of yours is loaded or written. What it
leaves is raw: neutralise a payload by hand before it becomes a fixture.

To try your build for real, from the integrated terminal of the editor you want it in:

```bash
sh install.sh    # then: Developer: Reload Window
```

It installs into **that** editor rather than into whichever one owns `code` on your PATH —
Cursor ships a binary called `code` of its own, and some editors put none there at all — and it
refuses instead of guessing when the terminal belongs to no editor. It also packages under a
throwaway version number, so the install lands in a fresh directory and a reload always picks it
up; `package.json` is left alone.

## What the review looks at

**Tests come with the change, not after it.** A behaviour without a test is a behaviour nobody
will dare touch later. A test that passes for the wrong reason is worse than none: check that
it fails when you revert the fix.

**Comments explain the why, never the what.** The code already says what it does. What it
cannot say is which trap you avoided, and that is what the next person needs.

**No `any`.** The type checker is strict, unused locals included. If a type genuinely resists,
a narrow cast with a comment beats loosening the whole file.

**Nothing personal in the repository.** No absolute path from your machine, no client name, no
real session id. Fixtures use `/Users/dev/projet`.

## Language

**Code is English**: symbol names, comments, commit messages, pull request titles and bodies,
branch names, issue labels.

**Information files are bilingual**: `README.md` and `CONTRIBUTING.md` have a `.fr.md` twin.
English is authoritative and French follows; both change in the same commit. `CHANGELOG.md` is
English only: the delivery generates its heading from pull request titles, which are English,
and the detail underneath is written by hand in the same language.

**Displayed text follows the user.** Nothing user-visible is hardcoded in one language:
contributed labels go through `package.nls.json`, runtime ones through `vscode.l10n.t()`. The
string written in the source is the English one; `l10n/bundle.l10n.fr.json` carries French.

Adding a language means one file — `l10n/bundle.l10n.<lang>.json` — plus
`package.nls.<lang>.json` for the contributed labels. A missing translation falls back to
English rather than to an empty label, so a partial bundle is perfectly acceptable.

## Merging

The repository owner is the only reviewer, and `main` is protected: no direct push, a pull
request with a code-owner approval, and green CI.

Nothing here is a promise that a contribution will be merged. It is a personal project; the
scope stays narrow on purpose.
