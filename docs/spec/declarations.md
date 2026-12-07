# Declarations, version 1.0

A declaration is how a session, or the tool that launched it, tells the daemon what the session is, instead of
letting Hameau guess. An orchestrator says "I am the orchestrator of team `acme`". A session it starts says "I am
piloted by that orchestrator, my mission is `Recette 1.1`". This is the part of the protocol most useful to
third-party orchestrators, and the smallest one.

Schemas: [`DeclareRequest`](schema/DeclareRequest.schema.json), [`DeclareResponse`](schema/DeclareResponse.schema.json).

## What can be declared

| Key | Values | Meaning |
|---|---|---|
| `role` | `orchestrator` or `agent` | An orchestrator is pinned at the top and sits in the HQ |
| `team` | text, at most 40 characters | A team is one orchestrator and the sessions it pilots or watches |
| `control` | `piloted`, `observed` or `free` | How the orchestrator relates to this session. A piloted session never "waits for a human": its orchestrator answers |
| `manager` | a session id | The session that pilots or watches this one |
| `title` | text, at most 120 characters | The mission's title, shown instead of the session's own name |
| `status` | text, at most 120 characters | The mission's status, as the orchestrator words it ("en recette", "blocked on review") |
| `link` | `http://` or `https://` URL, at most 300 characters | A link to the mission (ticket, pull request) |
| `fields` | up to 12 `key: value` pairs (key at most 40, value at most 200 characters) | Extra facts shown with the mission, in order |

Rules the daemon applies, which a client can rely on:

- Every key is optional. **An empty string clears** that key; a missing key leaves it as it was.
- **Unknown keys and invalid values are ignored**, never an error (a newer orchestrator never breaks an older
  daemon). Values are cleaned: control characters become spaces, runs of spaces become one, then they are cut to
  their limit.
- French spellings are accepted for `role` (`orchestrateur`) and `control` (`pilotée`, `observée`, `autonome`).
- A session can't be its own manager.
- **Declarations win** over anything Hameau would infer (a missions board, a guess from the terminal).
- They are kept on the machine (`declarations.json`, mode 0600) for 7 days after the last change. They never
  leave the machine as they are: the publication carries no title, status, link or field, and the team only as
  an opaque id (see [Publication](publication.md)).

## Three ways in

### 1. The environment, at launch

When the tool that starts a Claude Code session sets these variables, the hook script sends them with every
event of that session:

| Variable | Key |
|---|---|
| `HAMEAU_ROLE` | `role` |
| `HAMEAU_TEAM` | `team` |
| `HAMEAU_CONTROL` | `control` |
| `HAMEAU_MANAGER` | `manager` |
| `HAMEAU_MISSION` | `title` |

```bash
HAMEAU_ROLE=orchestrator HAMEAU_TEAM=acme claude
HAMEAU_TEAM=acme HAMEAU_CONTROL=piloted HAMEAU_MANAGER="$ORCHESTRATOR_SESSION_ID" HAMEAU_MISSION="Recette 1.1" claude
```

On the wire, the hook adds them as headers of `POST /api/hook` (see [Local API](local-api.md#post-apihook)):
`x-hameau-role`, `x-hameau-team`, `x-hameau-control`, `x-hameau-manager`, `x-hameau-mission`, UTF-8 bytes with
line breaks removed.

### 2. The `hameau` command, from inside a session

Claude Code gives every session `CLAUDE_CODE_SESSION_ID`, so a session (or a tool it runs) can declare itself:

```bash
hameau mission --title "Recette 1.1" --status "en recette" --link https://tickets.example/DEMO-137 --field "Branche=feat/x"
hameau mission --team acme --control piloted --manager <orchestrator session id>
hameau mission --role orchestrator --team acme
hameau mission clear          # forget the mission
hameau forget                 # forget everything this session declared
hameau whoami                 # print this session's id
```

`--session <id>` declares for another session (an orchestrator declaring for the sessions it starts). Values
never appear on a command line: the command sends them on stdin.

### 3. `POST /api/declare`, for any program

The same thing over the daemon's socket, as JSON or as a form. In a form, `field` repeats as `Key=Value`, and
`clear_mission` or `forget` are `1`.

```bash
SOCK="${HAMEAU_SOCKET:-${HAMEAU_HOME:-$HOME/.config/hameau}/hameau.sock}"
curl -s --unix-socket "$SOCK" -X POST http://localhost/api/declare \
  -H 'content-type: application/json' \
  -d '{"session":"'"$CLAUDE_CODE_SESSION_ID"'","title":"Recette 1.1","team":"acme","control":"piloted","fields":{"Branche":"feat/x"}}'
# {"ok":true,"changed":true}
```

| Field | Notes |
|---|---|
| `session` | **Required.** The Claude Code session id, 8 to 64 hexadecimal digits and dashes. Missing or invalid: `400` |
| `role`, `team`, `control`, `manager`, `title`, `status`, `link`, `fields` | As above |
| `clear_mission` | `true` (or `"1"`): forget the mission (title, status, link, fields) |
| `forget` | `true` (or `"1"`): forget everything this session declared |

The answer is `{"ok": true, "changed": <bool>}`. When something changed, every client gets the new state on
`/api/events`.

## How a declaration shows

In the state (`HameauState.agents[]`, see [Local API](local-api.md#the-state)), a declared session has:

- `pinned: true` when its role is `orchestrator`;
- `team` and `control` as declared;
- `managerId`, the agent id of its manager when the daemon sees that session. A session with a team but no
  manager is given the team's orchestrator;
- `mission`: `title`, then `fields` as `[key, value]` pairs in order. The declared status comes as `Statut`
  (or the board's own status column), the declared fields follow, and the link comes last as `Lien`.

## Compatibility notes

- The keys follow the vocabulary of Claude Code's own hooks (session id, cwd). An OpenTelemetry GenAI mapping
  (`gen_ai.agent.*`) is planned as a minor version.
- Version 1.0 has no `hameau mission --json`: tools that need a stable machine interface use `POST /api/declare`.
