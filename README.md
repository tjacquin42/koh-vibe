# Koh-Vibe

*[Version française](README.fr.md)*

[![Marketplace](https://vsmarketplacebadges.dev/version-short/tjacquin42.koh-vibe.svg?label=marketplace)](https://marketplace.visualstudio.com/items?itemName=tjacquin42.koh-vibe)
[![Open VSX](https://img.shields.io/open-vsx/v/tjacquin42/koh-vibe?label=open%20vsx)](https://open-vsx.org/extension/tjacquin42/koh-vibe)
[![Licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

Every Claude Code session you have running, in one view: across projects, across windows,
across editors — with its status, what it is doing right now, and your usage.

![The Koh-Vibe panel: sessions grouped by folder, a status dot per row, usage and settings](https://raw.githubusercontent.com/tjacquin42/koh-vibe/d348d505f3023aae94335951687c7fb1b2819884/docs/screenshot.png)

> **macOS only.** Chimes go through `afplay`, the usage token is read from the system
> keychain, and the hook bridges are zsh scripts. Nothing here pretends to work elsewhere.

## Requirements

- **macOS**, for the reasons above.
- **[Claude Code](https://claude.com/claude-code)**, used from this machine. Koh-Vibe watches
  the sessions you run; it starts one only when you ask it to.
- **VSCode 1.94** or newer, or a fork that follows it — Cursor and Antigravity are what it is
  used with day to day.
- **Claude Code's hooks**, installed in one click from the view. Nothing appears in the list
  until they are — see [Install the hooks](#install-the-hooks).

## Install

Search **Koh-Vibe** in the Extensions view, or run:

```
ext install tjacquin42.koh-vibe
```

Then reload the window, open the Koh-Vibe view in the activity bar, and install the hooks.

VSCode forks — Cursor, Windsurf, VSCodium, Antigravity — do not reach the Microsoft
marketplace: they read [Open VSX](https://open-vsx.org/extension/tjacquin42/koh-vibe), where
Koh-Vibe is published as well, in the same version. Search **Koh-Vibe** there too, or take
the `.vsix` from that page and install it through *Extensions: Install from VSIX…*.

Building the package yourself stays an option, [below](#from-source) — it is one command.

### Install the hooks

Nothing appears until Claude Code starts dropping its events. Open the Koh-Vibe view and click
*Hooks not installed*, or run **Koh-Vibe: Install hooks** from the palette.

The script adds nine hooks to `~/.claude/settings.json`, **backs the file up before touching
it**, and refuses to write if its fingerprint changed in the meantime. The hooks you already had
are preserved — Koh-Vibe adds its own beside them and replaces nothing — and your status line is
not touched. **Koh-Vibe: Uninstall hooks** undoes exactly that.

The same gesture installs the **`koh-vibe` skill** in `~/.claude/skills/` (or
`$CLAUDE_CONFIG_DIR/skills/`): what a Claude Code conversation needs to know to act on the
dashboard — which folder it is in, how to file a conversation, how to write a folder's rules,
which files it may touch. Ask a conversation « put this one in the VIDEO folder » and it knows
how. Each new version of the extension updates the skill on its own; a copy you edited by hand
is never overwritten without asking, and one you deleted is not put back. Uninstalling the hooks
removes it.

### From source

From the integrated terminal of the editor you want it in:

```bash
git clone https://github.com/tjacquin42/koh-vibe.git
cd koh-vibe
pnpm install
sh install.sh
```

`install.sh` builds, packages under a throwaway version number and installs into the editor
its terminal belongs to — VSCode, Cursor or Antigravity, whichever runs it. Then reload the
window (*Developer: Reload Window*). The number comes from the clock so that every install
lands in a fresh directory: the one in `package.json` only moves at release time, and
reinstalling under the same number leaves the editor serving what it already had.

### Koh-Vibe 1, the classic interface

Koh-Vibe 2.0 carries both interfaces in one extension: the new one by default, and Koh-Vibe 1's
tree views one setting away — **Koh-Vibe › Interface**, or *Koh-Vibe: Switch between the new
and the classic interface* in the palette. The hooks, the sounds and your folders are the same
under both; switching takes a window reload.

To install Koh-Vibe 1 itself, frozen at **1.5.0**:

- from the editor: in the Extensions view, Koh-Vibe → *Install Specific Version…* → 1.5.0 —
  then turn its automatic updates off, or 2.0 replaces it at the next one;
- from source: the [`v1`](https://github.com/tjacquin42/koh-vibe/tree/v1) branch, then the
  same steps as above:

```bash
git clone -b v1 https://github.com/tjacquin42/koh-vibe.git
cd koh-vibe
pnpm install
sh install.sh
```

An editor holds one Koh-Vibe at a time: 1.5.0 and 2.0 share the same identifier, so installing
one replaces the other.

## What it shows

- **Live sessions**, sorted by what wants your attention: the ones waiting for you first, then
  the ones working, then the ones that just finished.
- **A status dot** per session — one glyph, five colours — next to the project, the branch and
  the tool currently running. The row is named as the tab is: the title you gave it, else the
  one Claude generated, else the last prompt.
- **Ended conversations** stay in the list, greyed out and in their folder, for as long as
  *Persistent sessions* is on in the settings (it is by default). Turn it off and closing a
  tab takes the row away instead — except in a folder: a conversation filed in one never
  leaves the list on its own. *Recently closed*, a view of its own, keeps the ten
  conversations that ended most recently either way.
- **Temporary sessions** is where a conversation lands until you drag it into a folder. Left
  there for 24 hours without activity, it leaves the list and its tab closes — a setting turns
  that off.
- **Close a conversation** with the trash icon that appears when you hover a live row. It
  closes its Claude Code tab and removes the row — the conversation goes to *Recently
  closed* — in one click, whatever *Persistent sessions* says: that setting is for the tabs
  you close yourself. A restored tab is closed in place, without being opened. When no tab is
  found — a conversation running in a terminal, in the Claude desktop app, or in a project no
  window has open — the row is simply removed from the list. On a greyed row, the icon removes
  it for good. A conversation that ends before its first message — Claude Code starts one for
  every panel it opens — leaves no row and no history: there is nothing to come back to.
- **What each session is running**, right now. Unfold a live row and you get the processes it
  started: each command the Bash tool is running, and whatever those left behind — a
  `pnpm dev` still up an hour after the command that started it returned, say. Right-click a
  process to **copy its command** — whole, where the row had to cut it — or **its pid**, and to
  **terminate** it along with everything it started, after a confirmation naming the command.
  A command a **subagent** ran carries its own icon, and names the agent in its tooltip.
  Nothing in the process table could tell you that — subagents run inside the conversation's own
  process, so their commands are indistinguishable from its own down there. Claude Code says so
  in its hooks instead, and that is where it is read from. A process a session started
  **detached** — output redirected to a file — is put back under it too, even though the system
  reparented it away.
- **Processes**, a view of its own, for what no single conversation accounts for. The **MCP
  servers** of every session live there rather than under each conversation: Claude Code starts
  its own set per conversation, so repeating three identical rows in every session buried the
  work that actually differs. Below them, **No session** lists the processes nothing carries any
  more — a development server whose conversation is gone, still holding its port. Those cannot
  appear under a session by construction: a process that loses its parent is adopted by the
  process 1, which takes it out of every session's subtree. What was adopted is often the shell
  a command ran in, with the server that holds the port underneath it, so each row unfolds onto
  what it hides. They are found by looking for development runtimes anywhere in an adopted
  subtree, then keeping the ones working inside a folder this window has open or a
  conversation's own directory. A process that works somewhere else, or one still held by an
  open terminal, is deliberately not listed.

  Note that a clean exit leaves nothing here: Claude Code takes its children with it, so
  reloading a window is not what produces these. A crash, a `kill -9` or a machine put to sleep
  is.
- **Routines**, a view of its own: the agents you scheduled on claude.ai, filed by when they
  run next — *Today*, *Tomorrow*, *This week*, *Later* — with the paused ones and the one-shots
  that already ran folded away under *Paused*. A click opens the routine on claude.ai. Hover a
  row to **run it now** — after a confirmation, since a run acts for real — or to **pause** it;
  a paused one offers **resume** instead. Right-click copies its link.
- **Artifacts**, a view of its own: the pages you published on claude.ai, **filed by
  project** — one folder each, *Other* last — pinned ones first, then the most recently
  updated. Above the projects, *Pinned* and *Recent* (the ten last updated) gather those pages
  again, each staying in its project too. A page published from a session goes on its own into the folder of that session's
  repository; one never filed shows under the project its title names, if any. Drag pages
  between folders, or right-click → *Move to project…*, several at once; right-click a folder
  to rename it. A click opens a page; hover to **pin** or **unpin** it, right-click to
  **rename** it or copy its link.

  The filing stays on this machine: claude.ai has no folders for artifacts, so nothing of it
  is sent there.

  Both views ask claude.ai only while they are open, at most every five minutes, and share
  what they read across windows. A call that fails is noted in the *Koh-Vibe* output channel —
  see [what leaves the machine](#your-data-and-what-leaves-the-machine).
- **Your usage** over five hours and seven days — and per model, when your plan counts one
  apart — with the time until it resets.
- **One click** opens or resumes a session's window, wherever it lives — a closed one included.

## Using it

**Filing.** Create folders, drag sessions into them, give them a colour. The order inside a
folder is set by hand and stays put: a session opened later lands at the end without
disturbing what you placed. The folders themselves are dragged the same way — drop one onto
another to put it in front, or onto *Temporary sessions* to send it to the end.

**Pinning and colours.** In the new views, right-click a conversation → *Pin to the top of the
folder*: pinned conversations stay above the others of their folder — or of the temporary ones —
and are sorted among themselves the same way as the rest. *Color* writes its title in one of the
folders' colours, picked from the swatches in the menu. Whatever a right-click needs next — a
name, a colour, a folder, a yes — is asked in the menu itself, never in a box of the editor.

**New session.** The **+** button in the view title opens a new Claude Code tab — a fresh
conversation in the window's folder. Hover a folder: the same **+** appears at the right of
its row (right-click offers it too, as *New session here*) and files the conversation in that
folder as soon as it shows up, so it is not a temporary one.

**Folder rules.** A folder can carry rules, like a skill tied to it: whatever is written there
is added to the context of every conversation filed in the folder, at its next message — a new
one, one dragged in, one already there when the rules change. They are sent again only when
they change, and a conversation that leaves the folder is told they no longer apply.
Right-click a folder → *Add a rule…* opens a conversation filed in it, its prompt already
started with the folder and the `koh-vibe` skill, asking which rule to add;
*Open the rules* opens the file to write them by hand. This needs the hooks installed again
once, for the rules hook to be added.

**Chimes.** One when a session starts waiting for you, another when it finishes: **Attente**
and **Fin**, two short interface sounds ([Kenney](https://kenney.nl/assets/interface-sounds),
CC0) that travel inside the package, named after what they announce. They are the only two,
and the same for every folder and every conversation: the one thing to set is how loud they
play. At 0 % nothing plays at all.

**Removing.** Right-click a session → *Remove from the list*. Nothing is stopped: Claude Code
runs in its own terminal, and a session still alive reappears on its next event.

**Persistent sessions.** The first row of the settings, a checkbox, decides what closing a tab
does to its row. Checked — the default — the conversation stays in the list, greyed out, in
its folder, with a muted dot and the time it closed; the fifty most recent outside any folder
are kept, and *Remove from the list* takes one away for good. Unchecked, closing the tab
removes the row instead; the rows already greyed stay either way. A conversation filed in a
folder stays whatever the setting, its age or the number of greyed rows — even once there is
nothing left to resume: only *Remove from the list* or the trash takes it away. Hover the row
for the same explanation.

**Temporary sessions.** The second checkbox. A conversation filed in no folder is temporary:
after 24 hours without activity it leaves the list, and its tab closes with it — *Recently
closed* can bring it back. A tab Koh-Vibe cannot tell apart from another (two tabs of the same
title) is never closed behind your back: the row stays in the list for you to close. Filing a
conversation in a folder keeps it for good. Unchecked, temporary conversations stay until you
remove them.

**Editor tabs.** The row under the checkboxes chooses the editor's tab bar: all tabs, one, or
none. With *one*, only the current conversation shows, as a title, and the session list is how
you move from one to the next. It is the editor's own setting, `workbench.editor.showTabs`:
changing it here or in the editor's settings is the same thing.

**Reopening.** One click on an ended conversation — a greyed row, or an entry of *Recently
closed* — brings it back: in the editor tab it ran in, or a fresh terminal on its folder,
whichever it came from. The editor tab only when Claude Code will find the conversation from
this window — its transcript under the window's own project, and not hidden from its session
list; otherwise a terminal resumes it, which works from anywhere. A restored tab nobody has
opened yet is simply brought to the front, never opened a second time.
While it comes back, the row spins in place of its dot — a few seconds pass between the click
and the conversation showing up, during which nothing else moves — and takes no second click,
which would open a second tab. The spinner clears when the conversation is open again, or
after thirty seconds without it.

**Keyboard.** The new views have shortcuts, all with **⌘** (**Ctrl** on Windows and Linux),
live only while the view has the focus — elsewhere ⌘N, ⌘F and the others keep their meaning.
Each is shown in brackets in the tooltip of what it does. In the sidebar: **⌘N** a new session,
**⌘,** the settings, **⌘O** the cockpit, **⌘F** the search, **⌘1**–**⌘5** the tabs in the order
they stand. Over the artifacts and the processes, **⌘-** folds every section and **⌘+** unfolds
them; **⌘T** tidies the artifacts and **⌘R** reads the routines again. In the cockpit, **⌘1**–**⌘5**
choose a view. **Esc**, alone, closes the settings or a session's sheet.

## Settings and commands

Koh-Vibe's settings live in its own **Settings** view, at the bottom of the panel, not in the
editor's settings: three checkboxes — *Persistent sessions*, *Temporary sessions* and
*Animated status dots* — the editor's tab bar, and the volume of the chimes.

From the command palette, under **Koh-Vibe**:

| Command | What it does |
|---|---|
| *Install hooks* / *Uninstall hooks* | adds Koh-Vibe's hooks to `~/.claude/settings.json` and its skill to `~/.claude/skills/`, or takes them back out |
| *Refresh* | re-reads Claude Code's registry and brings back every live conversation the list lost |
| *New session* | opens a new Claude Code tab, filed in the current window's folder |
| *New folder* | creates a folder |
| *Chime volume* | how loud the two chimes play |
| *Refresh usage* | forces a usage reading, which is otherwise cached for five minutes |
| *Refresh routines* · *Refresh artifacts* | reads the list again from claude.ai, which is otherwise cached for five minutes |

The rest — reopening, closing, renaming, colouring, running or pausing a routine, renaming,
pinning or filing an artifact — is on the right-click menu of the row it applies to.

## Your data, and what leaves the machine

**Nothing is sent anywhere, and there is no telemetry.** Koh-Vibe talks to Anthropic and to
nobody else: for your usage figures, at most once every five minutes; for your routines and
artifacts, at most once every five minutes and only while their view is open; and for what you
ask of those two views — run, pause, rename, pin — when you click. The OAuth token it needs is
the one Claude Code keeps in the system keychain — never logged, never written to disk. No
prompt, no transcript and no path ever leaves the machine. A call that fails is noted in the
*Koh-Vibe* output channel with its method, its path, its status and the reason the API gives
for a refusal — never a header, and nothing else of a body.

Everything else sits under `~/.koh-vibe/`:

| | |
|---|---|
| `bin/` | the bridge and the folder rules hook, copied when the hooks are installed |
| `events/` | the spool: one file per event, consumed then deleted — and trimmed to the most recent ones when no editor is open to consume them |
| `events/rejected/` | what could not be read, kept two weeks rather than dropped |
| `sessions/` | the reduced state, one file per session |
| `requests/` | focus, reopen and close requests, from one window to another |
| `locks/` | which window is draining the spool right now |
| `backups/` | copies of `settings.json` taken before each hook install |
| `groups.json` | folders, their colours and the chosen order |
| `rules/` | each folder's rules, one file per folder |
| `rules-seen/` | which version of its folder's rules each conversation was given |
| `closed.json` | the ten most recently closed conversations |
| `settings.json` | the chime volume and the list settings |
| `usage.json` | the last usage reading, cached |
| `transcripts.json` | what each transcript was last read as — names, counters — so that a window that opens reads only what was added since |
| `routines.json` | the last list of routines read from claude.ai, cached |
| `artifacts.json` | the last list of artifacts read from claude.ai, cached |
| `artifact-projects.json` | which project each artifact is filed under |

These files are **shared across every window and every editor** on the machine: a folder made
on one side shows up on the other, and a setting changed once applies everywhere. Uninstalling
the extension does not erase them; deleting the directory is enough to start over.

## How it works

Claude Code's hooks call a **shell bridge that parses nothing**: it copies what it receives
into the spool, never writes to standard output, and always exits successfully. A bridge that
parsed JSON could fail, and a failing hook disturbs the session it observes — the only
acceptable behaviour is to break nothing, even at the cost of losing an event.

Every window watches the spool, and **one at a time drains it**: it reduces the events into
state, and all of them display the state it wrote. The turn is a small file naming the window
that holds it; a window that dies holding it is taken over from at once. Each event is thus
applied once, in order, however many windows and editors are open. The files you edit yourself
— folders, settings — need no turn: they are merged three ways (the state read, ours, and the
freshest one re-read just before writing), so two windows filing at the same time do not erase
each other. An editor still running Koh-Vibe 1.5 takes no turn: it drains on its own, as every
window did before.

A conversation leaves the list when it ends, when you close it, or when you remove it —
never because it went quiet: a tab you left open for a day is still a conversation.
**Refresh** reads Claude Code's own registry of running processes (`~/.claude/sessions/`)
and brings back every live conversation the list has lost, in the folder it was filed in.
The same pass runs when the window opens, and a few seconds after a conversation vanishes
while its process still runs — the same conversation open in two editors, one of them
quitting — with a spinner in place of the button while it does. Tabs the editor restored
but you have not opened since are listed like any idle session — the tab is open, that is
what counts. The editor resolves only the active tab, so no Claude Code process runs behind
the others until they are shown: a click brings the tab to the front, and Claude Code resumes
it. *Remove from the list* hides a conversation until its next activity.

That same registry is what makes the process list possible: it is the only place tying a
conversation to a pid, and everything a session starts stays among that pid's descendants.
So the list is one reading of the system's process table, taken while the panel is open and
walked once per session — no hook, and nothing to install.

## What's new

**1.5.0** brings the cloud side next to your sessions and says what each one is doing:

- **Routines** and **Artifacts** views: your scheduled cloud routines, and your claude.ai
  artifacts filed by project, with *Pinned* and *Recent* on top.
- **Folder rules**: a folder carries rules that every conversation filed in it receives.
- **Search** across conversations, filed artifacts and recently closed ones.
- A **Processes** view: what each session runs, live, subagents and detached processes
  included.
- The editor's **tab bar** set from the settings view, and a `koh-vibe` **skill** so a
  conversation knows its folder and its rules.

After updating, run *Koh-Vibe: Install hooks* once: the folder rules need a new hook.

Every version, and what it changed, is in the [changelog](CHANGELOG.md).

## Contributing

Outside contributions are welcome — the flow, the commands and what the review looks at are
in [CONTRIBUTING.md](CONTRIBUTING.md). Versioning is described in [CLAUDE.md](CLAUDE.md): one
pull request merged into `main` is one version, and the delivery workflow posts it on its own.

## Credits

*Koh* means "island" in Thai. Inspired by
[open-vibe-island](https://github.com/Octane0411/open-vibe-island), which does the same thing
in the Mac notch. No code is taken from it.

Koh-Vibe is an independent project. It is not affiliated with, endorsed by, or sponsored by
Anthropic.

## Licence

[MIT](LICENSE).
