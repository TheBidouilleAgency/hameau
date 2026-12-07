# Concepts

This page explains the words the rest of the documentation uses: the daemon, the Bureau, sources, agents and their statuses, orchestrators and teams, interns, first names, missions, and socket-only mode.

## The daemon

The daemon is the program `npm start` runs (`server/index.ts`). It is the only part that matters: everything else is a client of it. It runs under your account, on your machine, and listens in two places:

- a **Unix socket**, `~/.config/hameau/hameau.sock`, private to your account. The hook, the `hameau` command, `npm run open` and native clients use it. No secret travels on it: the file permissions are the proof.
- **`127.0.0.1:7420`** (and `[::1]:7420` when available), for the Bureau in your browser. This port needs a proof of who you are. See [Security and privacy](security.md).

The daemon keeps its files in one data folder, `~/.config/hameau` (`HAMEAU_HOME`). See [The data folder](service.md#the-data-folder).

## The Bureau

The Bureau is the web interface the daemon serves: a 3D office on a floating island, the list of conversations, and each conversation in full. Open it with `npm run open` or `hameau open`. See [The Bureau](bureau.md).

The protocol is neutral: the Bureau only knows `Agent`s (first name, status, mission, interns, capabilities), never herdr's panes. Any other client can use the same [local API](../spec/local-api.md).

## Sources

The daemon learns about sessions from two sources (`server/sources/`):

| Source | What it gives | Needed |
|---|---|---|
| **Claude Code hooks** | Live status and activity of every session, including those started outside herdr: session start, message, tool started, permission asked, end of turn, end of session | Yes, for live status |
| **herdr** | Terminals Hameau can drive: write to them, read their screen, start Claude Code in a new one | No |

Each hook event goes to the daemon in the background, over the socket, and never blocks Claude. From the hooks the daemon gets the exact status ("waiting for your answer" as soon as a permission is asked) and the running tool before it is even written to the transcript.

A session followed by its hooks only is **read-only**: no reply box, no keys, no terminal. A session running in herdr can be driven. The link between a session and its terminal goes through `HERDR_PANE_ID` (set by herdr) or `HAMEAU_AGENT_ID` (set by Hameau when it hires).

The daemon also reads each session's transcript in `~/.claude/projects/` to show the conversation. It only reads the bytes added since the last read.

## Agents and statuses

An agent is one Claude Code session, or one herdr terminal without Claude. Each agent has a status:

| Status | Meaning |
|---|---|
| `working` | It is busy: answering, running a tool |
| `blocked` | It waits for you |
| `done` | It finished its turn |
| `idle` | Available |
| `unknown` | The daemon can't tell |

A blocked session says why it waits for a human: a **permission**, a **decision** (a question, a plan) or a **review** of its work.

herdr only turns a session from "done" to "idle" when you focus it in its own client. Opening a done session in the Bureau, with the tab visible, marks it as seen: Hameau shows it idle until its next change of state. Hameau never steals herdr's focus, so herdr still shows it done.

## Orchestrators and teams

Some workflows have one session that drives others: an **orchestrator**. Hameau gives it a place of its own.

- The **orchestrator** is pinned at the top of the conversation list and sits upstairs, in the head office, next to its whiteboard of missions in progress.
- A **team** is one orchestrator and the sessions it pilots or watches. With several orchestrators, each one has its team.
- A session's **control** says how its orchestrator relates to it:

| Control | Meaning |
|---|---|
| `piloted` | The orchestrator drives it. It never "waits for you": its orchestrator answers. It sits upstairs, with ◆ before its first name |
| `observed` | The orchestrator watches it |
| `free` | Autonomous ("autonomous" in the interface). It sits in the open space downstairs and may ask you directly |

A session of a team that has an orchestrator is piloted by default. A piloted session that is done shows as idle: its orchestrator reads its result.

An agent is an orchestrator when it declares itself one (`HAMEAU_ROLE=orchestrator`), when a mission board names it, or, without any declaration, when it is the agent named `orchestrator` or runs in a herdr space matching `HAMEAU_PIN_SPACE`. When several agents are pinned that way, they are all pinned, named after their tab, with a warning: they share the same mission board. See [Declare your workflow](declare.md).

## Interns

Claude Code subagents are **interns** ("stagiaires"). The daemon reads them in `~/.claude/projects/<project>/<session>/subagents/`. Each one gets a first name, like a session.

- An intern is active while its metadata doesn't say `finished` and its transcript changed less than 20 minutes ago.
- A finished intern stays on screen for 45 seconds.
- Interns' first names are forgotten after 2 days.

In the Bureau they work in the basement, one room per session, and arrive and leave through the Traverse.

## First names

Every agent gets a **first name**, given by the daemon and kept in `roster.json`. It is the same in every browser and survives restarts.

- The key is the Claude session id: a session resumed with `claude --resume` keeps its first name. An agent without a session is followed by its herdr pane.
- Two agents present at the same time never share a first name.
- First names of agents absent for 30 days are forgotten.
- Rename an agent with ✎, in a conversation's header, in the contact card, or in the Bureau's panel.

## Missions

A mission is what a session is working on: a title, a status, a link, extra fields. It shows instead of the session's own name, in the contact card, and on the orchestrator's whiteboard. A mission comes from:

1. a **declaration** by the session or its orchestrator, which always wins;
2. a **mission board**, a markdown table you point Hameau to, matched by session id or by agent name.

See [Declare your workflow](declare.md).

## Socket-only mode

With `HAMEAU_HTTP=off`, the daemon only listens on its Unix socket: no TCP port, no Bureau, nothing a browser can reach. Hooks, the `hameau` command and native clients work as usual. To keep the service that way, install it with the variable set:

```bash
HAMEAU_HTTP=off npm run service:install
```

`hameau status` then shows the Bureau as off, and `GET /api/health` answers `"http": false`.
