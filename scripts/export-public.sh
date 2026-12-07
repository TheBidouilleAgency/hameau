#!/bin/sh
# Builds the public repository from a ref of this one, as ONE new commit: no history, no branch, no
# pull request ref, no old object comes along. Then checks the result and writes a report.
#
#   scripts/export-public.sh <ref> <empty destination> [forbidden-terms file]
#
# The forbidden-terms file is optional, in git-filter-repo's replace-text format (one `literal` or
# `regex:` per line, `==>` and what follows ignored). Its terms must appear nowhere in the result;
# the report gives only their line numbers, never the terms.
#
# Checks: gitleaks and trufflehog on the new repository, `npm ci && npm test && npm run typecheck`
# in it, its tree identical to <ref>'s, and zero forbidden term. Exit code 1 if any check fails.
# Nothing is pushed: publishing is a separate step, done by a person.
set -eu

ref="${1:?usage: scripts/export-public.sh <ref> <destination> [forbidden-terms file]}"
dest="${2:?destination folder}"
terms="${3:-}"
src="$(cd "$(dirname "$0")/.." && pwd)"
version="$(node -p 'require(process.argv[1]).version' "$src/package.json")"

[ -e "$dest" ] && { echo "$dest existe déjà : donne un dossier qui n'existe pas" >&2; exit 2; }
commit="$(git -C "$src" rev-parse --verify "$ref^{commit}")"
name="$(git -C "$src" config user.name)"
email="$(git -C "$src" config user.email)"
case "$email" in
  *@users.noreply.github.com) ;;
  *) echo "user.email n'est pas une adresse noreply de GitHub : elle serait publiée dans le commit. Règle-la, ou exporte GIT_AUTHOR_EMAIL." >&2; [ -n "${GIT_AUTHOR_EMAIL:-}" ] || exit 2 ;;
esac

mkdir -p "$dest"
dest="$(cd "$dest" && pwd)"
report="$dest.report.md"
fail=0
check() { # check <label> <ok 0|1> <detail>
  if [ "$2" = 0 ]; then echo "- ✅ $1 : $3" >> "$report"; else echo "- ❌ $1 : $3" >> "$report"; fail=1; fi
}

# 1. The tree of <ref>, exactly, as a single commit.
git -C "$src" archive --format=tar "$commit" | tar -xf - -C "$dest"
git -C "$dest" init -q -b main
git -C "$dest" add -A
GIT_AUTHOR_NAME="$name" GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-$email}" GIT_COMMITTER_NAME="$name" GIT_COMMITTER_EMAIL="${GIT_AUTHOR_EMAIL:-$email}" \
  git -C "$dest" -c commit.gpgsign=false commit -q -F - <<MSG
Hameau $version

First public release of Hameau, under the Apache-2.0 license.

Signed-off-by: $name <${GIT_AUTHOR_EMAIL:-$email}>
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG

{
  echo "# Dépôt public de Hameau : contrôles"
  echo
  echo "- Source : \`$ref\` = \`$commit\` ($(git -C "$src" log -1 --format=%cd --date=iso "$commit"))"
  echo "- Dépôt préparé : \`$dest\`, commit \`$(git -C "$dest" rev-parse HEAD)\`"
  echo "- Fait le : $(date '+%Y-%m-%d %H:%M %Z')"
  echo
  echo "## Résultats"
  echo
} > "$report"

# 2. One commit, one branch, nothing else.
n="$(git -C "$dest" rev-list --all --count)"; refs="$(git -C "$dest" for-each-ref --format='%(refname)' | tr '\n' ' ')"
check "Historique" "$([ "$n" = 1 ] && [ "$refs" = "refs/heads/main " ] && echo 0 || echo 1)" "$n commit, références : $refs"

# 3. The same tree as <ref>.
git -C "$src" fetch -q "$dest" main
if git -C "$src" diff --quiet "$commit" FETCH_HEAD; then check "Arbre identique à la source" 0 "git diff vide"
else check "Arbre identique à la source" 1 "$(git -C "$src" diff --stat "$commit" FETCH_HEAD | tail -1)"; fi

# 4. Secrets.
if command -v gitleaks >/dev/null 2>&1; then
  out="$(gitleaks git --no-banner --no-color --redact -c "$dest/.gitleaks.toml" "$dest" 2>&1 || true)"
  printf '%s\n' "$out" | grep -q "no leaks found" && check "gitleaks $(gitleaks version)" 0 "$(printf '%s\n' "$out" | grep -o 'no leaks found' | head -1), $(printf '%s\n' "$out" | grep -o '[0-9]* commits scanned' | head -1)" \
    || check "gitleaks" 1 "$(printf '%s\n' "$out" | grep -o 'leaks found: [0-9]*' | head -1)"
else check "gitleaks" 1 "non installé"; fi
if command -v trufflehog >/dev/null 2>&1; then
  out="$(trufflehog git "file://$dest" --no-update --results=verified,unknown --json 2>/dev/null | grep -c '"DetectorName"' || true)"
  out2="$(trufflehog filesystem "$dest" --no-update --results=verified,unknown --json 2>/dev/null | grep -c '"DetectorName"' || true)"
  check "trufflehog $(trufflehog --version 2>&1 | tail -1 | awk '{print $NF}')" "$([ "$out" = 0 ] && [ "$out2" = 0 ] && echo 0 || echo 1)" "git : $out résultat(s), fichiers : $out2 résultat(s) (vérifiés ou inconnus)"
else check "trufflehog" 1 "non installé"; fi

# 5. Forbidden terms (line numbers only).
if [ -n "$terms" ]; then
  out="$(python3 - "$terms" "$dest" <<'PY'
import os, re, subprocess, sys
rules = []
for i, line in enumerate(open(sys.argv[1], encoding="utf8"), 1):
    line = line.rstrip("\n")
    if not line or line.startswith("#"): continue
    pat = line.split("==>")[0]
    if pat.startswith("glob:"): continue
    rules.append((i, re.compile(pat[6:]) if pat.startswith("regex:") else re.compile(re.escape(pat[8:] if pat.startswith("literal:") else pat))))
root = sys.argv[2]
hits = []
texts = [("message du commit", subprocess.run(["git", "-C", root, "log", "--format=%an %ae %cn %ce %B"], capture_output=True, text=True).stdout)]
for f in subprocess.run(["git", "-C", root, "ls-files"], capture_output=True, text=True).stdout.splitlines():
    b = open(os.path.join(root, f), "rb").read()
    texts.append((f, b.decode("utf8", "replace")))
    texts.append((f, f))  # the path itself
for name, t in texts:
    for i, rx in rules:
        if rx.search(t): hits.append(f"règle ligne {i} dans {name}")
print(f"{len(rules)} règles, {len(hits)} occurrence(s)" + ("".join("\n  - " + h for h in sorted(set(hits)))))
sys.exit(1 if hits else 0)
PY
)" && check "Termes de la liste de retrait" 0 "$out" || check "Termes de la liste de retrait" 1 "$out"
fi

# 6. It installs and passes, from scratch.
if (cd "$dest" && npm ci --silent >/dev/null 2>&1 && npm test >"$dest.test.log" 2>&1 && npm run -s typecheck >>"$dest.test.log" 2>&1); then
  check "npm ci && npm test && npm run typecheck" 0 "$(grep -E '^ℹ (pass|fail)' "$dest.test.log" | tr '\n' ' ')"
else check "npm ci && npm test && npm run typecheck" 1 "voir $dest.test.log"; fi
rm -rf "$dest/node_modules"
git -C "$dest" status --porcelain | grep -q . && check "Arbre propre après les tests" 1 "$(git -C "$dest" status --porcelain | head -3 | tr '\n' ' ')" || check "Arbre propre après les tests" 0 "rien de modifié ni d'ajouté"

{ echo; [ "$fail" = 0 ] && echo "**Prêt à publier** (rien n'a été poussé)." || echo "**Pas prêt** : voir les ❌."; } >> "$report"
cat "$report"
exit "$fail"
