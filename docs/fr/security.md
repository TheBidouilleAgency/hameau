# Sécurité et vie privée

Comment le démon protège ce qu'il expose sur ta machine, et ce qui en sort. En bref : nos outils passent par un socket que seul ton compte peut ouvrir, le navigateur reçoit une session courte sans jamais voir le jeton, et rien ne quitte la machine sans que tu le choisisses.

## Ce que le démon permet

Le démon écoute sur `127.0.0.1:7420` (et `[::1]:7420`) pour le navigateur, et sur un socket Unix pour nos propres outils. Ce qu'il permet n'est pas anodin : lire tes conversations et tes terminaux, taper dans tes sessions Claude Code (donc exécuter du code sous ton nom), en lancer de nouvelles dans le dossier de ton choix, relier la machine à un serveur d'équipe. Tout cela demande une preuve que la demande vient de toi.

## Le socket, pour nos outils

`~/.config/hameau/hameau.sock` (`HAMEAU_SOCKET`), en `0600`, dans un dossier en `0700` qui t'appartient : seul ton compte peut s'y connecter, c'est la preuve, et aucun secret n'y circule. Le script de hook, la commande `hameau`, `npm run open` et l'app de bureau passent par lui. Au démarrage, le démon :

- crée `~/.config/hameau` en `0700` ; un dossier à toi resté ouvert (`0755`, ou `0775` avec un umask de `002`, courant sous Linux) est resserré, et s'il était modifiable par d'autres le jeton est remplacé ; il refuse de démarrer seulement si le dossier appartient à un autre compte ou ne peut pas être resserré ;
- remet en `0600` les fichiers qui contiennent des secrets ou des données personnelles (`token`, `cloud.json` avec les jetons d'appareil, `roster.json`, `config.json`, `declarations.json`, `account.json`, `costs-sent.json`) ;
- réécrit ses copies du script de hook et de la commande `hameau` depuis la version du dépôt ;
- ne retire un ancien socket qu'après avoir vérifié que plus rien n'y répond (sinon : « une autre instance de Hameau répond déjà »), et refuse un chemin trop long pour un socket (104 octets sous macOS, 108 sous Linux) en conseillant `HAMEAU_SOCKET`.

**Pourquoi jamais le port TCP** : quand le démon est arrêté (redémarrage, Mac qui vient de démarrer, plantage, Hameau arrêté avec ses hooks encore installés), n'importe quel compte de la machine peut écouter sur `127.0.0.1:7420` et recevrait ce que les hooks envoient : un jeton, ou à défaut les événements eux-mêmes (session, et pour un outil ce qu'il reçoit : du code, des prompts). Nos outils ne parlent donc **qu'au socket**. Pas de socket, ou personne pour y répondre : le hook abandonne l'événement sans bruit et tout de suite, sans rien envoyer nulle part ; la commande `hameau` et `npm run open` disent « Hameau ne répond pas (socket …) : lancez-le ou mettez-le à jour ».

## Le jeton local

Un secret aléatoire (32 octets) dans `~/.config/hameau/token`, en `0600`, créé au premier démarrage. Il signe les sessions du navigateur et les codes d'ouverture. Il ne figure dans aucun journal, aucune adresse, aucune ligne de commande, et il n'est jamais envoyé à un serveur d'équipe. Un fichier lisible par d'autres comptes, abîmé ou supprimé est remplacé ; un disque plein ou en lecture seule ne fait pas tomber le démon (le jeton reste en mémoire et il réessaie).

Il reste accepté en TCP dans l'en-tête `x-hameau-token`, pour tes propres scripts : c'est moins sûr que le socket (le même risque qu'au-dessus si le démon est arrêté), préfère `curl --unix-socket`.

## Le navigateur

Le navigateur ne voit jamais le jeton. `hameau open` (ou `npm run open`, ou l'app) demande au démon, par le socket, un code à usage unique valable 60 secondes et ouvre `http://127.0.0.1:7420/#open=<code>` par une petite page privée (le code n'apparaît pas dans `ps`). La page retire aussitôt le code de l'adresse et l'échange contre une session, gardée dans le `localStorage` de ce navigateur et envoyée dans un en-tête à chaque appel.

Une session dure **7 jours au plus** (la date est dans ce qui est signé). Dans **⚙ Réglages → Sécurité** : « Se déconnecter » oublie la session de ce navigateur, « Déconnecter tous les navigateurs » change le jeton.

Taper `http://127.0.0.1:7420` à la main marche ensuite dans ce navigateur ; sinon la page explique `hameau open`. Elle ne demande jamais de coller le jeton : une fausse page sur un autre port de `127.0.0.1` pourrait l'imiter pour le récupérer.

## Pas de cookie

Les cookies ne sont pas séparés par port : un cookie de `127.0.0.1` partirait aussi vers n'importe quel autre serveur local que le navigateur visite, y compris celui d'un autre compte. Le `localStorage`, lui, est propre à `http://127.0.0.1:7420`.

## Régénérer le jeton

`npm run token:rotate`, « Déconnecter tous les navigateurs », ou supprimer le fichier. Le démon le voit en quelques secondes, sans redémarrer ; toutes les sessions, les flux ouverts et les codes en attente meurent avec l'ancien. Les hooks et la commande `hameau` n'en dépendent pas.

## Ce qui reste ouvert sans preuve

- les fichiers de l'interface (`dist/`, rien de personnel dedans) ;
- `GET` et `HEAD /api/health`, qui répond seulement si c'est Hameau, la version du protocole, celle du démon et si le Bureau est servi : `{"hameau":true,"protocol":"1.0","version":"0.6.0","http":true}`. Rien de privé ;
- l'échange d'un code à usage unique contre une session.

## Les autres protections, sur chaque requête TCP

- `Host` doit être `127.0.0.1:PORT`, ou `localhost:PORT` / `[::1]:PORT` si le démon tient aussi `[::1]:PORT` (sans IPv6, ou si quelqu'un d'autre l'occupe, seul `127.0.0.1` est accepté) : contre le DNS rebinding, et pour qu'un autre compte ne puisse pas écouter sur `[::1]` ce que le navigateur envoie à `localhost` ;
- un `Origin` présent doit être celui du démon (`null` refusé), et une requête marquée `Sec-Fetch-Site` `cross-site` ou `same-site` (un autre port de `127.0.0.1`) n'atteint pas l'API ; sur le socket, toute requête qui porte un `Origin` est refusée (aucun navigateur ne peut l'atteindre) ;
- aucun en-tête CORS, nulle part : `OPTIONS` est refusé, donc une page tierce ne peut jamais envoyer l'en-tête du jeton ou de la session ; les routes qui lisent du JSON exigent exactement `application/json` ;
- le démon ne sert pas de WebSocket (l'état en direct passe par `/api/events`) : une demande d'upgrade est refusée ;
- l'interface est servie avec une CSP stricte : `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'` (les modèles 3D sont décodés en WebAssembly), `connect-src 'self' blob: data:` plus la météo (`https://api.open-meteo.com`), `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'` (la liste complète est dans [`server/static.ts`](../../server/static.ts)) ;
- le démon n'est **pas** un proxy générique : seules les actions de sa liste blanche passent jusqu'à herdr ;
- React échappe tout le texte venant de herdr ; le markdown est rendu sans HTML brut ; xterm.js n'interprète que des séquences de terminal ; les transcripts ne sont lus que pour des identifiants au format UUID.

Avec `HAMEAU_HTTP=off`, il n'y a pas de port TCP du tout : rien de cette section ne s'applique, seul le socket existe.

## Contre quoi cela protège

Une page web que tu visites (requêtes vers `127.0.0.1`, DNS rebinding, formulaires cachés, cadres, scripts injectés) ; **un autre compte de la machine** (Mac partagé, compte de service), y compris quand le démon est arrêté et qu'il écoute à sa place sur le port ; un programme mis à l'écart qui a le réseau local mais pas tes fichiers.

## Contre quoi cela ne protège pas

Un programme malveillant qui tourne **sous ton compte** (il peut se connecter au socket ou lire le jeton, comme il lirait tes clés SSH ou ton `~/.claude`) ; root ; quelqu'un qui a ta session ouverte devant lui ; une extension de navigateur qui lit les pages de `127.0.0.1`. Les titres de mission et les autres valeurs ne passent pas sur la ligne de commande de `curl` : `ps` ne les montre pas.

## Ce qui quitte la machine

- **Rien, sans liaison.** Hameau ne connaît aucun serveur par défaut. Une fois relié à un serveur d'équipe que tu choisis, il publie un instantané réduit, seulement pour les dossiers que tu as donnés : voir [Serveur d'équipe](team-server.md#ce-qui-est-publié).
- **La météo, si tu l'actives.** Au clic sur « 📍 météo », des coordonnées arrondies à ~1 km partent vers [Open-Meteo](https://open-meteo.com), toutes les 15 minutes. Rien d'autre. Un nouveau clic coupe et oublie la position.
- **Aucune télémétrie.** Hameau n'envoie ni statistiques, ni rapports de plantage, ni rien sur son usage.

## Pour une app native

Le contrat d'un client natif (app de bureau, cockpit) est dans [la spec de l'API locale](../spec/local-api.md#contract-for-a-native-client) : passer par le socket seulement, ouvrir le Bureau avec `POST /api/open`, vérifier la version du protocole dans `GET /api/health`, suivre `/api/events`.

## Signaler une faille

Pas dans une issue publique : voir [SECURITY.md](../../SECURITY.md).
