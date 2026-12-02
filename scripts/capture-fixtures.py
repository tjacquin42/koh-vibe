#!/usr/bin/env python3
"""Captures real hook payloads from Claude Code, for test/fixtures/hooks.

    python3 scripts/capture-fixtures.py

Runs ONE interactive session of the `claude` on your PATH, in a throwaway
folder, and drives it through a pseudo-terminal: a prompt that calls a tool,
the permission prompt that tool raises, its answer, the end of the turn, the
reminder Claude Code sends once the prompt has sat idle for a minute, then
the exit. Every event Koh-Vibe listens to (HOOK_EVENTS, src/events/types.ts)
goes through the real bridge into a spool of its own.

Nothing of yours is touched: only the hooks set up here are loaded
(`--setting-sources ""`), and KOH_VIBE_HOME points at the throwaway spool, so
no row appears in your own dashboard. It costs one short turn of the smallest
model, on whatever account `claude` is signed in with.

A permission prompt and a notification need a person in front of a terminal,
which is why a headless run (`claude -p`) cannot capture them — and why this
drives a terminal.

The files it leaves are the raw payloads, with your paths and ids in them.
Before one becomes a fixture, neutralise it by hand (CONTRIBUTING.md): the
session id, the prompt id, and every path, which the fixtures write as
/Users/dev/projet.
"""
import json
import os
import pty
import re
import select
import sys
import tempfile
import time
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRIDGE = os.path.join(ROOT, 'bin', 'koh-vibe-bridge')
PROMPT = 'Run this exact shell command with the Bash tool, then say done: touch probe.txt'

# How long each step is given, in seconds.
ASK_LINGER = 9      # the permission prompt stays up: its notification follows about six seconds later
IDLE_LINGER = 66    # the idle reminder comes sixty seconds after the turn ends
EXIT_LINGER = 6
OVERALL = 240


def hook_events():
    """The events the extension listens to, read from its source rather than listed again here."""
    source = open(os.path.join(ROOT, 'src', 'events', 'types.ts'), encoding='utf8').read()
    block = re.search(r'HOOK_EVENTS = \[(.*?)\] as const', source, re.S)
    if block is None:
        sys.exit('HOOK_EVENTS not found in src/events/types.ts')
    # One name per line: a comment between two of them may quote anything.
    return re.findall(r"^\s*'([A-Za-z]+)',?\s*$", block.group(1), re.M)


def main():
    work = tempfile.mkdtemp(prefix='koh-vibe-fixtures-')
    spool = os.path.join(work, 'spool')
    events_dir = os.path.join(spool, 'events')
    project = os.path.join(work, 'projet')
    os.makedirs(events_dir)
    os.makedirs(project)
    settings = os.path.join(work, 'settings.json')
    hooks = {
        event: [{'matcher': '*', 'hooks': [{'type': 'command', 'command': f"/bin/sh -c '[ -x \"{BRIDGE}\" ] && \"{BRIDGE}\" {event}; exit 0'"}]}]
        for event in hook_events()
    }
    with open(settings, 'w', encoding='utf8') as out:
        json.dump({'hooks': hooks}, out)

    env = dict(os.environ, KOH_VIBE_HOME=spool, TERM='xterm-256color', COLUMNS='120', LINES='40')
    # A session started from inside another one would inherit its identity.
    for inherited in ('CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT', 'AI_AGENT'):
        env.pop(inherited, None)
    command = ['claude', '--model', 'haiku', '--setting-sources', '', '--settings', settings, '--strict-mcp-config',
               '--permission-mode', 'manual', '--session-id', str(uuid.uuid4()), PROMPT]

    print(f'Sandbox: {work}')
    pid, terminal = pty.fork()
    if pid == 0:
        os.chdir(project)
        os.execvpe(command[0], command, env)

    def captured():
        return sorted(name for name in os.listdir(events_dir) if name.endswith('.json'))

    def seen(event):
        return any(name.endswith(f'-{event}.json') for name in captured())

    screen = b''
    started = time.time()
    trusted = asked = answered = stopped = leaving = None
    while time.time() - started < OVERALL:
        ready, _, _ = select.select([terminal], [], [], 0.3)
        if ready:
            try:
                chunk = os.read(terminal, 65536)
            except OSError:
                break
            if not chunk:
                break
            screen += chunk
        now = time.time()
        if trusted is None and b'trust' in screen.lower() and now - started > 2:
            # The trust dialog opens on « No, exit »: one step down is « Yes, I trust this folder ».
            os.write(terminal, b'\x1b[B')
            time.sleep(0.4)
            os.write(terminal, b'\r')
            trusted = now
        if asked is None and seen('PermissionRequest'):
            asked = now
            print('Permission prompt up — waiting for its notification.')
        if asked is not None and answered is None and now - asked > ASK_LINGER:
            os.write(terminal, b'\r')
            answered = now
        if stopped is None and seen('Stop'):
            stopped = now
            print(f'Turn over — staying idle {IDLE_LINGER} s for the reminder.')
        if stopped is not None and leaving is None and now - stopped > IDLE_LINGER:
            os.write(terminal, b'/exit\r')
            leaving = now
        if leaving is not None and now - leaving > EXIT_LINGER:
            break
        try:
            if os.waitpid(pid, os.WNOHANG)[0] != 0:
                break
        except ChildProcessError:
            break
    try:
        os.kill(pid, 15)
    except ProcessLookupError:
        pass

    names = captured()
    print()
    print(f'Captured in {events_dir}:')
    for name in names:
        print(f'  {name}')
    missing = [event for event in hook_events() if not seen(event)]
    if missing:
        # PostToolUseFailure only comes when a tool fails; the rest should all be there.
        print(f"\nNot seen this time: {', '.join(missing)}")
    return 0 if names else 1


if __name__ == '__main__':
    sys.exit(main())
