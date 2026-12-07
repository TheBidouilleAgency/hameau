---
title: "Savoir quand Claude Code attend ta réponse : notifications sur le bureau et le téléphone"
description: "Notifications intégrées, hook Notification, hook Stop, push sur ton téléphone : comment être prévenu quand Claude Code a besoin de toi, avec des scripts prêts à copier."
date: 2026-12-07
slug: savoir-quand-claude-code-attend-ta-reponse
translation: know-when-claude-code-is-waiting-for-you
draft: false
---

Tu lances une tâche longue, tu passes sur autre chose, et dix minutes plus tard tu retrouves Claude Code arrêté sur une demande d'autorisation depuis le début. Rien ne t'a prévenu. Avec plusieurs sessions en parallèle, c'est pire : laquelle attend ?

Claude Code a de quoi t'éviter ça, en trois étages : les notifications intégrées, le hook `Notification` (et son cousin `Stop`), puis le téléphone. Voici comment les régler, avec des exemples copiables.

## 1. Les notifications intégrées

Quand Claude termine une tâche ou s'arrête sur une demande d'autorisation, et que tu sembles loin du terminal, Claude Code émet une notification. Ce qu'elle devient dépend de ton terminal :

- **Ghostty, Kitty, iTerm2** : une notification de bureau (pour iTerm2, elle n'apparaît qu'après avoir activé ses alertes : *Settings → Profiles → Terminal → Notification Center Alerts*, puis « Send escape sequence-generated alerts » dans « Filter Alerts ») ;
- **Terminal.app** : une cloche silencieuse, seulement si le « Audible bell » du profil est désactivé ;
- **les autres terminaux** : rien.

Le réglage qui décide de tout s'appelle `preferredNotifChannel` (dans `/config`, il apparaît sous le nom **Local notifications**). Ses valeurs : `"auto"` (par défaut), `"terminal_bell"`, `"iterm2"`, `"iterm2_with_bell"`, `"kitty"`, `"ghostty"` et `"notifications_disabled"`. Pour une cloche dans n'importe quel terminal :

```json
{
  "preferredNotifChannel": "terminal_bell"
}
```

À mettre dans `~/.claude/settings.json`. Dans Terminal.app, active aussi *Settings → Profiles → Advanced → Audible bell* pour l'entendre.

Deux pièges. Dans **tmux**, les notifications n'atteignent pas le terminal de l'extérieur : ajoute `set -g allow-passthrough on` à `~/.tmux.conf` (tmux 3.3 ou plus récent). Et la notification ne part que si tu n'as pas tapé depuis environ six secondes : pas de bruit quand tu es devant l'écran.

## 2. Le hook `Notification`

Si les notifications intégrées ne te suffisent pas (Warp, le terminal de VS Code, ou simplement l'envie d'un vrai message sur le bureau), branche un hook. L'événement `Notification` se déclenche chaque fois que Claude Code te notifie, **même si tu as coupé les notifications intégrées** : le hook s'exécute en plus, pas à la place.

Sur macOS, le minimum, dans `~/.claude/settings.json` :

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

Si rien n'apparaît : `osascript` passe par l'application Script Editor, qui doit avoir le droit d'afficher des notifications, et macOS ne te le demandera pas. Lance une fois `osascript -e 'display notification "test"'` dans le Terminal, puis active **Script Editor** dans *Réglages Système → Notifications*. Sur Linux, la commande équivalente est `notify-send 'Claude Code' 'Claude Code needs your attention'` (paquet `libnotify-bin` sur Debian et Ubuntu).

Pour juste un son :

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

### Filtrer par type de notification

`Notification` n'est pas une seule alerte : le *matcher* choisit le type. Les deux qui comptent pour savoir quand Claude attend :

| Matcher | Quand |
|---|---|
| `permission_prompt` | Claude te demande d'approuver un outil, et la demande attend depuis environ six secondes |
| `idle_prompt` | Claude a fini de répondre il y a environ 60 secondes et tu n'as rien tapé depuis |

Il en existe d'autres (`auth_success`, `elicitation_dialog`, `agent_needs_input`, `agent_completed`…) ; la liste complète est dans la référence des hooks. Plusieurs types se combinent avec `|` : `"permission_prompt|idle_prompt"`.

Ce que reçoit ton script sur son entrée standard, c'est un objet JSON, avec entre autres `hook_event_name`, `cwd`, `session_id`, `message` (le texte de la notification), `title` (facultatif) et `notification_type` :

```json
{
  "session_id": "abc123",
  "cwd": "/Users/…",
  "hook_event_name": "Notification",
  "message": "Claude needs your permission",
  "notification_type": "permission_prompt"
}
```

## 3. Le hook `Stop`, pour savoir quand c'est fini

`Notification` te prévient quand Claude **te** demande quelque chose. Pour savoir qu'il a simplement **fini**, il y a `Stop` : il s'exécute quand l'agent principal a terminé sa réponse (pas si tu l'as interrompu toi-même). Son entrée contient `last_assistant_message`, le texte de la dernière réponse, bien pratique pour l'afficher dans la notification.

Contrairement à `Notification`, `Stop` peut bloquer : un script qui sort avec le code 2 empêche Claude de s'arrêter. Pour une notification, ton script doit donc toujours finir par `exit 0`.

Attention au volume : `Stop` part à la fin de **chaque** réponse, pas seulement des longues tâches. Dans une session où tu échanges vite, ça fait beaucoup de bruit ; garde-le pour les sessions où tu lances un gros chantier, ou préfère `idle_prompt`.

## 4. Un script unique, avec le nom du projet

Plus utile qu'un message générique : savoir **quelle** session t'appelle. Voici un script pour macOS qui sert les deux événements et affiche le nom du dossier. Enregistre-le dans `~/.claude/hooks/notifie.sh` et rends-le exécutable avec `chmod +x ~/.claude/hooks/notifie.sh` :

```bash
#!/bin/bash
# Notification macOS pour Claude Code (événements Notification et Stop)
entree=$(cat)
evenement=$(jq -r '.hook_event_name // ""' <<<"$entree")
projet=$(basename "$(jq -r '.cwd // "."' <<<"$entree")")

case "$evenement" in
  Notification)
    message=$(jq -r '.message // "Claude Code a besoin de toi"' <<<"$entree")
    ;;
  Stop)
    message=$(jq -r '.last_assistant_message // "Claude a fini"' <<<"$entree" | head -c 140)
    ;;
  *)
    exit 0
    ;;
esac

osascript \
  -e 'on run argv' \
  -e 'display notification (item 1 of argv) with title (item 2 of argv)' \
  -e 'end run' \
  "$message" "Claude Code · $projet"
exit 0
```

Le message passe en argument à AppleScript plutôt que collé dans la commande : des guillemets ou des apostrophes dans la réponse de Claude ne cassent rien (et ne s'exécutent pas). Le script a besoin de `jq` (`brew install jq` s'il manque).

Et la configuration qui l'appelle :

```json
{
  "hooks": {
    "Notification": [
      {
        "matcher": "permission_prompt|idle_prompt",
        "hooks": [{ "type": "command", "command": "~/.claude/hooks/notifie.sh" }]
      }
    ],
    "Stop": [
      {
        "hooks": [{ "type": "command", "command": "~/.claude/hooks/notifie.sh" }]
      }
    ]
  }
}
```

Si ton fichier a déjà une clé `hooks`, ajoute `Notification` et `Stop` à côté des événements existants plutôt que de la remplacer. La commande `/hooks`, dans Claude Code, liste les hooks actifs, et `claude --debug` aide à voir pourquoi l'un d'eux ne part pas.

## 5. Sur ton téléphone

Deux façons de recevoir l'alerte quand tu es loin de ton bureau.

### Le push de Claude Code (Remote Control)

Quand le Remote Control est actif, Claude Code peut envoyer des notifications push à l'application mobile Claude. C'est la voie officielle :

1. installe l'application Claude sur ton téléphone (iOS ou Android) et connecte-toi avec le même compte que Claude Code ;
2. autorise les notifications quand le système le demande ;
3. dans Claude Code, lance `/config` et active **Push when Claude decides** (Claude envoie un push quand il le juge utile, par exemple en fin de tâche longue), **Push when actions required** (demandes d'autorisation et questions), ou les deux ;
4. connecte le Remote Control : `/remote-control` dans une session, ou `claude remote-control` en mode serveur. Pour qu'il se connecte tout seul à chaque session, active **Enable Remote Control for all sessions** dans `/config`.

Les deux réglages ont leur équivalent dans `settings.json` : `agentPushNotifEnabled` et `inputNeededNotifEnabled`. Tu peux aussi demander un push dans ton message : « préviens-moi quand les tests sont finis ». Limites à connaître : le Remote Control demande un abonnement claude.ai (Pro, Max, Ultra, Team ou Enterprise ; pas de clé d'API), le processus `claude` doit rester ouvert sur ta machine, et il n'y a pas d'autre réglage fin que ces deux interrupteurs. Tant que tu tapes dans le terminal, aucun push n'est envoyé.

### Un hook qui pousse vers ntfy

Si tu préfères ne pas dépendre du Remote Control, un hook peut appeler n'importe quel service. [ntfy](https://ntfy.sh) en est un très simple : tu installes son application, tu t'abonnes à un nom de sujet, et un `curl` suffit à envoyer. Le sujet joue le rôle de mot de passe, choisis donc un nom impossible à deviner.

```bash
#!/bin/bash
# ~/.claude/hooks/ntfy.sh : envoie la notification sur ton téléphone via ntfy
sujet="${NTFY_TOPIC:?définis NTFY_TOPIC}"
entree=$(cat)
projet=$(basename "$(jq -r '.cwd // "."' <<<"$entree")")
message=$(jq -r '.message // "Claude Code a besoin de toi"' <<<"$entree")
curl -s -H "Title: Claude Code · $projet" -d "$message" "https://ntfy.sh/$sujet" >/dev/null
exit 0
```

Branche-le sur `Notification` comme le script précédent, avec la variable d'environnement `NTFY_TOPIC` définie dans ton shell. Garde en tête que le texte de la notification transite par un service tiers : n'y mets pas de secrets.

## Et quand on a plusieurs sessions ?

Les notifications règlent la question « est-ce que Claude m'attend ? ». Elles règlent moins bien « *lequel* d'entre eux ? » quand cinq sessions tournent : cinq alertes identiques, et il faut aller ouvrir chaque terminal pour retrouver celle qui bloque.

C'est ce qu'on a voulu résoudre avec [Hameau](/?ref=blog-savoir-quand-claude-code-attend-ta-reponse) : le même mécanisme de hooks, mais au lieu d'une alerte par événement, un village en 3D où chaque session est un habitant. Celui qui attend ta réponse te fait signe, et tu vois d'un coup d'œil qui travaille, qui a fini et qui est bloqué. Les notifications ci-dessus restent utiles pour quand tu n'es pas devant l'écran ; le village sert quand tu y es. Hameau est libre (Apache-2.0) et tourne entièrement sur ta machine : [trois commandes pour l'installer](/#installer).

---

Sources : documentation officielle de Claude Code, [référence des hooks (Notification, Stop)](https://code.claude.com/docs/en/hooks), [guide des hooks](https://code.claude.com/docs/en/hooks-guide), [configuration du terminal](https://code.claude.com/docs/en/terminal-config), [référence des réglages (`preferredNotifChannel`, `agentPushNotifEnabled`, `inputNeededNotifEnabled`)](https://code.claude.com/docs/en/settings-reference) et [Remote Control](https://code.claude.com/docs/en/remote-control). Pour ntfy : [documentation de publication](https://docs.ntfy.sh/publish/).
