# Nomad

Hermes's copy of the upstream Nomad project (Crosstalk Solutions). Remotes: `origin` (Forgejo) and `upstream`. Keep upstream's architecture and conventional commits so changes can flow back; an upstream-facing change also gets an `issues.md` entry so Foreman can raise it upstream.

- `admin/`: AdonisJS 6, Inertia, React, TypeScript management app.
- `install/`: Debian installer, updaters, Docker compose. It runs as root and manages host services, so never run it on a dev machine; test it only in an isolated Debian environment. Every script in `install/tests/` is safe: each works in a temp directory with `docker`, `sudo`, `curl` and the other host commands it calls stubbed, and the root `npm test` runs them all. `install/tests/disk_collector_test.sh` needs `df` and `timeout`, and skips its collector checks without `jq`.
- `collections/`: curated offline-content manifests.

## Rules and why
- Nomad is a trusted-LAN appliance with no app login. Never call it safe for direct internet exposure, in code, comments or release notes.
- Download hosts on private networks (RFC1918) must stay reachable. Only loopback, unspecified and link-local addresses are blocked (`assertNotPrivateUrl`).
- `DOZZLE_ENABLE_SHELL` stays `false`; the updaters rewrite deployed compose files to match.
- The dozzle service keeps `DOZZLE_NO_ANALYTICS=true` and `DOZZLE_RELEASE_CHECK_MODE=manual`, so the log viewer sends no usage beacon and checks for releases only when asked. The updaters add both to deployed compose files where they are missing and keep a value the operator set.
- semantic-release owns the root `package.json` version; `admin/package.json` stays `0.0.0`.
- Old product-name spellings fail `npm run check:branding`. Exceptions go in `.branding-allowlist.json`. Upstream content is re-branded on merge: `Project NOMAD`/`NOMAD` become `Nomad`, `project-nomad` identifiers become `nomad`, `/opt/project-nomad` becomes `/opt/nomad`, and upstream raw URLs point at `hermes-os/nomad`; references to the upstream project itself (its repository, issues, roadmap) stay and are allowlisted.
- The updater and disk-collector sidecars are built on the host from `install/sidecar-updater/` and `install/sidecar-disk-collector/` (`build:` in `install/management_compose.yaml`, downloaded by the installer). Upstream pulls prebuilt images whose updater hardcodes upstream's image name and install directory, so do not switch back to `image:` for them.
- The admin image is `ghcr.io/hermes-os/nomad`; Foreman publishes it. Update checks read GitHub releases of `hermes-os/nomad`.

## Gate
Node 24 comes from `.mise.toml`.
```bash
npm test                         # node tests, every install/tests/*.sh, then the translate sidecar's
                                 # install/nomad-translate/test_*.py (skipped when python3 is missing)
npm run check:branding
npm --prefix admin ci            # first run only
npm --prefix admin test          # test:ace (node ace test), then tests/standalone/*.standalone.ts (test:standalone)
                                 # for one spec: npm --prefix admin run test:ace -- unit --files tests/unit/NAME.spec.ts
                                 # export admin/.env.example values first; never commit admin/.env
                                 # needs Redis and MySQL on the .env.example ports, with the nomad database migrated
npm --prefix admin run lint:changed # fails on new errors in the files a change touches, against the
                                    # merge-base with origin/main or LINT_BASE; the full lint fails on
                                    # upstream's own formatting
npm --prefix admin run typecheck # server, then the React client in inertia/ (typecheck:client)
npm --prefix admin run build
```

## Release notes
A user-visible change gets an `## Unreleased` entry in both `admin/docs/release-notes.md` (shown in the UI, format `- **Area**: Description`) and the root `CHANGELOG.md`. CI and Foreman add the release headings.
