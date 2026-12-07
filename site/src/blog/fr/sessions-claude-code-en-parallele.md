---
title: "Faire tourner plusieurs sessions Claude Code en parallèle, sans s'y perdre"
description: "Worktrees, sessions nommées, notifications quand un agent attend ta réponse : la méthode pour faire travailler 3, 5 ou 10 sessions Claude Code en même temps."
date: 2026-12-05
slug: sessions-claude-code-en-parallele
translation: parallel-claude-code-sessions
draft: false
---

Une session Claude Code qui lance les tests, une autre qui refactore l'authentification, une troisième qui rédige la doc : une fois qu'on y a goûté, difficile de revenir à une seule. Mais à partir de trois ou quatre sessions, deux problèmes arrivent vite : elles se marchent sur les pieds dans le même dépôt, et on ne sait plus laquelle attend une réponse.

Voici la méthode qu'on applique au quotidien, avec les outils que Claude Code fournit déjà.

## 1. Une session, un worktree

Deux sessions qui modifient les mêmes fichiers dans le même dossier, c'est l'assurance de conflits. La parade : donner à chaque session son propre *worktree* git, c'est-à-dire une copie de travail séparée, sur sa propre branche, qui partage l'historique du dépôt.

Claude Code sait le faire tout seul :

```bash
claude --worktree feature-auth
```

La session démarre dans `.claude/worktrees/feature-auth/`, sur une nouvelle branche `worktree-feature-auth`. Dans un deuxième terminal, `claude --worktree fix-paiement` ouvre une deuxième session complètement isolée. Sans nom (`claude -w`), Claude en invente un.

Deux détails qui évitent des surprises :

- ajoute `.claude/worktrees/` à ton `.gitignore` ;
- les fichiers ignorés par git (un `.env`, par exemple) ne sont pas recopiés dans les worktrees. Liste ceux dont tu as besoin dans un fichier `.worktreeinclude` à la racine du dépôt.

Tu préfères garder la main ? La version manuelle marche aussi :

```bash
git worktree add ../projet-feature-a -b feature-a
cd ../projet-feature-a && claude
```

## 2. Nommer ses sessions pour les retrouver

« Laquelle était sur le bug de paiement, déjà ? » Donne un nom à chaque session dès le départ :

```bash
claude -n refacto-auth
```

ou, en cours de route, `/rename refacto-auth`. Pour revenir à une session plus tard :

- `claude --continue` rouvre la dernière session du dossier courant ;
- `claude --resume` ouvre la liste des sessions, et `claude --resume refacto-auth` va directement à celle-là.

## 3. Savoir qui attend ta réponse

C'est le vrai point de friction : une session reste bloquée vingt minutes sur une demande d'autorisation pendant que tu regardais ailleurs.

**Les notifications intégrées.** Dans `/config`, l'option « Local notifications » (`preferredNotifChannel`) choisit comment Claude Code te prévient : cloche du terminal, notifications iTerm2, Kitty ou Ghostty. Commence par là.

**Un hook `Notification`.** Pour aller plus loin, Claude Code déclenche un événement `Notification` quand il a besoin de toi : quand une demande d'autorisation attend depuis quelques secondes, ou quand il a fini de répondre et que tu n'as rien tapé depuis environ une minute. Tu peux y brancher la commande de ton choix. Par exemple, une notification macOS, dans `~/.claude/settings.json` :

```json
{
  "hooks": {
    "Notification": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "osascript -e 'display notification \"Une session Claude Code attend ta réponse\" with title \"Claude Code\"'"
          }
        ]
      }
    ]
  }
}
```

On détaille tout le fonctionnement des hooks dans [un article dédié](/blog/hooks-claude-code-expliques).

## 4. Les sessions en arrière-plan

Toutes les sessions n'ont pas besoin d'un terminal ouvert. `claude --bg` lance une session en arrière-plan, `claude agents` liste celles qui tournent, et la vue « agents » de Claude Code permet de les suivre depuis un seul écran. Pratique pour les tâches longues et peu bavardes : une migration, une batterie de tests, un audit de dépendances.

## 5. Quelques règles qui changent tout

- **Une tâche par session**, avec un objectif clair et vérifiable (« les tests e2e passent »), plutôt qu'une session fourre-tout.
- **Commence à trois.** Au-delà, c'est ta capacité de relecture qui devient le goulot, pas Claude.
- **Relis par lots.** Plutôt que de répondre à chaque session au fil de l'eau, fais un tour de toutes les sessions toutes les 15 ou 20 minutes.
- **Un orchestrateur pour les gros chantiers.** Une session qui découpe le travail et pilote les autres évite de jouer toi-même au chef de projet. Les sous-agents de Claude Code (définis dans `.claude/agents/`) sont faits pour ça.

## Et pour tout voir d'un coup d'œil

C'est exactement le problème qui nous a fait construire [Hameau](/) : chaque session Claude Code devient un habitant d'un petit village en 3D. Sa fenêtre s'allume quand il travaille, il te fait signe quand il attend ta réponse, et l'orchestrateur occupe le bâtiment principal avec les sessions qu'il pilote. Le tout repose sur les hooks dont on vient de parler.

---

Sources : documentation officielle de Claude Code, pages [worktrees](https://code.claude.com/docs/en/worktrees), [sessions](https://code.claude.com/docs/en/sessions), [hooks](https://code.claude.com/docs/en/hooks), [notifications du terminal](https://code.claude.com/docs/en/terminal-config) et [agent view](https://code.claude.com/docs/en/agent-view).
