# hameau.io

Le site du projet libre Hameau : ce que c'est, comment l'installer, son protocole, son blog. Statique, hébergé chez Hostinger (site `hameau.io`). Il ne vend rien.

```bash
cd site && npm ci       # marked et highlight.js, au build seulement
node build.mjs          # construit dist/ (depuis n'importe quel dossier : node site/build.mjs)
npm run drafts          # idem, brouillons du blog compris
```

Rien n'est lu hors de `site/`, sauf la documentation dans `../docs/`.

- `src/fr/`, `src/en/` : pages en français (à la racine) et en anglais (sous `/en/`) ; `@head`, `@top`, `@footer` viennent du `partials.html` de chaque langue.
- **CSP stricte** (`.htaccess` généré) : `style-src 'self'` et `script-src 'self'` plus la mesure d'audience Cloudflare, sans `unsafe-inline`. Donc ni attribut `style`, ni `<script>` en ligne (les blocs `application/ld+json` ne sont pas exécutés, ils passent). Le build refuse une page avec un attribut `style`.
- **Documentation** : lue dans `../docs/` du dépôt (`DOCS_DIR=/chemin node build.mjs` pour un autre dossier), construite par `docs.mjs` dans `/docs/`, `/en/docs/` et `/docs/spec/`. Sans dossier `docs/`, le site se construit sans doc et sans lien vers elle (`{{?docs}}…{{/docs}}`). Les conventions des pages sont en tête de `docs.mjs` : markdown écrit pour GitHub, titre dans le premier `# …`, ordre dans `docs/nav.json` (ou `section` / `order` en en-tête), même nom de fichier en `fr/` et `en/` pour une page traduite. Les liens relatifs entre pages, vers la spec et vers les fichiers du dépôt sont réécrits et vérifiés, ancres comprises : un lien cassé fait échouer le build. Le code est coloré au build par highlight.js (classes seulement). Le lien « Doc » de l'en-tête reste visible en mode maintenance.
- `src/blog/fr|en/` : articles en markdown avec un en-tête (`title`, `description`, `date` en AAAA-MM-JJ, `slug`, `translation`, `draft`). Le HTML brut y est affiché comme du texte ; un lien qui n'est ni web, ni mail, ni absolu fait échouer le build.
- `src/assets/` : copié tel quel ; `styles.css` est appelé avec une empreinte de son contenu.
- `fonts/` : Fraunces, Inter et JetBrains Mono (@fontsource 5.3.0, sous-ensembles latins, SIL OFL 1.1, licences à côté), copiées dans `dist/fonts/`. Un nouveau fichier de police doit porter un nouveau nom : le `.htaccess` les garde un an en cache.
- `legal.json` : informations légales injectées dans les pages ; un champ vide s'affiche « à compléter ». `{{?champ}}…{{/champ}}` n'est gardé que si le champ est rempli, `{{!champ}}…{{/champ}}` que s'il est vide. `code` : l'adresse du dépôt public. Vide, l'accueil dit « le code sera bientôt ouvert » et la commande d'installation clone l'adresse prévue ; rempli (en `https://`), les liens « Le code » apparaissent.
- `site.json` :
  - `maintenance` : `true` remplace l'accueil par « Hameau devient libre » (`src/fr/bientot.html`, `src/en/soon.html`) et retire de l'en-tête les liens vers les sections de l'accueil ; le blog et les pages légales restent. `SITE_MAINTENANCE=0` (ou `=1`) essaie l'autre position sans toucher au fichier.
  - `release` : la version de la release publiée sur GitHub (`0.6.0`). Remplie, l'accueil propose aussi l'archive de release, avec un lien vers le pas-à-pas de la doc ; vide, seulement `git clone`. À remplir une fois la release vraiment publiée (lot 8 de l'ouverture).
  - `plica` : l'adresse du site de Plica. Vide, aucun lien ; remplie (en `https://`), une ligne « Pour votre équipe : Plica » apparaît en pied de page, en fin d'accueil et dans la réponse « Et pour une équipe ? ».
- `og/og.html`, `og/og-en.html` : sources des images de partage `src/assets/og.png` et `og-en.png` (1200×630), à recapturer avec Chrome sans interface.
- `src/assets/village.jpg` et `village-en.jpg` (1372×886) : le Bureau en français et en anglais, capturé sur un démon de démonstration (dossier personnel, `HAMEAU_HOME` et herdr à part, sessions et équipes inventées par `POST /api/hook` et `POST /api/declare`). Aucune vraie session n'y apparaît.

## Publier

Aucun déploiement sans l'accord d'Enzo. Une fois `dist/` construit et relu : `hostinger up site/dist --domain hameau.io --dry-run`, puis sans `--dry-run`.
