# Local API, version 1.0

The daemon's API on the machine: how a client reads the live state of every Claude Code session and acts on
them. The Bureau (Hameau's web interface) is one client; a native app, a developer cockpit, an orchestrator or a
shell script use the same API.

Schemas: [`HealthResponse`](schema/HealthResponse.schema.json), [`StatusResponse`](schema/StatusResponse.schema.json), [`HameauState`](schema/HameauState.schema.json),
[`Action`](schema/Action.schema.json), [`ActionResponse`](schema/ActionResponse.schema.json),
[`ErrorResponse`](schema/ErrorResponse.schema.json), [`ConversationResponse`](schema/ConversationResponse.schema.json),
[`ChoicesResponse`](schema/ChoicesResponse.schema.json), [`ReadResponse`](schema/ReadResponse.schema.json).

## Where the daemon listens

| Transport | Address | Used by |
|---|---|---|
| **Unix socket** | `$HAMEAU_SOCKET`, else `$HAMEAU_HOME/hameau.sock`, else `~/.config/hameau/hameau.sock` | Hooks, the `hameau` command, native clients, scripts. **Preferred** |
| TCP | `127.0.0.1:$HAMEAU_PORT` (default `7420`), and `[::1]` on the same port when available | The Bureau in a browser; scripts holding the token |

**Socket-only mode.** With `HAMEAU_HTTP=off`, the daemon opens no TCP port at all: no Bureau, nothing a browser
can reach. Everything else works over the socket. `GET /api/health` then says `"http": false`, and the Bureau's
files and `POST /api/open` answer `404 httpOff`.

The socket's folder is `0700` and the socket is `0600`: only this user can connect, and **that is the proof**.
Over the socket, no token is needed. The HTTP requests on it use any host name, for example `http://localhost/…`.

## Proofs

Every route requires one of these proofs, except the open ones:

| Proof | How | For |
|---|---|---|
| `socket` | The connection came through the Unix socket | Our own tools, any client of this user |
| `token` | Header `x-hameau-token: <the content of $HAMEAU_HOME/token>` over TCP | A user's own scripts |
| `session` | Header `x-hameau-session: <session>`, obtained by `POST /api/session` with a one-time code | The browser only |

Over TCP the daemon also checks, before anything else:

- `Host` must be `127.0.0.1:<port>` (or `localhost:<port>` and `[::1]:<port>` when it holds `[::1]` too). Anything
  else gets `403 forbiddenHost`, against DNS rebinding.
- `Origin`, when present, must be one of those same origins, and `Sec-Fetch-Site`, when present, must be
  `same-origin` or `none`. Anything else gets `403 forbiddenOrigin`.
- **There is no CORS.** `OPTIONS` gets `405`, so a page elsewhere can never send the headers above.

Our own tools never send the token over TCP: while the daemon is down, another account could listen on the port.
A client that can use the socket should always use it.

## Routes

| Method and path | Proof | Body | Answer |
|---|---|---|---|
| `GET`, `HEAD /api/health` | open | | `HealthResponse` |
| `POST /api/session` | open | JSON `{ "code": "<one-time code>" }`, at most 4 KiB | `{ "session": "…" }`, or `401 codeInvalid` |
| `POST /api/open` | socket, token | | `{ "code", "url" }`: a one-time code (60 s, single use) and the address that opens the Bureau with it |
| `GET /api/status` | any | | `StatusResponse`: a short summary, what `hameau status` prints |
| `GET /api/state` | any | | `HameauState` |
| `GET /api/events` | any | | Server-Sent Events: the state, pushed whole at each change |
| `GET /api/read?agent=&lines=&format=` | any | | `ReadResponse`: the agent's terminal screen |
| `GET /api/conversation?session=&limit=&rev=` | any | | `ConversationResponse`: the session's transcript, parsed |
| `GET /api/choices?agent=` | any | | `ChoicesResponse`: the numbered options on a blocked agent's screen |
| `POST /api/hook` | any | Claude Code hook JSON, at most 4 MiB | `{ "ok": true }` |
| `POST /api/declare` | any | JSON or form, at most 64 KiB | `DeclareResponse`, see [Declarations](declarations.md) |
| `POST /api/upload?name=` | any | the file's bytes, at most 25 MiB | `{ "path", "name" }`: where the file was kept, to mention it to an agent |
| `GET /api/upload/<path>` | any | | the file, with `content-security-policy: sandbox` |
| `POST /api/action` | any | JSON `Action`, at most 256 KiB | `ActionResponse` |
| `GET`, `HEAD` anything else not under `/api/` | open | | the Bureau's files |

`any` means socket, token or session. A body must be `application/json` where the table says JSON (else `415
needsJson`). A body over its limit gets `413`.

### `GET /api/health`

```bash
curl -s --unix-socket "$SOCK" http://localhost/api/health
# {"hameau":true,"protocol":"1.0","version":"0.6.0","http":true}
```

`protocol` is the version of this spec and of [Declarations](declarations.md). `http` says whether the Bureau
is served on the TCP port. It is open to anyone on the machine and says nothing private.

### `GET /api/status`

A summary for `hameau status` and for tools that check an install: versions, the Bureau's port (or `null` in
socket-only mode), the socket, herdr connected or not, the hooks, agents by status, linked team servers.

```bash
curl -s --unix-socket "$SOCK" http://localhost/api/status
# {"hameau":true,"protocol":"1.0","version":"0.6.0","http":true,"port":7420,"socket":"/Users/lou/.config/hameau/hameau.sock",
#  "herdr":{"connected":false,"version":null},"hooks":{"installed":true,"outdated":false,"lastEventAt":1767225600000},
#  "agents":{"total":3,"working":1,"blocked":1,"done":0,"idle":1,"readOnly":3},"servers":[]}
hameau status          # the same, for people
hameau status --json   # the same JSON; exit code 1 and {"hameau":false} when the daemon does not answer
```

### The state

`GET /api/state` returns the whole `HameauState`. `GET /api/events` streams it:

```
event: state
data: {"protocol":"1.0","connected":true,"agents":[…],…}

: ping
```

The first event is the current state, then a new `state` event comes with the whole state at each change.
Comment lines (`: ping`) keep the connection alive every 25 seconds. A client that stops reading (more than
4 MiB behind) is disconnected and should reconnect. When the local token is rotated, every stream is closed.

```bash
curl -sN --unix-socket "$SOCK" http://localhost/api/events
```

The main parts of the state:

| Field | Meaning |
|---|---|
| `protocol` | This spec's version |
| `connected`, `error`, `host` | The terminal host (herdr) is reachable, or why not. Without a host, sessions still show, read-only, from their hooks |
| `agents[]` | Every session the daemon sees. See below |
| `board[]` | Missions not finished yet (declared ones first), for an orchestrator's whiteboard |
| `hooks` | Claude Code hooks installed, last event received, an outdated script |
| `village` | Team servers this machine publishes to, a link in progress (`pending`: the code to enter) and its error |
| `account` | The account on the linked team server, as it describes it (all `null` when not linked) |
| `brand`, `lang`, `home`, `uploadsDir` | The name on the signs, the interface language, the home folder, where uploads go |

An agent (`HameauState.agents[]`):

| Field | Meaning |
|---|---|
| `id` | Stable while it lives: `herdr:<pane>` or `session:<session id>`. **Use it in actions** |
| `source` | `herdr` (a terminal Hameau drives) or `hooks` (seen by its hooks only, read-only) |
| `sessionId` | The Claude Code session id, when known |
| `first`, `name`, `subtitle` | The first name Hameau gave it, the mission title or its own name, its terminal title |
| `status` | `idle`, `working`, `blocked` (waits for a permission or a choice), `done` (finished its turn), `unknown` |
| `wait` | Why and since when it waits for a human: `permission`, `decision`, `review`; `null` otherwise. A piloted session never waits |
| `pinned`, `team`, `control`, `managerId`, `mission` | From the [declarations](declarations.md) or a missions board |
| `caps` | What can be done with it: `prompt`, `keys`, `terminal`, `focus`. **Check before acting** |
| `readOnly`, `readOnlyCode` | Why it can't be driven (`host`: started outside a terminal host Hameau drives) |
| `meta` | Its last message, what it is doing (`doing`: "Bash · Run the tests"), its context fill |
| `interns[]` | Its subagents at work, and those just done |
| `cwd`, `group`, `place` | Its folder, its group (a herdr space, a project), where it is in its host |
| `ticket`, `tickets` | Ticket keys read from its git branch ("DEMO-137") |

### `POST /api/hook`

The body is the JSON Claude Code gives a hook command on stdin, unchanged. The daemon understands
`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PreCompact`,
`SubagentStop`, `PermissionRequest`, `Notification`, `Stop`, `StopFailure` and `SessionEnd`, and ignores the
others. Optional headers:

| Header | Meaning |
|---|---|
| `x-hameau-agent` | The id Hameau gave when it hired the session (`HAMEAU_AGENT_ID`), to match it with its terminal |
| `x-hameau-pane` | The terminal host's pane (`HERDR_PANE_ID`) |
| `x-hameau-pid` | Claude Code's process id |
| `x-hameau-at` | When the event happened, in nanoseconds: events sent in parallel are put back in order |
| `x-hameau-role`, `-team`, `-control`, `-manager`, `-mission` | [Declarations](declarations.md#1-the-environment-at-launch) from the environment |

`hooks/hameau-hook.sh` is the reference sender: it never blocks Claude Code (2 s cap, in the background, always
exits 0) and only ever uses the socket.

## Actions

`POST /api/action` takes one `Action` as JSON and answers `{ "ok": true, "result": … }`. After an action, the
new state comes on `/api/events`. An action on an agent needs the matching capability in `agent.caps`, else
`400 readOnly`. An unknown agent gets `400 unknownAgent`.

### Acting on an agent

These are the actions a cockpit needs.

| Action | Body | Needs | Result |
|---|---|---|---|
| **Reply** to an agent | `{ "action": "prompt", "agent": "<id>", "text": "…" }` | `caps.prompt` | |
| **Interrupt** it | `{ "action": "keys", "agent": "<id>", "keys": ["esc"] }` | `caps.keys` | |
| **Pick an option** it offers | `{ "action": "keys", "agent": "<id>", "keys": ["2"] }` (a `key` from `GET /api/choices`) | `caps.keys` | |
| **Open its terminal** (bring it to the front) | `{ "action": "focus", "agent": "<id>" }` | `caps.focus` | |
| **Hire**: start a new Claude Code session | `{ "action": "hire", "cwd": "~/dev/project", "name": "fixer", "prompt": "…" }` | a terminal host | `{ "id": "<agent id>" }` |
| Rename it (Hameau's first name) | `{ "action": "set_name", "key": "<agent.nameKey>", "name": "Lou" }` | | |
| Mark a finished agent as seen | `{ "action": "mark_seen", "agent": "<id>" }` | | `{ "ok": <bool> }` |

Key names are the terminal host's (`esc`, `enter`, a digit). For `hire`, `cwd` must be an existing folder (`~`
allowed), `name` keeps letters, digits, spaces, `_`, `.` and `-` (at most 32 characters), and `prompt` is the
first message, sent once Claude Code is up. Without a reachable terminal host, `hire` fails with `502`.

```bash
# Reply to the first agent that waits for a human
AGENT=$(curl -s --unix-socket "$SOCK" http://localhost/api/state | jq -r '[.agents[] | select(.wait != null and .caps.prompt)][0].id')
curl -s --unix-socket "$SOCK" -X POST http://localhost/api/action -H 'content-type: application/json' \
  -d "{\"action\":\"prompt\",\"agent\":\"$AGENT\",\"text\":\"Yes, go ahead.\"}"
```

### Settings

| Action | Body | Result |
|---|---|---|
| Install or remove the hooks | `{ "action": "hooks", "install": true }` | `{ "installed", "backup" }` or `{ "installed": false, "removed" }` |
| Link to a team server | `{ "action": "village_login", "url": "https://…", "name": "…", "scope": { "include": ["~/dev"], "exclude": [] } }` | `{ "code", "uri" }`, see [Publication](publication.md#linking-a-machine) |
| Unlink | `{ "action": "village_logout", "link": "<id>" }` | |
| Folders a server may see | `{ "action": "village_scope", "link": "<id>", "scope": {…} }` | `{ "scope" }` |
| Rename the building there | `{ "action": "village_rename", "link": "<id>", "name": "…" }` | `{ "name" }` |
| Ticket keys, waits and consumption to that server | `{ "action": "village_direct", "link": "<id>", "direct": true }` | `{ "direct" }` |
| End every browser session (new token) | `{ "action": "rotate_token" }` | |
| Name on the signs | `{ "action": "set_brand", "name": "…" }` | `{ "brand" }` |
| Interface language, every window | `{ "action": "set_lang", "lang": "en" }` | `{ "lang" }` |

`village_login` requires `url`: the daemon knows no server by default (`400 serverUrlMissing`). Only `https://`
is accepted, or `http://` on `localhost`, `127.0.0.1` or `[::1]` (`400 insecureVillage`). At least one folder
is required in `scope.include` (`400 scopeEmpty`).

## Errors

Every error is JSON (`ErrorResponse`):

```json
{ "error": "Lou est en lecture seule (session lancée hors d'un hôte que Hameau pilote)", "code": "readOnly", "params": { "first": "Lou" } }
```

`error` is a message for people (in French in version 1.0). **Clients rely on `code`**, which is stable, and on
`params` to word their own message. The status codes:

| Status | When |
|---|---|
| `400` | Invalid request or action (`code` says which) |
| `401` | Missing or refused proof (`unauthorized`, `tokenInvalid`, `sessionInvalid`, `codeInvalid`) |
| `403` | Refused `Host` or `Origin` (`forbiddenHost`, `forbiddenOrigin`) |
| `404` | Unknown route, no transcript (`noTranscript`), or the Bureau in socket-only mode (`httpOff`) |
| `405` | `OPTIONS` (no CORS) |
| `413` | Body over its limit |
| `415` | JSON expected (`needsJson`) |
| `502` | The terminal host failed |

## Contract for a native client

A desktop app that shows the Bureau in a web view, or a native cockpit, should:

1. talk to the daemon over the socket only, never with the token over TCP;
2. to open the Bureau, call `POST /api/open` over the socket and load the returned `url` (it carries a
   one-time code in its fragment, never in a log);
3. read `GET /api/health` first and check that `protocol` starts with the major version it was written for;
4. follow `/api/events` rather than polling `/api/state`.
