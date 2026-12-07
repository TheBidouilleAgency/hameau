---
title: "Claude Code notifications: how to know when it's waiting for you, on desktop and phone"
description: "Built-in notifications, the Notification and Stop hooks, push to your phone: how to get a Claude Code notification when it needs you, with copy-paste scripts."
date: 2026-12-07
slug: know-when-claude-code-is-waiting-for-you
translation: savoir-quand-claude-code-attend-ta-reponse
draft: false
---

You start a long task, switch to something else, and ten minutes later you find Claude Code sitting on a permission prompt it reached at minute one. Nothing told you. Run several sessions in parallel and it gets worse: which one is waiting?

Claude Code gives you three layers to fix that: the built-in notifications, the `Notification` hook (and its cousin `Stop`), and push to your phone. Here is how to set each one up, with examples you can copy.

## 1. The built-in notifications

When Claude finishes a task or stops on a permission prompt, and you appear to be away from the terminal, Claude Code raises a notification. What you actually see depends on your terminal:

- **Ghostty, Kitty, iTerm2**: a desktop notification (iTerm2 only shows it once you enable its alerts: *Settings → Profiles → Terminal → Notification Center Alerts*, then "Send escape sequence-generated alerts" under "Filter Alerts");
- **Terminal.app**: a silent bell, and only if the profile's "Audible bell" is off;
- **any other terminal**: nothing.

One setting controls this: `preferredNotifChannel` (it shows up in `/config` as **Local notifications**). Its values are `"auto"` (the default), `"terminal_bell"`, `"iterm2"`, `"iterm2_with_bell"`, `"kitty"`, `"ghostty"` and `"notifications_disabled"`. To get a bell in any terminal:

```json
{
  "preferredNotifChannel": "terminal_bell"
}
```

Put it in `~/.claude/settings.json`. In Terminal.app, also turn on *Settings → Profiles → Advanced → Audible bell* so you can hear it.

Two gotchas. Inside **tmux**, notifications don't reach the outer terminal: add `set -g allow-passthrough on` to `~/.tmux.conf` (tmux 3.3 or newer). And the notification only fires after you haven't typed for about six seconds, so you won't get pinged while you're looking at the screen.

## 2. The `Notification` hook

If the built-in notifications aren't enough (Warp, the VS Code terminal, or you just want a real desktop message), add a hook. The `Notification` event fires every time Claude Code notifies you, **even if you turned the built-in notifications off**: the hook runs in addition, not instead.

On macOS, the bare minimum, in `~/.claude/settings.json`:

```json
{
  "hooks": {
    "Notification": [
      {
        "matcher": "",
        "hooks": [
          {
            "type": "command",
            "command": "osascript -e 'display notification \"Claude Code needs your attention\" with title \"Claude Code\"'"
          }
        ]
      }
    ]
  }
}
```

If nothing shows up: `osascript` goes through the Script Editor app, which needs permission to show notifications, and macOS won't ask you for it. Run `osascript -e 'display notification "test"'` once in Terminal, then turn on **Script Editor** in *System Settings → Notifications*. On Linux the equivalent is `notify-send 'Claude Code' 'Claude Code needs your attention'` (the `libnotify-bin` package on Debian and Ubuntu).

For just a sound:

```json
{
  "hooks": {
    "Notification": [
      {
        "hooks": [{ "type": "command", "command": "afplay /System/Library/Sounds/Glass.aiff" }]
      }
    ]
  }
}
```

### Filter by notification type

`Notification` isn't a single alert: the *matcher* picks the type. The two that matter for knowing when Claude is waiting:

| Matcher | When |
|---|---|
| `permission_prompt` | Claude needs you to approve a tool use, and the prompt has waited about six seconds |
| `idle_prompt` | Claude finished responding about 60 seconds ago and you haven't typed since |

There are more (`auth_success`, `elicitation_dialog`, `agent_needs_input`, `agent_completed`…); the full list is in the hooks reference. You can combine types with `|`: `"permission_prompt|idle_prompt"`.

Your script gets a JSON object on standard input, including `hook_event_name`, `cwd`, `session_id`, `message` (the notification text), an optional `title`, and `notification_type`:

```json
{
  "session_id": "abc123",
  "cwd": "/Users/…",
  "hook_event_name": "Notification",
  "message": "Claude needs your permission",
  "notification_type": "permission_prompt"
}
```

## 3. The `Stop` hook, to know when it's done

`Notification` tells you when Claude is asking **you** for something. To know it has simply **finished**, there's `Stop`: it runs when the main agent has finished responding (not when you interrupted it yourself). Its input includes `last_assistant_message`, the text of the final reply, handy for putting in the notification.

Unlike `Notification`, `Stop` can block: a script that exits with code 2 keeps Claude from stopping. For a notification, always end your script with `exit 0`.

Mind the volume: `Stop` fires at the end of **every** response, not only long tasks. In a session where you go back and forth quickly, that's a lot of noise. Keep it for sessions where you kicked off a big job, or use `idle_prompt` instead.

## 4. One script, with the project name

More useful than a generic message is knowing **which** session is calling. Here is a macOS script that handles both events and shows the folder name. Save it as `~/.claude/hooks/notify.sh` and make it executable with `chmod +x ~/.claude/hooks/notify.sh`:

```bash
#!/bin/bash
# macOS notification for Claude Code (Notification and Stop events)
input=$(cat)
event=$(jq -r '.hook_event_name // ""' <<<"$input")
project=$(basename "$(jq -r '.cwd // "."' <<<"$input")")

case "$event" in
  Notification)
    message=$(jq -r '.message // "Claude Code needs you"' <<<"$input")
    ;;
  Stop)
    message=$(jq -r '.last_assistant_message // "Claude is done"' <<<"$input" | head -c 140)
    ;;
  *)
    exit 0
    ;;
esac

osascript \
  -e 'on run argv' \
  -e 'display notification (item 1 of argv) with title (item 2 of argv)' \
  -e 'end run' \
  "$message" "Claude Code · $project"
exit 0
```

The message is passed to AppleScript as an argument instead of being pasted into the command, so quotes or apostrophes in Claude's reply can't break anything (or run). The script needs `jq` (`brew install jq` if it's missing).

And the configuration that calls it:

```json
{
  "hooks": {
    "Notification": [
      {
        "matcher": "permission_prompt|idle_prompt",
        "hooks": [{ "type": "command", "command": "~/.claude/hooks/notify.sh" }]
      }
    ],
    "Stop": [
      {
        "hooks": [{ "type": "command", "command": "~/.claude/hooks/notify.sh" }]
      }
    ]
  }
}
```

If your file already has a `hooks` key, add `Notification` and `Stop` next to the existing events instead of replacing it. The `/hooks` command inside Claude Code lists active hooks, and `claude --debug` helps you see why one isn't firing.

## 5. On your phone

Two ways to get the alert when you're away from your desk.

### Claude Code's own push (Remote Control)

When Remote Control is active, Claude Code can send push notifications to the Claude mobile app. It's the official route:

1. install the Claude app on your phone (iOS or Android) and sign in with the same account as Claude Code;
2. allow notifications when the OS asks;
3. in Claude Code, run `/config` and turn on **Push when Claude decides** (Claude sends one when it judges it worthwhile, for instance at the end of a long task), **Push when actions required** (permission prompts and questions), or both;
4. connect Remote Control: `/remote-control` inside a session, or `claude remote-control` for server mode. To connect automatically in every session, turn on **Enable Remote Control for all sessions** in `/config`.

Both toggles have a `settings.json` equivalent: `agentPushNotifEnabled` and `inputNeededNotifEnabled`. You can also ask for a push in your prompt: "notify me when the tests finish". Limits to know: Remote Control needs a claude.ai subscription (Pro, Max, Ultra, Team or Enterprise; API keys aren't supported), the `claude` process has to stay running on your machine, and there's no finer control than those two switches. While you're typing in the terminal, no push is sent.

### A hook that pushes to ntfy

If you'd rather not depend on Remote Control, a hook can call any service. [ntfy](https://ntfy.sh) is a very simple one: install its app, subscribe to a topic name, and a single `curl` publishes to it. The topic acts as a password, so pick a name nobody can guess.

```bash
#!/bin/bash
# ~/.claude/hooks/ntfy.sh: sends the notification to your phone through ntfy
topic="${NTFY_TOPIC:?set NTFY_TOPIC}"
input=$(cat)
project=$(basename "$(jq -r '.cwd // "."' <<<"$input")")
message=$(jq -r '.message // "Claude Code needs you"' <<<"$input")
curl -s -H "Title: Claude Code · $project" -d "$message" "https://ntfy.sh/$topic" >/dev/null
exit 0
```

Wire it to `Notification` like the previous script, with `NTFY_TOPIC` set in your shell environment. Keep in mind the notification text goes through a third-party service: don't put secrets in it.

## And with several sessions?

Notifications answer "is Claude waiting for me?". They answer "*which one* is it?" much less well when five sessions are running: five identical alerts, and you have to open each terminal to find the one that's stuck.

That's the problem we set out to solve with [Hameau](/en/?ref=blog-know-when-claude-code-is-waiting-for-you): the same hooks mechanism, but instead of one alert per event, a 3D village where each session is a resident. The one waiting for your answer waves at you, and you can see at a glance who's working, who's done and who's blocked. The notifications above stay useful for when you're away from the screen; the village is for when you're at it. Hameau is open source (Apache-2.0) and runs entirely on your machine: [three commands to install it](/en/#install).

---

Sources: official Claude Code documentation, [hooks reference (Notification, Stop)](https://code.claude.com/docs/en/hooks), [hooks guide](https://code.claude.com/docs/en/hooks-guide), [terminal configuration](https://code.claude.com/docs/en/terminal-config), [settings reference (`preferredNotifChannel`, `agentPushNotifEnabled`, `inputNeededNotifEnabled`)](https://code.claude.com/docs/en/settings-reference) and [Remote Control](https://code.claude.com/docs/en/remote-control). For ntfy: [publishing documentation](https://docs.ntfy.sh/publish/).
