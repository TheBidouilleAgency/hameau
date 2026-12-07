# Concepts

Les mots de Hameau : le démon, le Bureau, les sources, les agents et leurs statuts, les orchestrateurs et leurs équipes, les stagiaires, les prénoms, les missions. Lis cette page une fois, le reste de la doc s'en sert partout.

## Le démon

Le démon est un petit serveur Node (`server/`) qui tourne sur ta machine, en service launchd ou par `npm start`. Il reçoit les événements des hooks, lit les transcripts de Claude Code, parle à herdr s'il est là, et tient l'état de tous les agents.

Il écoute à deux endroits :

- un **socket Unix**, `~/.config/hameau/hameau.sock` (`HAMEAU_SOCKET`), pour le hook, la commande `hameau`, `npm run open`, une app native et tes scripts. Seul ton compte peut s'y connecter : c'est la preuve, aucun jeton n'y circule ;
- **`127.0.0.1:7420`** (`HAMEAU_PORT`), et `[::1]` sur le même port quand c'est possible, pour le Bureau dans le navigateur.

Les deux servent la même [API locale](../spec/local-api.md). Le détail des protections est dans [Sécurité et vie privée](security.md).

## Le Bureau

Le Bureau est l'interface web, servie par le démon (`dist/`). Un seul écran : une petite usine à agents en 3D, la liste des conversations à gauche, la conversation ouverte à droite. Voir [Le Bureau](bureau.md).

Le Bureau local montre **toujours tout** : les règles de publication vers un serveur d'équipe ne changent rien à ce que tu vois ici.

## Les sources : hooks et herdr

Le démon apprend ce que font les sessions par deux sources (`server/sources/`) :

| Source | Ce qu'elle donne | Ce qu'elle permet |
|---|---|---|
| **Hooks Claude Code** | Le statut exact, l'outil en cours avant même qu'il soit écrit dans le transcript, les permissions demandées, et les sessions lancées n'importe où | Voir, en lecture seule |
| **herdr** (facultatif) | Les terminaux : leur écran, leur identifiant de session | Piloter : écrire, envoyer des touches, lire l'écran, embaucher |

Chaque événement des hooks (début de session, message, outil lancé, permission demandée, fin de tour, fin de session) part en arrière-plan vers le socket du démon, sans jamais bloquer Claude. Le lien entre une session et son terminal passe par `HERDR_PANE_ID` (posé par herdr) ou `HAMEAU_AGENT_ID` (posé par Hameau à l'embauche).

Une session vue seulement par ses hooks s'affiche **en lecture seule** : pas de champ de réponse, ni de touches, ni de terminal.

## Agents et statuts

Un **agent** est une session que le démon voit. Le Bureau ne connaît que des agents neutres (prénom, statut, mission, stagiaires, capacités), jamais les panes de herdr.

| Statut | Dans le Bureau | Sens |
|---|---|---|
| `idle` | Inactif | Rien en cours |
| `working` | En cours | L'agent travaille |
| `blocked` | Bloqué | Il attend une permission ou un choix dans son terminal |
| `done` | Terminé | Il a fini son tour |
| `unknown` | Inconnu | Le démon ne sait pas |

En plus du statut, un agent peut **t'attendre**, pour une de ces raisons :

- **permission** : il demande l'autorisation de lancer un outil ;
- **décision** : son tour finit sur une question ;
- **relecture** : son tour finit après avoir modifié des fichiers.

Une session pilotée par un orchestrateur ne t'attend jamais : c'est son orchestrateur qui répond.

## Orchestrateurs et équipes

Un **orchestrateur** est une session qui en dirige d'autres. Il est épinglé en tête de la liste des conversations et s'installe à la direction, à l'étage du Bureau. Une **équipe** est un orchestrateur et les sessions qu'il pilote ou observe ; chaque équipe a son propre bâtiment.

Chaque session a un mode de contrôle :

| Mode | Sens |
|---|---|
| **pilotée** (`piloted`) | L'orchestrateur lui parle et lit ses résultats. Elle est à l'étage, avec ◆ devant son prénom |
| **observée** (`observed`) | L'orchestrateur la suit sans la piloter |
| **autonome** (`free`) | Elle travaille seule et te sollicite directement |

Une session d'une équipe qui a un orchestrateur est pilotée par défaut. Hameau ne devine pas ces rôles : un orchestrateur les **déclare**, voir [Brancher un flux agentique](declare.md). Sans déclaration, un agent herdr nommé `orchestrator`, ou les agents des spaces qui correspondent à `HAMEAU_PIN_SPACE`, sont épinglés.

## Stagiaires

Les **stagiaires** sont les subagents d'une session. Le démon les lit dans `~/.claude/projects/<projet>/<session>/subagents/`. Un stagiaire est actif tant que sa méta n'a pas `finished` et que son transcript a bougé depuis moins de 20 minutes. Un stagiaire fini reste affiché 45 secondes.

Dans le Bureau, ils arrivent par **la Traverse**, le portail au fond du jardin, travaillent au sous-sol, puis montent rendre leur rapport à l'agent qui les a envoyés avant de repartir.

## Prénoms

Chaque agent reçoit un **prénom**, attribué par le démon et enregistré dans `roster.json`. Il est le même dans tous les navigateurs et survit aux redémarrages.

- La clé est l'identifiant de session Claude : un agent repris avec `claude --resume` garde son prénom. Un agent sans session est suivi par sa pane.
- Deux agents présents n'ont jamais le même prénom. Les prénoms des agents absents depuis 30 jours sont oubliés ; ceux des stagiaires, après 2 jours.
- Tu le changes avec ✎ (voir [Le Bureau](bureau.md#prénoms-et-sessions-vues)).

## Missions

Une **mission** dit ce que fait une session : un titre, un statut, un lien, des champs (branche, suite…). Elle vient, par ordre de priorité :

1. des **déclarations** : variables d'environnement au lancement, commande `hameau mission`, ou `POST /api/declare` ;
2. d'un **tableau de missions** markdown, pour les flux qui ne déclarent rien.

Les missions non terminées vont sur le tableau blanc de la direction. Voir [Brancher un flux agentique](declare.md).

## Mode socket seul

Avec `HAMEAU_HTTP=off`, le démon n'écoute que sur son socket : pas de port TCP, pas de Bureau, rien qu'un navigateur puisse atteindre. Les hooks, la commande `hameau` et les clients natifs marchent comme avant. Pour l'installer ainsi en service :

```bash
HAMEAU_HTTP=off npm run service:install
```

`hameau status` affiche alors « Bureau coupé (HAMEAU_HTTP=off) ».
