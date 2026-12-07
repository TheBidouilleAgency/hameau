---
title: "Les hooks Claude Code expliqués, avec des exemples prêts à copier"
description: "Ce que sont les hooks de Claude Code, où les configurer, ce qu'ils reçoivent et comment s'en servir pour être prévenu, protéger des fichiers ou suivre l'activité de tes agents."
date: 2026-12-05
slug: hooks-claude-code-expliques
translation: claude-code-hooks-explained
draft: false
---

Les hooks sont la fonctionnalité la plus sous-estimée de Claude Code. Ce sont des commandes que Claude Code exécute à des moments précis de sa vie : avant d'utiliser un outil, après, quand il a besoin de toi, quand il a fini de répondre… De quoi être prévenu, bloquer une action dangereuse ou brancher Claude Code sur tes propres outils.

## À quoi ça ressemble

Un hook se déclare dans un fichier de réglages, sous trois niveaux : l'**événement**, un **filtre** (*matcher*) et la **commande** à lancer.

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/verifie.sh" }
        ]
      }
    ]
  }
}
```

Ici, avant chaque commande shell (`Bash`) que Claude veut lancer, le script `verifie.sh` s'exécute. Sans *matcher* (ou avec `"*"`), le hook se déclenche à chaque fois.

## Où les mettre

- `~/.claude/settings.json` : pour tous tes projets ;
- `.claude/settings.json` : pour le projet, partagé avec l'équipe via git ;
- `.claude/settings.local.json` : pour le projet, mais rien que pour toi.

La commande `/hooks`, dans Claude Code, affiche tous les hooks actifs et leur provenance.

## Les événements les plus utiles

Claude Code en propose une trentaine. Ceux qu'on utilise le plus :

| Événement | Quand |
|---|---|
| `SessionStart` | une session démarre ou reprend |
| `UserPromptSubmit` | tu envoies un message, avant qu'il soit traité |
| `PreToolUse` | avant qu'un outil soit utilisé (et peut le bloquer) |
| `PostToolUse` | après qu'un outil a réussi |
| `Notification` | Claude Code a besoin de toi (autorisation, inactivité) |
| `Stop` | Claude a fini de répondre |
| `SubagentStart` / `SubagentStop` | un sous-agent démarre / termine |
| `PreCompact` | juste avant que le contexte soit compacté |
| `SessionEnd` | la session se termine |

## Ce que reçoit ton script

Chaque hook reçoit sur son entrée standard un objet JSON. On y trouve toujours l'identifiant de la session (`session_id`), le dossier de travail (`cwd`), le chemin de la transcription (`transcript_path`) et le nom de l'événement (`hook_event_name`). Puis des champs propres à l'événement : pour `PreToolUse`, le nom de l'outil (`tool_name`) et ses paramètres (`tool_input`) ; pour `Notification`, le message et son type.

La variable d'environnement `CLAUDE_PROJECT_DIR` donne la racine du projet : pratique pour pointer vers des scripts versionnés dans le dépôt.

## Ce que ton script répond

Le code de sortie compte :

- **0** : tout va bien, Claude continue ;
- **2** : erreur bloquante. L'action est arrêtée et ce que ton script écrit sur la sortie d'erreur est renvoyé à Claude comme raison (pour les événements qui peuvent bloquer, comme `PreToolUse`) ;
- **autre** : erreur non bloquante, Claude continue et signale le problème.

Pour des décisions plus fines, un script peut aussi répondre en JSON (autoriser, refuser ou demander confirmation pour un outil, par exemple).

## Trois exemples prêts à copier

### Être prévenu quand Claude attend

Une notification macOS dès qu'une session a besoin de toi, dans `~/.claude/settings.json` :

```json
{
  "hooks": {
    "Notification": [
      {
        "hooks": [
          { "type": "command", "command": "osascript -e 'display notification \"Claude Code attend ta réponse\" with title \"Claude Code\"'" }
        ]
      }
    ]
  }
}
```

### Interdire de toucher aux fichiers `.env`

Dans `.claude/settings.json`, sur les outils qui écrivent des fichiers :

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [{ "type": "command", "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/protege-env.sh" }]
      }
    ]
  }
}
```

Et le script `.claude/hooks/protege-env.sh` (à rendre exécutable avec `chmod +x`) :

```bash
#!/bin/bash
fichier=$(jq -r '.tool_input.file_path // empty')
if [[ "$fichier" == *.env* ]]; then
  echo "Les fichiers .env sont protégés : demande à l'humain." >&2
  exit 2
fi
exit 0
```

### Garder une trace de l'activité

Un journal de tout ce que font tes sessions, une ligne par outil utilisé :

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "hooks": [{ "type": "command", "command": "jq -c '{t: now, session: .session_id, outil: .tool_name}' >> ~/.claude/activite.jsonl" }]
      }
    ]
  }
}
```

C'est le même principe, en plus riche, qu'utilise [Hameau](/) : un petit service local reçoit les événements de tes sessions par les hooks, et les transforme en habitants d'un village en 3D, qui s'allument quand ils travaillent et te font signe quand ils attendent ta réponse.

## Attention à la sécurité

Un hook est une commande shell exécutée avec **tous tes droits d'utilisateur**. La documentation de Claude Code insiste : relis et teste chaque hook avant de l'ajouter, mets les variables entre guillemets, utilise des chemins absolus, et méfie-toi des hooks présents dans un dépôt que tu n'as pas écrit. En mode interactif, Claude Code ne les active qu'après que tu as fait confiance au dossier.

---

Sources : documentation officielle de Claude Code, [référence des hooks](https://code.claude.com/docs/en/hooks) et [guide des hooks](https://code.claude.com/docs/en/hooks-guide).
