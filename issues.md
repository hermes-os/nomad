# Issues

## Install scripts never refresh themselves, so fixes in them do not reach installed hosts
Where: `install/update_nomad.sh`, `install/sidecar-updater/update-watcher.sh`, `install/install_nomad.sh` (`download_helper_scripts`), `install/management_compose.yaml` (`updater` service).
What happens: `/opt/nomad/update_nomad.sh` is written once, by the installer (`install_nomad.sh`, `download_helper_scripts`), and `update_nomad.sh` never downloads a newer copy of itself or of the sidecar files (its only `curl` reads the GitHub releases redirect for the admin image tag). The in-app updater recreates only `admin mysql redis dozzle` (`update-watcher.sh:156`); the `updater` container is built from `./sidecar-updater` and is rebuilt only by the installer or the one-shot `install/run_updater_fixes.sh`. So the Dozzle shell migration in both scripts only runs on hosts that already hold the new scripts. A host on the old scripts that updates by either path keeps `DOZZLE_ENABLE_SHELL=true` in `/opt/nomad/compose.yml`; re-running the installer is the only path that re-downloads the compose file (`install_nomad.sh`, `download_management_compose_file`). Still true after the upstream 1.35.3 merge and the December 2026 sprint: neither script refreshes itself, and the compose template now also builds the disk-collector sidecar from downloaded files that nothing refreshes.
How found: reading `install/` at a20a047 and again after the upstream 1.35.3 merge on 2026-12-22; `update-watcher.sh` has no `curl` or `wget`, and the only `curl` in `update_nomad.sh` reads the releases redirect (rechecked 2026-12-23).

## Dozzle shell migration has never run on a real Debian host
Where: `install/update_nomad.sh` (`migrate_legacy_compose_file`), `install/sidecar-updater/update-watcher.sh` (`migrate_dozzle_shell_setting`).
What happens: only temp-file tests exercise the migration (`install/tests/test_dozzle_shell_migration.sh`, `tests/repository_rename.test.mjs`). No isolated Debian update run shows it converging on a deployed `/opt/nomad/compose.yml`, or that the recreated Dozzle comes back without the shell route. Only the Dozzle image itself has been checked at runtime, not the update flow.
How found: `npm test` at a20a047 (21 passed, 0 failed) covers temp files only.

## Dozzle shell migration rewrites by line, not by service
Where: `install/update_nomad.sh:135-136`, `install/sidecar-updater/update-watcher.sh:66-67`.
What happens: the anchored `sed` flips any `- DOZZLE_ENABLE_SHELL=true` list item in the file, whichever service it belongs to, and also one inside a `command: |` block. The shipped template has a single occurrence under `dozzle`, so stock installs are unaffected; a hand-edited compose file with a second matching line would be rewritten. An operator who set `true` on purpose is reset on every update.
How found: direct execution of the expressions against fixture files while verifying e6aa951.

## `npm --prefix admin run lint` fails on main, and on upstream
Where: `admin/`, 204 files.
What happens: exit 1 with 2927 errors and 10 warnings: 2720 `prettier/prettier`, 46 `@unicorn/no-await-expression-member`, 45 `@unicorn/prefer-node-protocol`, 42 `@unicorn/prefer-number-properties`, 25 `@unicorn/filename-case`, 15 `@typescript-eslint/naming-convention`, 12 `eqeqeq`, 12 `@typescript-eslint/no-shadow`, 4 `no-control-regex`, 2 `react-hooks/exhaustive-deps`, 2 `no-undef-init`, 1 `no-fallthrough`, 1 `@unicorn/no-for-loop`; the warnings are 3 `@tanstack/query/no-rest-destructuring` and 7 unused `eslint-disable` directives. The lazy controller imports in `start/routes.ts` cleared the 176 `@adonisjs/prefer-lazy-controller-import` errors, and the sprint added no new non-formatting error. Upstream 1.35.3 (f0786a0) fails the same way with 3144 errors, and its CI runs only `npm ci` and `npm run build`, so the lint step of the gate cannot go green until the formatting is settled with upstream. `eslint --fix` would rewrite most of them and make every later upstream merge conflict. Decision for Hermes: keep lint in the gate as a known failure until upstream formats its code, or drop it from the gate.
How found: `npm --prefix admin run lint` after the upstream 1.35.3 merge, 2026-12-22, on this tree and on a pristine upstream checkout; recounted on 2026-12-23 after the sprint, leaving out the git-ignored build output in `admin/public/assets`.

## Upstream: the settings API reads and writes the Homebox API-key pepper
Where: upstream `admin/constants/kv_store.ts` (`SETTINGS_KEYS`, since abc5730 "fix(KVStore): missing apps.homebox key"), used only by `admin/app/validators/settings.ts` (`getSettingSchema`, `updateSettingSchema`).
What happens upstream: `GET /api/system/settings?key=apps.homebox.apiKeyPepper` returns the pepper and `PATCH /api/system/settings` replaces it. There is no app login, so any LAN client can do both, and a replaced pepper invalidates every Homebox API key (`docker_service.ts`, `_resolveHomeboxPepper`). `SETTINGS_KEYS` only gates the settings API; `DockerService` uses `KVStore` directly and does not need the key there. Fixed in Nomad by removing it from the list, with a test that both schemas and both controller methods reject it, and a literal pin of the whole list. Upstream-facing: Foreman to raise it with Crosstalk-Solutions/project-nomad (privately, as a security report, since it exposes a secret).
How found: review of the upstream 1.35.3 merge, 2026-12-22; the fork's allowlist pin (be6549e) had been dropped in the merge.

## API responses return raw error messages
Where: `admin/app/controllers/zim_controller.ts` (7 sites), `maps_controller.ts` (2), `ollama_controller.ts` (1); `admin/app/services/docker_service.ts` and `system_update_service.ts` build `message` from `error.message`, which `system_controller.ts` sends to the client.
What happens: Docker, filesystem and database error text, including internal paths, reaches API clients. Audit finding 8. Upstream removed the sites in `rag_controller.ts`, `benchmark_controller.ts` and `chats_controller.ts`.
How found: `grep -n 'error.message'` over `admin/app/controllers` after the upstream 1.35.3 merge, 2026-12-22.

## No rate limiting on expensive endpoints
Where: `admin/start/routes.ts` (`POST /api/rag/upload`, `POST /api/system/services/affect`, `POST /api/benchmark/run`, and the new app-install and content-update routes).
What happens: a client can start benchmarks, upload files, install apps or cycle services as fast as it can send requests. Audit finding 9.
How found: no limiter or throttle in `admin/package.json`, `admin/start` or `admin/config` after the upstream 1.35.3 merge, 2026-12-22.

## Production dependencies carry 5 critical and 20 high advisories
Where: `admin/package.json`, `admin/package-lock.json` (upstream 1.35.3's lockfile, taken as-is in the merge).
What happens: `npm --prefix admin audit --omit=dev` reports 60 findings (5 critical, 20 high, 29 moderate, 6 low). Most have a fix inside the current ranges (`cross-spawn`, `proxy-addr`, `tar` 7.5.24, `vite` 6.4.6, `@grpc/grpc-js`, `vue`, `@xmldom/xmldom`, `brace-expansion`, `browserslist`, `follow-redirects`, `hast-util-*`, `mammoth` 1.13.1, `mysql2` 3.27.0, `nanoid`, `source-map-js`, `zod`), which `npm audit fix` without `--force` would apply. Three need a major bump: `maplibre-gl` (critical, declared `^4.7.1`, fix 6.23.1), `@adonisjs/lucid` (high, declared `^21.8.2`, fix 22.7.0, which also fixes the bundled `@faker-js/faker`), and `cheerio` (high, `>=1.0.0-rc.1`; the only "fix" npm offers is the 0.22 downgrade, so this one needs a maintainer decision).
How found: `npm --prefix admin audit --omit=dev --json` after the upstream 1.35.3 merge, 2026-12-22.

## Update checks and auto-update read GitHub releases of `hermes-os/nomad`, which has none
Where: `admin/app/services/system_service.ts` (`checkLatestVersion`, `api.github.com/repos/hermes-os/nomad/releases` and `/releases/latest`), `admin/app/services/auto_update_service.ts` (`NOMAD_IMAGE_REPO = 'ghcr.io/hermes-os/nomad'`, `RELEASES_URL`), `install/management_compose.yaml` (`ghcr.io/hermes-os/nomad:latest`).
What happens: the Update page can never find a newer version, the automatic core update never finds a target tag, and `update_nomad.sh`'s `docker compose pull` gets whatever `latest` Foreman last pushed. The repository has no GitHub releases and `.github/workflows/release.yml` (semantic-release) does not run here. Foreman must publish releases and matching image tags for the update path to work.
How found: `curl -s https://api.github.com/repos/hermes-os/nomad/releases` returns `[]`, 2026-12-22.

## `@openzim/libzim` installs only where `download.openzim.org` is reachable
Where: `admin/package.json` (`@openzim/libzim` 4.7.0, added upstream for the Kiwix catalog and ZIM extraction), its install script `download-libzim.js`, and the `deps` stage of `Dockerfile`.
What happens: `npm ci` runs `npm run download && node-gyp rebuild && npm run bundle`, which fetches `libzim_linux-x86_64-9.8.2-1.tar.gz` from `download.openzim.org` only. On a network that blocks that host, `npm ci` and the image build fail. In this VM the gate ran by building libzim 9.8.2 from the GitHub source tarball (`meson`, `ninja`, `libzstd-dev`, `liblzma-dev`, `libxapian-dev`, `libicu-dev`) and `node-gyp rebuild --libzim_local=true`; the Docker build on Foreman's side needs the host reachable or the same local build.
How found: `npm --prefix admin ci` after the upstream 1.35.3 merge, 2026-12-22.

## Three chat controller unit tests need a live MySQL
Where: `admin/tests/unit/ollama_controller_chat.spec.ts`; `OllamaController.chat` reads `rag.enabled`, `ai.autoThinking` and other keys through `KVStore.getValue`.
What happens: with no database the three tests fail with `connect ECONNREFUSED 127.0.0.1:3306`, so `npm --prefix admin test` needs MySQL with the `nomad` database migrated as well as Redis. Upstream's CI never runs the suite, which is also why its stubs lacked `getModelInfo` and two assertions encoded an older contract (fixed in this tree). Upstream-facing: the controller should take its settings through an injectable service so the unit tests stay unit tests.
How found: `node ace test` after the upstream 1.35.3 merge, 2026-12-22.

## `npm --prefix admin run test:unit` fails on every Japa spec file
Where: `admin/package.json` (`test:unit`, from upstream), `admin/tests/unit/`.
What happens: the script runs every `tests/unit/**/*.spec.ts` under plain `node --test`, but most of those files are Japa suites (`@japa/runner` refuses to load outside `japa.run`) and three node:test files import the Adonis logger, which needs a booted app. On this tree 38 of 105 files fail that way (18 on main before the December 2026 sprint, the rest are the sprint's new Japa specs); `node ace test`, the gate's `npm --prefix admin test`, runs all of them and passes. Upstream-facing: drop the script, or point it at `node ace test --suites unit`.
How found: `npm --prefix admin run test:unit` while bringing the sprint home, 2026-12-23.

## Updating does not turn off Dozzle actions on deployed hosts
Where: `install/update_nomad.sh` (`migrate_legacy_compose_file`), `install/sidecar-updater/update-watcher.sh` (`migrate_dozzle_shell_setting`), `install/management_compose.yaml` (`dozzle`).
What happens: the upstream merge ships `DOZZLE_ENABLE_ACTIONS=false` in the compose template (upstream: unauthenticated container stop and restart on the LAN). The update migrations flip only `DOZZLE_ENABLE_SHELL`, and `tests/repository_rename.test.mjs` asserts that `DOZZLE_ENABLE_ACTIONS=true` survives, so hosts installed before the merge keep the stop and restart buttons until the installer is rerun. Decision for Hermes: extend the migration to actions too (my pick, it matches the template), or leave deployed hosts as they are.
How found: reading the merged template and both migrations, 2026-12-22.
