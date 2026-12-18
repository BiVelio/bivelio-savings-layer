# Publishing `@bivelio/savings-layer`

**PUBLIC npm, open core.** `pnpm add @bivelio/savings-layer` works for anyone with zero
auth — the friction-free path — and the package runs with **no key**: every lever is
included and free (COMMUNITY mode), with zero telemetry. The package is Apache-2.0 and its
code is readable; the repository is public. A BiVelio key is optional and only adds
**UnTwice Cloud** (the team dashboard, shared measurement, seats and license management). The
public registry was chosen over a private one (2026-07-20) because the SDK runs
client-side, so gating *install* buys nothing while adding real onboarding friction.

- **Runtime:** `createSavingsLayer({ provider })` runs with no key. A key that is
  configured but invalid, expired or revoked fails closed: `LicenseError`.
- **Nothing secret ships:** the tarball is what `files` in `package.json` lists: `dist/`,
  `docs/terminales/`, `skills/`, `README.md`, `CHANGELOG.md`, `LICENSE`,
  `LICENSE-CLOUD.md` and `NOTICE` (npm adds `package.json`). It embeds the Ed25519
  **public** key (for offline verification). The **private** key is never part of the
  package: the release workflow refuses a tarball that contains a PEM private key, as
  text or base64-encoded. Confirm with `npm pack --dry-run`. Where the private key is
  kept (Vercel, plus the owner's local copy) is in `docs/RUNBOOK-ROTACION-DE-CLAVE.md`.

## Publish (maintainer)

Releases are published by `.github/workflows/publish.yml` with **npm trusted
publishing** (OIDC): GitHub hands the workflow a short-lived identity token and npm
exchanges it for a one-time publish credential. No npm token is stored anywhere. This
replaces the `NPM_TOKEN` secret. All nine runs of the old workflow failed: the seven that
reached `npm publish` (v0.1.0, v0.2.0 twice, v0.4.1, v0.4.22, v0.4.23 and v0.4.24) failed
there with `EOTP`, because the token required a second factor that CI cannot provide; the
other two (v0.2.0) failed earlier, in Tests and Typecheck (`gh run list --workflow
publish.yml`, checked 2026-09-27).

To release: bump `version` in `package.json`, `BV_SALA_VERSION` in `src/version.ts`, the
first numbered heading of `CHANGELOG.md`, both `version` fields of `server.json` and the two
`npx -y @bivelio/savings-layer@X.Y.Z mcp` commands of `README.md` (the tests fail if one is
left behind), merge, and cut a GitHub Release `vX.Y.Z`.
`publicar` only runs when the last complete live run of `banco-semanal.yml` on `main` is
green and at most 35 days old (the bench is monthly, on day 1, since 2027-01-01, and since
2026-12-18 it no longer has to be for the released commit; `docs/BANCO-SEMANAL.md`, "La
puerta de publicación"); a Release cut while the gate is closed leaves `verificar` green and
`publicar` failed (that is what happened with 1.2.9). So, after merging:

```bash
SHA=$(gh api repos/BiVelio/bivelio-savings-layer/commits/main --jq .sha)
gh workflow run banco-semanal.yml --repo BiVelio/bivelio-savings-layer --ref main -f modo=vivo   # spends up to $50
# wait until that run is `success` and its headSha is $SHA, then:
gh release create vX.Y.Z --repo BiVelio/bivelio-savings-layer --target "$SHA" --title "…" --notes "…"
```

`--target "$SHA"`, not `--target main`: if something else is merged in between, the
Release must still point at the commit the bench certified.
(Releases tagged `py-v*` belong to the Python client and are published to PyPI by
`publish-pypi.yml`; `publish.yml` skips them. See `docs/PUBLICAR-PYPI.md`.)
The workflow runs three jobs, each with the minimum permission:

1. **`verificar`** (`contents: read`): install, build, typecheck, tests, tag == version,
   `npm pack` **once**, then the tarball checks (paywall closed, no source maps, public
   key embedded in the SDK and in the gateway, no private key in any file) and a
   CycloneDX SBOM of that same tarball (`scripts/sbom.ts`). Its output is the tarball's
   SHA-512.
2. **`publicar`** (`id-token: write`, environment `npm`): the only job that can request
   an OIDC token. It installs nothing (no project dependencies, no other npm: it fails if
   the runner's npm is older than 11.5.1) and does no checkout; besides Node, npm and its
   own inline scripts, the only code it runs is two GitHub actions (`setup-node`,
   `download-artifact`), pinned by commit SHA. It checks that the tarball it received has the SHA-512 that
   `verificar` reported as its job output (which does not travel with the artifact),
   publishes it **by path**, with `--provenance` when the repository is public, and then
   checks that the registry serves the same SHA-512 (and, when public, a provenance
   attestation). What the hash check does not prove: that nothing touched the tarball
   inside `verificar`, where third-party install scripts run, before it was hashed.
3. **`sbom`** (`contents: write`): attaches `bivelio-savings-layer-X.Y.Z.cdx.json` to
   the Release once the version is on npm (even if the registry check after it fails).

`test/cadena-de-suministro.test.ts` fails in CI if the workflow loses `id-token: write`,
`--provenance`, the tarball checks or the SBOM, or brings back a stored token.
`bash scripts/simular-ci.sh <branch>` runs the same checks and the SBOM in a clean clone.
For the 0.6 release candidate, `pnpm run rc:verify` additionally packs both packages,
checks clean npm/pnpm consumers and Docker Node 20.19/22.13, validates their SBOM
hashes and audits production and development dependencies. PostgreSQL persistence
has its own `publish-postgres.yml` path for `pg-v*` tags, with the same real
PostgreSQL tests, weekly gate, hash and trusted publishing controls; `publish.yml`
skips those tags. No RC artifact is published by these verification commands.

Every action in the three publishing workflows (`publish.yml`, `publish-pypi.yml`,
`publish-postgres.yml`) is pinned by commit SHA, with its version in a comment;
`test/cadena-de-suministro.test.ts` fails if one goes back to a tag. They do not update
themselves. To move one, take the commit of the new version with
`gh api repos/<owner>/<action>/commits/<tag> --jq .sha` (it resolves annotated tags) and
change the SHA and the comment together, in the three files. `publish-mcp.yml` uses the
same `actions/checkout` commit as `publish.yml` (`test/registro-mcp.test.ts`).

### One-time setup on npmjs.com (owner) — required before the next Release

Without this step, the next Release fails at "Publish to npm".

1. npmjs.com → package `@bivelio/savings-layer` → **Settings** → **Trusted Publisher**
   → **GitHub Actions**, with exactly these values (all fields are case-sensitive):

   | Field | Value |
   |---|---|
   | Organization or user | `BiVelio` |
   | Repository | `bivelio-savings-layer` |
   | Workflow filename | `publish.yml` |
   | Environment name | `npm` |

2. Cut the next Release and check the run is green. This is the first real test:
   trusted publishing cannot be exercised without publishing. If "Publish to npm" fails
   with an authentication error, re-check the four values above.
3. Once a release has gone out through CI, retire the old token:
   - npmjs.com → package **Settings** → **Publishing access** → *Require two-factor
     authentication and disallow tokens* (npm's recommendation once trusted publishing
     is set up).
   - npmjs.com → **Access Tokens**: revoke the token that was stored as `NPM_TOKEN`.
   - GitHub → repository **Settings** → **Secrets and variables** → **Actions**: delete
     `NPM_TOKEN`.

   `deprecate.yml` still authenticates with `NPM_TOKEN`, because OIDC only covers
   `npm publish`, and it already fails with `EOTP` today (BITACORA-2026-08-11). Once the
   token is gone, deprecate from a maintainer machine:
   `npm deprecate @bivelio/savings-layer@X.Y.Z "<message>" --otp=<code>`.

The `npm` environment is created by the first run, with no rules. On GitHub Free, Pro
and Team, **required reviewers** only exist for public repositories
(https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments,
checked 2026-09-27). The repository is public now, so they are available; whether to add
the owner as a required reviewer of `npm` is the owner's decision. Without them, the
human gate is who can cut a Release. **Deployment branches and tags** are available too:
optionally, GitHub → Settings → Environments → `npm` → *Deployment branches and tags* →
*Selected branches and tags* → add the tag rule `v*`, so that only a run on a `v*` tag
can enter the environment npm trusts.

### Removing a dist-tag (`etiquetas-npm.yml`)

`npm dist-tag rm` from a maintainer machine asks for a one-time password, which a
passkey/security-key-only account cannot give for this operation (EOTP, 2026-11-19).
Since 2026-09-30 npm lets trusted publishing manage dist-tags
(https://docs.npmjs.com/trusted-publishers, checked 2026-11-19), so tags are removed
from CI instead:

1. One-time, on npmjs.com (owner): package `@bivelio/savings-layer` → **Settings** →
   **Trusted Publisher** → add a second **GitHub Actions** configuration:

   | Field | Value |
   |---|---|
   | Organization or user | `BiVelio` |
   | Repository | `bivelio-savings-layer` |
   | Workflow filename | `etiquetas-npm.yml` |
   | Environment name | *(empty)* |

   and tick **Allow npm dist-tag** on it (off by default). If the form also offers
   publish permission for this configuration, leave it off: this workflow never
   publishes.
2. Run it: `gh workflow run etiquetas-npm.yml -f etiqueta=next`. It refuses `latest`,
   checks the tag exists, removes it, and fails unless the registry stops serving it.

It needs npm >= 11.21.0 (or >= 12.2.0); the workflow installs 11.21.1.

### The MCP registry entry (`publish-mcp.yml`, `estado-mcp.yml`)

`server.json` is the entry of the local MCP server (`bvsala mcp`) in the official MCP
registry, as `com.untwice.mcp/untwice`. `publish-mcp.yml` publishes it when a `publish`
run started by a Release finishes green. Its first job needs no credential: it checks that
`server.json` matches `package.json`, that npm already serves that version **with the same
`mcpName`** (a version published without it can never have an entry) and that the entry is
valid. Only then does the second job ask the owner for approval, log in and publish.
Prereleases (`1.2.13-rc.1`) are skipped. To run it again on the current `main`:

```bash
gh workflow run publish-mcp.yml --repo BiVelio/bivelio-savings-layer --ref main
```

Running it twice is safe: an identical active entry is accepted as already published.

A published version cannot be edited or removed, only marked. `estado-mcp.yml` marks one
version as `deprecated` (still listed, with the message) or `deleted` (no longer listed;
its data does not disappear completely), and `active` undoes it. The message is public:

```bash
gh workflow run estado-mcp.yml --repo BiVelio/bivelio-savings-layer --ref main \
  -f version=X.Y.Z -f estado=deprecated -f mensaje="Use X.Y.W"
```

**One-time setup (owner)**, before the first run:

1. Create an Ed25519 key pair on the owner's machine. The private key is never stored in
   the repository.
2. Add a TXT record at the root, `untwice.com` (name `@`), with the public key:
   `v=MCPv1; k=ed25519; p=<public key in base64>`. It sits next to the `v=spf1 -all`
   record, which stays as it is. It does not go at `mcp.untwice.com`: that name is for the
   CNAME of the remote MCP server, and a CNAME cannot share its name with a TXT.
3. Create the environment `mcp-registry`: the owner as required reviewer, and `main` as
   the only deployment branch, with *Allow administrators to bypass configured protection
   rules* off, and *Prevent self-review* off (the owner approves runs started by their own
   Release). If the environment does not exist, GitHub creates it on the first run **with
   no rules**.
4. Store the private key (64 hexadecimal characters, not the PEM file) as the secret
   `MCP_PRIVATE_KEY` **of that environment**, not of the repository.

Whoever holds the private key can publish and mark entries under `com.untwice/*` and
`com.untwice.*`, including a new version of ours that points to another npm package. If
anyone else has seen it, delete the old TXT first, then look for entries that are not ours
in https://registry.modelcontextprotocol.io/v0.1/servers?search=com.untwice, and then
create the new pair, its TXT and the secret. `estado-mcp.yml` then retires any version of
our entry, prereleases included; an entry under another `com.untwice` name is retired from
the owner's machine with `mcp-publisher status --status deleted`. For a routine change, add the new TXT and
update the secret before deleting the old TXT.

`mcp-publisher` is pinned by version and SHA-256 in both files. To move it, take the
digest of `mcp-publisher_linux_amd64.tar.gz` in the new release, and before trusting it
verify the Sigstore bundle published next to it (`cosign verify-blob`, as in
https://modelcontextprotocol.io/registry/github-actions, checked 2026-12-17).

### Versions npm 11 refuses without `--tag`

The workflow publishes with npm 11, which (unlike npm 10) refuses, without `--tag`, a
prerelease version (`1.2.3-rc.1`) and any version lower than the highest one already
published (`lib/commands/publish.js`,
https://github.com/npm/cli/blob/v11.19.0/lib/commands/publish.js, checked 2026-09-27).
### Prereleases go to `next`, never to `latest` (since 0.5.0-rc.1)

The workflow picks the dist-tag from the version, not from free text:

- a version with a suffix (`0.5.0-rc.1`) publishes with `--tag next`, so
  `npm i @bivelio/savings-layer` keeps installing the current `latest` and
  `npm i @bivelio/savings-layer@next` installs the candidate;
- a version without a suffix (`0.5.0`) publishes with no `--tag`, as before: npm puts it
  on `latest` and refuses a version lower than the highest one published, so a release
  can never move `latest` backwards.

`verificar` also requires the GitHub Release to be marked as a prerelease exactly when
the version has a suffix, so cut a candidate with
`gh release create v0.5.0-rc.1 --prerelease …` and a final release without it.

The bench gate (`banco-semanal`) is the same for both: the last complete live run of
`banco-semanal.yml` on `main` (title «banco semanal (vivo)»; partial runs titled
«vivo parcial» do not count) must be green and at most 35 days old. Since 2026-12-18
it no longer needs the same `headSha` as the commit being released, so a release can
carry code that no bench has measured.

A fix on an older line (a version lower than the highest one published) still fails at
`npm publish`: it needs a `--tag` of its own (e.g. `0.4-lts`), which the workflow does
not pass.

### If the check after publishing fails

"El registro sirve el tarball verificado" runs **after** `npm publish`. If it fails, the
version is already on npm: do **not** re-run the Release (it would fail with "cannot
publish over"). If the log says the registry did not serve the version within 5
minutes, check by hand that `npm view @bivelio/savings-layer@X.Y.Z dist.integrity` matches
the SHA-512 in the log. If it says the registry serves a different SHA-512, treat it as
an incident. The SBOM is still attached to the Release in both cases.

### Provenance needs a public repository

npm only generates provenance when the source repository is public, even for public
packages (https://docs.npmjs.com/trusted-publishers, checked 2026-09-27).
`BiVelio/bivelio-savings-layer` is public, and every version since 1.0.0 carries a
provenance attestation (0.4.33 to 0.5.2 went out through this workflow without one,
because the repository was not public yet; SECURITY.md lists how each version was
published). The workflow still decides with `github.event.repository.private`: if the
repository ever went private again, it would publish **without** provenance and say so
with a warning in the run.

Trusted publishing also requires `repository.url` in `package.json` to match this
repository exactly; it is set to `git+https://github.com/BiVelio/bivelio-savings-layer.git`.
This undoes the removal of `repository` in #279 (5ff2718), which was made because npm
showed it as a link to a repository the public could not open. With the repository
public, the "Repository" link on npmjs.com works.

### Manual fallback

If CI cannot publish, the owner publishes by hand **the tarball that `verificar`
already checked**, never a new build, as in BITACORA-2026-08-11:

1. The `verificar` job of that run must be green. If it is not, do not publish by hand:
   fix it and cut a new Release.
2. `gh run download <run-id> --name paquete` fetches `bivelio-savings-layer-X.Y.Z.tgz`
   and its SBOM. Check that `shasum -a 512 bivelio-savings-layer-X.Y.Z.tgz` prints the
   SHA-512 that the `verificar` job logged in its "Hash del tarball verificado" step.
3. `npm publish ./bivelio-savings-layer-X.Y.Z.tgz --access public --otp=<code>`.

A manual publish carries no provenance, and SECURITY.md has to list that version as
published by hand.

**File modes.** `npm pack` copies each file's mode from disk. A tree created with a
restrictive umask (077) would pack `-rw-------` files, which another user (Docker's
`USER node`, `sudo npm i -g`) cannot read. The `prepack` script
(`scripts/permisos-del-paquete.mjs`) adds read for everyone, and execute where the owner
already has it, to what `files` lists before every `npm pack`; in CI (umask 022) it
changes nothing. Check any tarball with
`tar tvzf bivelio-savings-layer-X.Y.Z.tgz | awk '{print $1}' | sort | uniq -c`: only
`-rw-r--r--` and `-rwxr-xr-x`.

## Customer install (zero friction)

```
pnpm add @bivelio/savings-layer
```
No `.npmrc`, no token, no key: open core runs with none. Keys are only for UnTwice Cloud
and are optional: the service key (`serviceAccountKey`, `BIVELIO_SERVICE_KEY`) and the
license key (`licenseKey`), both minted in the dashboard.

## If you ever need to hide the code (revisit)

The only way to keep the algorithm private is to NOT ship it to the client — i.e. run it
server-side / as a proxy, which trades away the near-zero cost-to-serve model. A private
registry (GitHub Packages / Cloudsmith) only stops *non-customers* from downloading it; a
paying customer can always read their installed bundle. Not worth the friction today.
