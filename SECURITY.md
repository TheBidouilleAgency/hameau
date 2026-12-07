# Security policy

*En français : signale une faille en privé, par un avis de sécurité GitHub ou à bonjour@hameau.io, jamais dans une
issue publique. Réponse sous 5 jours ouvrés.*

## Report a vulnerability

Please **do not open a public issue**. Report it privately, either:

- with a [GitHub security advisory](https://github.com/TheBidouilleAgency/hameau/security/advisories/new)
  (preferred), or
- by email to **bonjour@hameau.io**, with "security" in the subject.

Include what you found, how to reproduce it, and what an attacker could do with it. We acknowledge within
**5 working days**, keep you informed, and credit you in the release notes unless you prefer otherwise. Please give
us a reasonable time to fix it before you talk about it publicly (90 days at most).

## Supported versions

Only the latest release gets security fixes while Hameau is in 0.x.

## What matters most

Hameau runs on your machine and sees your Claude Code sessions. The boundaries it defends, described in
[the local API spec](docs/spec/local-api.md):

- **The daemon's socket and token**: only your own account may read the state or act on your agents. Another
  account of the machine, or a web page you visit, must not (Host and Origin checks, no CORS, the token never sent
  over TCP by Hameau's own tools).
- **What leaves the machine**: nothing, unless you link the machine to a team server, and then only the thin
  snapshot described in [the publication spec](docs/spec/publication.md), for the folders you chose.
- **Files Hameau writes** (token, links, declarations): private (`0600`, in a `0700` folder).

A way around any of these is a vulnerability.
