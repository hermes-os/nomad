# Contributing to Nomad

Thank you for your interest in contributing to Nomad! Please read this guide fully before getting started — it will save you (and the maintainers) a lot of time.

Nomad is an independently maintained fork of [Project NOMAD](https://github.com/Crosstalk-Solutions/project-nomad) by Crosstalk Solutions. It keeps the upstream architecture and conventional commits so that changes can flow back upstream.

> **Note:** Acceptance of contributions is not guaranteed. All contributions are evaluated based on quality, relevance, and alignment with the project's goals. The maintainers of Nomad reserve the right to accept, deny, or modify any contribution at their sole discretion.

---

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Before You Start](#before-you-start)
- [Getting Started](#getting-started-with-contributing)
- [Development Workflow](#development-workflow)
- [UI Consistency](#ui-consistency)
- [Commit Messages](#commit-messages)
- [Release Notes](#release-notes)
- [Versioning](#versioning)
- [Publishing a release](#publishing-a-release)
- [Delivery](#delivery)
- [Feedback & Community](#feedback--community)

---

## Code of Conduct

Please read and review our full [Code of Conduct](https://github.com/hermes-os/nomad/blob/main/CODE_OF_CONDUCT.md) before contributing. In short: please be respectful and considerate in all interactions with maintainers and other contributors.

We are committed to providing a welcoming environment for everyone. Disrespectful or abusive behavior will not be tolerated.

---

## Before You Start

**Open an issue first.** Before writing any code, please [open an issue](../../issues/new) to discuss your proposed change. This helps avoid duplicate work and ensures your contribution aligns with the project's direction.

When opening an issue:
- Use a clear, descriptive title
- Describe the problem you're solving or the feature you want to add
- If it's a bug, include steps to reproduce it and as much detail about your environment as possible
- Ensure you redact any personal or sensitive information in any logs, configs, etc.

**Changes that belong upstream.** A fix or feature that is not specific to this fork (its install paths, identifiers, migration or branding) should be proposed to [Project NOMAD](https://github.com/Crosstalk-Solutions/project-nomad) following its own CONTRIBUTING.md, so that every Nomad user benefits. Such a change still lands here first; note it in `issues.md` so it can be raised upstream.

---

## Getting Started with Contributing
**Please note**: this is the Getting Started guide for developing and contributing to Nomad, NOT [installing Nomad](https://github.com/hermes-os/nomad/blob/main/README.md) for regular use!

### Prerequisites

- A Debian-based OS (Ubuntu 26.04 LTS recommended)
- `sudo`/root privileges
- Docker installed and running
- A stable internet connection (required for dependency downloads)
- Node.js 24 (see `.mise.toml`) for frontend/admin work

### Clone

```bash
git clone https://github.com/hermes-os/nomad.git
cd nomad
```

### Avoid Installing a Release Version Locally
Because Nomad relies heavily on Docker, we actually recommend against installing a release version of the project on the same local machine where you are developing. This can lead to conflicts with ports, volumes, and other resources. Instead, you can run your development version in a separate Docker environment while keeping your local machine clean. It certainly __can__ be done, but it adds complexity to your setup and workflow. If you choose to install a release version locally, please ensure you have a clear strategy for managing potential conflicts and resource usage.

---

## Development Workflow

1. **Work on `main`.** There are no feature branches.

2. **Make your changes.** Follow existing code style and conventions. Test your changes locally against a running Nomad instance.

3. **If you touched the AI Assistant or RAG, measure it.** Anything affecting
   chunking, embedding, retrieval, reranking, thresholds, the system prompts, or
   context assembly should be backed by numbers rather than a spot check —
   "it seemed better in the chat window" is how a regression ships. From `admin/`:

   ```bash
   node ace eval:corpus --ingest        # once; safe, never touches your real knowledge base
   node ace eval:retrieval --ablate     # seconds, deterministic, no chat model
   node ace eval:generation --model=<your model> --all-modes
   ```

   Include the before/after numbers in your commit message. See
   [`admin/tests/eval/README.md`](admin/tests/eval/README.md) for what the
   metrics mean, how the three generation modes separate a code bug from a model
   that is simply too small, and the harness's known limitations.

4. **Run the checks** from the repository root before you commit:
   ```bash
   npm test
   npm run check:branding
   npm --prefix admin ci        # first run in a fresh checkout only
   npm --prefix admin test
   npm --prefix admin run lint:changed
   npm --prefix admin run typecheck
   npm --prefix admin run build
   ```
   `npm test` also runs the translate sidecar's Python tests in `install/nomad-translate/`, and skips them when `python3` is not installed. `npm --prefix admin test` runs `node ace test` and then the scripts in `admin/tests/standalone/`; export the values in `admin/.env.example` first, and have Redis and MySQL running on those ports with the `nomad` database migrated. To run one spec, use `npm --prefix admin run test:ace -- unit --files tests/unit/NAME.spec.ts`.

   `npm --prefix admin run lint:changed` is the lint check. It lints the `.ts` and `.tsx` files under `admin/` that your change adds, changes or renames, untracked files included, and compares each with its copy at the merge-base of `HEAD` and `origin/main` (set `LINT_BASE` to a commit to compare with another one). It fails when a file has more errors of any one rule than it had there. Warnings do not count, and a new file has to be fully clean. Prettier errors count only in files that were prettier-clean at the base: much of the code from upstream is formatted differently, and this fork keeps upstream's formatting so that changes can flow back, so do not reformat a file you only touch. The full `npm --prefix admin run lint` still lints everything and fails on upstream's own errors, so it is not part of the checks.

   `install/` scripts run as root and manage host services. Never execute them on a development machine; test them only in an isolated Debian environment. The tests in `install/tests/`, which `npm test` runs, are safe: each works in a temp directory and replaces every command that would change the host, such as `docker`, `sudo` and `curl`, with a stub.

5. **Add release notes** (see [Release Notes](#release-notes) below) and an entry under `## Unreleased` in the root `CHANGELOG.md`, in the same commit. Do not add a release heading.

6. **Commit your changes** using [Conventional Commits](#commit-messages).

---

## UI Consistency

Nomad's guiding principle is that **user-friendliness is paramount**: a control that looks or behaves differently from the rest of the app reads as broken to a non-technical user. New frontend (inertia/React) work should be visually and behaviorally uniform with what is already there. Before adding a UI element, look at its neighbors and reuse the shared building blocks rather than hand-rolling a one-off.

**Reuse the shared components** in `admin/inertia/components/` (and `.../components/inputs/`):

| Need | Use | Not |
|------|-----|-----|
| Binary on/off setting | `Switch` | a raw `<input type="checkbox">` |
| Explanatory hover help | `InfoTooltip` | a raw `title=` attribute or a bespoke tooltip |
| Modal / confirmation dialog | `StyledModal` | a hand-built overlay |
| Text field | `Input` | a bare `<input>` |
| Section heading | `StyledSectionHeader` | ad-hoc heading markup |

Grep for an existing component before building a new one.

**Match the neighbors.** Copy the exact classes and conventions of adjacent elements:

- **Labels:** match punctuation and casing of sibling labels. If the field beside yours reads `Model:` (with a colon), yours should read `Thinking:`, not `Thinking`. Reuse the same typography tokens (e.g. `text-sm text-text-secondary`).
- **Theme:** use design tokens (`text-*`, `bg-*`, `border-*`) so the element works in light and dark mode. Never hardcode colors.
- **Placement:** make sure popovers and tooltips are not clipped or crushed against a viewport edge, including when the trigger sits near an edge of the screen.

**When a raw control is fine.** These conventions are about matching intent, not banning primitives. A raw checkbox is appropriate for a multi-select list or a consent box; radio groups and native selects are fine where a shared component does not exist. The point is to reach for the shared component when your case matches its intent (a binary setting toggle should be a `Switch`), not to eliminate primitives.

**Test UI changes in a real browser.** Most of these conventions are judgment calls that tooling cannot fully enforce, so the single most important habit is to load your change in a browser against a running instance before submitting. Several classes of issue (clipped or cramped tooltips, layout breaking at different window widths, blank-screen render errors) are invisible to type-checking and only show up when you actually look at the page. Check the states that should appear *and* the states that should be hidden, and try more than one window width when layout or positioning is involved.

---

## Commit Messages

This project uses [Conventional Commits](https://www.conventionalcommits.org/). All commit messages must follow this format:

```
<type>(<scope>): <description>
```

**Common types:**

| Type | When to use |
|------|-------------|
| `feat` | A new user-facing feature |
| `fix` | A bug fix |
| `docs` | Documentation changes only |
| `refactor` | Code change that isn't a fix or feature and does not affect functionality |
| `chore` | Build process, dependency updates, tooling |
| `test` | Adding or updating tests |

**Scope** is optional but encouraged — use it to indicate the area of the codebase affected (e.g., `api`, `ui`, `maps`).

**Examples:**
```
feat(ui): add dark mode toggle to the app bar
fix(api): resolve container status not updating after restart
docs: update hardware requirements in README
chore(deps): bump docker-compose to v2.24
```

---

## Release Notes

Human-readable release notes live in [`admin/docs/release-notes.md`](admin/docs/release-notes.md) and are displayed directly in the Nomad admin app. Also add an entry under `## Unreleased` in the root `CHANGELOG.md`, in the same commit. Do not add a release heading.

When your changes include anything user-facing, **add a summary to the `## Unreleased` section** at the top of that file under the appropriate heading:

- **Features** — new user-facing capabilities
- **Bug Fixes** — corrections to existing behavior
- **Improvements** — enhancements, refactors, docs, or dependency updates

Use the format `- **Area**: Description` to stay consistent with existing entries.

**Example:**
```markdown
## Unreleased

### Features
- **Maps**: Added support for downloading South America regional maps

### Bug Fixes
- **AI Chat**: Fixed document upload failing on filenames with special characters
```

> When a release is published, the `## Unreleased` sections get the version and date (see [Publishing a release](#publishing-a-release)). You do not need to do this manually.

---

## Versioning

This project uses [Semantic Versioning](https://semver.org/). Versions are managed in the root `package.json` and updated automatically by `semantic-release`. The `nomad` Docker image uses this version. The `admin/package.json` version stays at `0.0.0` and should not be changed manually.

---

## Publishing a release

Releases are published by Foreman, not as part of a change. The update check on the Updates page, automatic updates, the in-app updater, `install_nomad.sh` and `update_nomad.sh` all rely on this contract, so a release for version `X.Y.Z` has all of these parts:

1. **Release headings.** semantic-release sets `X.Y.Z` in the root `package.json`. Its `@semantic-release/github` plugin (`.releaserc.json`) also pushes the tag and publishes the GitHub release of part 3, so learn the version first with `npx semantic-release --dry-run --no-ci`, build and push the image of part 2, and only then run semantic-release. The `## Unreleased` entries in `admin/docs/release-notes.md` move under `## Version X.Y.Z - Month D, YYYY` (the heading `.github/scripts/finalize-release-notes.sh` writes), and the ones in `CHANGELOG.md` under the same heading.
2. **The admin image.** Build the root `Dockerfile` with the build argument `VERSION=X.Y.Z`, without a `v`. The image writes it to `/app/version.json`, and that is the version the admin reports and compares with the newest release. Push the image to `ghcr.io/hermes-os/nomad` as `X.Y.Z`, `vX.Y.Z` and `latest`. The install scripts, the in-app updater and automatic updates pull the `vX.Y.Z` tag; a new install that finds no release starts from `latest`, so `latest` must work with the compose template on `main`. The image keeps the compiled env schema at `/app/start/env.js`: `install_nomad.sh` and `update_nomad.sh` look in it for `REDIS_PASSWORD` to decide whether Redis gets a password, so new installs get one once `latest` is a release that reads it, and `tests/admin_image_contract.test.mjs` checks that the `Dockerfile` keeps the file there. A prerelease such as `X.Y.Z-rc.1` gets `X.Y.Z-rc.1` and `vX.Y.Z-rc.1`, never `latest`. `.github/workflows/build-primary-image.yml` builds these tags, with `tag_latest` on for a final release only, but GitHub Actions does not run on this repository, so the same build is run by hand.
3. **The tag and GitHub release.** The git tag `vX.Y.Z` and the GitHub release for it on `hermes-os/nomad`, which semantic-release creates, come after the image is pushed, so that nothing finds a release whose image is missing. The Updates page reads `/releases/latest`, or with Early Access the newest entry of the release list, and drops the `v` from its tag. The install scripts follow the `/releases/latest` redirect and accept only a tag of exactly the form `vX.Y.Z`. Automatic updates skip drafts and prereleases, wait out the cool-off from the release's publish time, and stay within the running major version. Publish a release candidate as a GitHub prerelease, so that only Early Access offers it.

---

## Delivery

Pushing, releasing, and deploying are done by Foreman (the coordinator) and are not part of making a change. Open an issue first for anything that changes upstream-facing behavior (see [Before You Start](#before-you-start)). This repository does not accept pull requests.

---

## Feedback & Community

Have questions or want to discuss ideas before opening an issue? Join the community:

- **Source:** [hermes-os/nomad](https://github.com/hermes-os/nomad) on GitHub
- **Upstream:** [Crosstalk-Solutions/project-nomad](https://github.com/Crosstalk-Solutions/project-nomad)
- **Discord:** [Join the Crosstalk Solutions server](https://www.projectnomad.us/discord) — the best place to get help, share your builds, and talk with other Nomad users
- **Website:** [www.projectnomad.us](https://www.projectnomad.us)
- **Benchmark Leaderboard:** [benchmark.projectnomad.us](https://benchmark.projectnomad.us)

---

*Nomad is licensed under the [Apache License 2.0](LICENSE).*
