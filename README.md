<div align="center">
<img src="admin/public/nomad-primary.svg" width="200" alt="Nomad"/>

# Nomad
### Knowledge That Never Goes Offline

[![Website](https://img.shields.io/badge/Website-projectnomad.us-blue)](https://www.projectnomad.us)
[![Discord](https://img.shields.io/badge/Discord-Join%20Community-5865F2)](https://www.projectnomad.us/discord)
[![Benchmark](https://img.shields.io/badge/Benchmark-Leaderboard-green)](https://benchmark.projectnomad.us)

</div>

---

> Nomad is an independently maintained fork of [Project NOMAD](https://github.com/Crosstalk-Solutions/project-nomad) by Crosstalk Solutions. It tracks upstream releases, keeps the upstream architecture, and ships under the name Nomad with its own install paths and container image.

Nomad is a self-contained, offline-first knowledge and education server packed with critical tools, knowledge, and AI to keep you informed and empowered — anytime, anywhere.

## Installation & Quickstart
Nomad can be installed on any Debian-based operating system (we recommend Ubuntu 26.04 LTS; 24.04 LTS and Debian 12 are also supported). Installation is completely terminal-based, and all tools and resources are designed to be accessed through the browser, so there's no need for a desktop environment if you'd rather setup Nomad as a "server" and access it through other clients.

**Before you start:** Nomad itself needs about **5 GB of disk and under 1 GB of RAM**. The offline content you add afterwards is what actually fills a drive, and the AI Assistant is what drives the memory requirement up. See [Device Requirements](#device-requirements) for both, and the [FAQ](https://www.projectnomad.us/docs/faq) for individual content sizes.

*Note: sudo/root privileges are required to run the install script*

### Quick Install (Debian-based OS Only)
```bash
sudo apt-get update && \
sudo apt-get install -y curl && \
curl -fsSL https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/install_nomad.sh \
  -o install_nomad.sh && \
sudo bash install_nomad.sh
```

Nomad is now installed on your device! Open a browser and navigate to `http://localhost:8080` (or `http://DEVICE_IP:8080`) to start exploring!

For a complete step-by-step walkthrough (including Ubuntu installation), see the [Installation Guide](https://www.projectnomad.us/install). For Windows users, see the [WSL2 install guide](https://www.projectnomad.us/install/wsl2) — community-supported path covering native Docker and Docker Desktop install routes.

### Advanced Installation
For more control over the installation process, copy and paste the [Docker Compose template](https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/management_compose.yaml) into `/opt/nomad/compose.yml` (the in-app updater looks for it there) and customize it to your liking (be sure to replace any `replaceme` placeholders with your actual values; `DB_PASSWORD` and `MYSQL_PASSWORD` take the same value). `REDIS_PASSWORD`, in the admin and redis services, is empty in the template, which runs Redis without a password. To give Redis one, put the same value, letters and digits only, in both, but only with an admin image that reads `REDIS_PASSWORD`: an admin published before the Redis password cannot send it and fails to reach Redis. `update_nomad.sh` fills both in for you once the admin can use one. The template builds the updater and disk-collector images from this repository's `install/sidecar-updater/` and `install/sidecar-disk-collector/` folders, so copy both folders into `/opt/nomad` too. Then, run `docker compose up -d` in `/opt/nomad` to start Nomad and its dependencies. Note: this method is recommended for advanced users only, as it requires familiarity with Docker and manual configuration before starting.

## How It Works
Nomad is a management UI and API that orchestrates a collection of containerized tools and resources via [Docker](https://www.docker.com/). It handles installation, configuration, and updates for everything — so you don't have to.

**Built-in capabilities include:**
- **AI Chat with Knowledge Base** — local AI chat powered by [Ollama](https://ollama.com/) or you can use OpenAI API compatible software such as LM Studio or llama.cpp, with document upload and semantic search (RAG via [Qdrant](https://qdrant.tech/))
- **Information Library** — offline Wikipedia, medical references, ebooks, and more via [Kiwix](https://kiwix.org/)
- **Education Platform** — Khan Academy courses with progress tracking via [Kolibri](https://learningequality.org/kolibri/)
- **Offline Maps** — downloadable regional maps via [ProtoMaps](https://protomaps.com)
- **Data Tools** — encryption, encoding, and analysis via [CyberChef](https://gchq.github.io/CyberChef/)
- **Notes** — local note-taking via [FlatNotes](https://github.com/dullage/flatnotes)
- **System Benchmark** — hardware scoring with a [community leaderboard](https://benchmark.projectnomad.us)
- **Supply Depot** — a one-click app catalog (PDF tools, file browser, e-book library, password manager, and more) plus the ability to run your own custom Docker containers
- **Automatic Updates** — opt-in, hands-off updates for the core software, installed apps, and offline content, on a schedule you control
- **Easy Setup Wizard** — guided first-time configuration with curated content collections

Nomad also includes built-in tools like a Wikipedia content selector, ZIM library manager, and content explorer.

## What's Included

| Capability | Powered By | What You Get |
|-----------|-----------|-------------|
| Information Library | Kiwix | Offline Wikipedia, medical references, survival guides, ebooks |
| AI Assistant | Ollama + Qdrant | Built-in chat with document upload and semantic search |
| Education Platform | Kolibri | Khan Academy courses, progress tracking, multi-user support |
| Offline Maps | ProtoMaps | Downloadable regional maps for offline viewing and search |
| Data Tools | CyberChef | Encryption, encoding, hashing, and data analysis |
| Notes | FlatNotes | Local note-taking with markdown support |
| System Benchmark | Built-in | Hardware scoring, Builder Tags, and community leaderboard |
| Supply Depot | Built-in | One-click app catalog + bring-your-own custom Docker containers |

## Device Requirements
While many similar offline survival computers are designed to be run on bare-minimum, lightweight hardware, Nomad is quite the opposite. To install and run the
available AI tools, we highly encourage the use of a beefy, GPU-backed device to make the most of your install.

At its core, however, Nomad is still very lightweight. For a barebones installation of the management application itself, the following minimal specs are required:

*Note: Nomad is not sponsored by any hardware manufacturer and is designed to be as hardware-agnostic as possible. The hardware listed below is for example/comparison use only*

#### Minimum Specs
- Processor: 2 GHz dual-core processor or better
- RAM: 4GB system memory (the whole stack without AI runs in under 1 GB)
- Storage: At least 5 GB free disk space (plan for 10 GB to install comfortably)
- OS: Debian-based (Ubuntu 26.04 LTS recommended)
- Stable internet connection (required during install only)

Adding the AI Assistant brings the install to roughly **25 GB**, because Ollama and a general-purpose model are both large, and a model needs about its download size in memory while it answers. That memory comes from VRAM if you have a discrete GPU and from system RAM if you do not, which is the single biggest reason the figures below are so much higher.

To run LLMs and other included AI tools:

#### Optimal Specs
- Processor: AMD Ryzen 7 or Intel Core i7 or better
- RAM: 32 GB system memory
- Graphics: NVIDIA RTX 3060 or AMD equivalent or better (more VRAM = run larger models)
- Storage: At least 250 GB free disk space (preferably on SSD)
- OS: Debian-based (Ubuntu 26.04 LTS recommended)
- Stable internet connection (required during install only)

**For detailed build recommendations at three price points ($150–$1,000+), see the [Hardware Guide](https://www.projectnomad.us/hardware).**

Again, Nomad itself is quite lightweight — it's the tools and resources you choose to install with Nomad that will determine the specs required for your unique deployment

#### Running AI models on a different host
By default, Nomad's installer will attempt to setup Ollama on the host when the AI Assistant is installed. However, if you would like to run the AI model on a different host, you can go to the settings of the AI assistant and input a URL for either an ollama or OpenAI-compatible API server (such as LM Studio).  
Note that if you use Ollama on a different host, you must start the server with this option: `OLLAMA_HOST=0.0.0.0`.  
Ollama is the preferred way to use the AI assistant, as it has features such as model download that OpenAI API does not support. So when using LM Studio, for example, you will have to use LM Studio to download models.
You are responsible for the setup of Ollama/OpenAI server on the other host.

## Frequently Asked Questions (FAQ)
For answers to common questions about Nomad, please see our [FAQ](FAQ.md) page.

## About Internet Usage & Privacy
Nomad is designed for offline usage. An internet connection is only required during the initial installation (to download dependencies) and if you (the user) decide to download additional tools and resources at a later time. Otherwise, Nomad does not require an internet connection. Nomad itself has no analytics or tracking. On new installations it turns off the usage beacon and automatic release check of the log viewer it bundles, Dozzle (`DOZZLE_NO_ANALYTICS=true` and `DOZZLE_RELEASE_CHECK_MODE=manual` in `/opt/nomad/compose.yml`); on an older installation, check that file and add whichever of the two lines is missing, then recreate Dozzle with `sudo docker compose -p nomad -f /opt/nomad/compose.yml up -d dozzle`. Re-running the installer also adds them (stop Nomad first with `sudo bash /opt/nomad/stop_nomad.sh`, or its port check refuses to run), but it replaces any other manual edits to that file. The **Legal Notices** page in Settings lists every network call Nomad makes and when: update checks, content catalogues, the connectivity test below, and the requests that only you can start, such as sharing a benchmark result.

To test internet connectivity, Nomad requests Cloudflare's utility endpoint, `https://1.1.1.1/cdn-cgi/trace`, the GitHub API and the Nomad API at the same time, and considers the connection online as soon as any of them responds. Any answer counts, an error page or a redirect included, and the check does not follow redirects. The GitHub and Nomad API endpoints are hosts the application already contacts for update checks, the AI model list and release-note subscriptions, and they keep a network that blocks `1.1.1.1` from producing a false "offline" report.

You can override the endpoint used for this check in two ways. The connectivity test URL can be configured from the UI under **Settings → Advanced** (stored locally on your instance), or you can set the `INTERNET_STATUS_TEST_URL` environment variable. When set, the environment variable always takes precedence over the UI-configured value. If neither is set, the built-in defaults above are used.

## About Security
By design, Nomad is intended to be open and available without hurdles — it includes no authentication. If you decide to connect your device to a local network after install (e.g. for allowing other devices to access its resources), you can block/open ports to control which services are exposed.

**Will authentication be added in the future?** Maybe. It's not currently a priority, but if there's enough demand for it, we may consider building in an optional authentication layer in a future release to support use cases where multiple users need access to the same instance but with different permission levels (e.g. family use with parental controls, classroom use with teacher/admin accounts, etc.). We have a suggestion for this on our public roadmap, so if this is something you'd like to see, please upvote it here: https://roadmap.projectnomad.us/posts/1/user-authentication-please-build-in-user-auth-with-admin-user-roles

For now, we recommend using network-level controls to manage access if you're planning to expose your Nomad instance to other devices on a local network. Nomad is not designed to be exposed directly to the internet, and we strongly advise against doing so. Anyone who can reach it can use every page, including Settings, so keep it on a network you trust.

Nomad answers only to the names it knows: its IP addresses, `localhost`, names without dots (`http://nomad:8080`), names ending in `.local`, `.lan` or `.home.arpa`, and the host in the `URL` setting. Under any other name it shows an "Unknown host name" page (HTTP 421), which keeps a website you visit from using your browser to read and change Nomad by pointing its own name at Nomad's address (DNS rebinding). To open Nomad under another name, such as a reverse proxy's name or a Tailscale MagicDNS name, list it in `NOMAD_ALLOWED_HOSTS` in the admin service of `/opt/nomad/compose.yml` (comma-separated, for example `NOMAD_ALLOWED_HOSTS=nomad.example.com,nomad.tail1234.ts.net`), then recreate the admin with `sudo docker compose -p nomad -f /opt/nomad/compose.yml up -d admin`. This is not a login, and it does not make Nomad safe to expose to the internet.

Custom apps you add in the Supply Depot run on their own Docker network, `nomad_custom_apps`, so they cannot reach the admin app, its MySQL database and Redis, or the catalog apps by container name. A custom app that needs another app uses your Nomad's LAN address and that app's port, like any other device on your network. Redis gets a password on new installations whose admin version can use it; until then it runs without one, and the installer says so. To add one to an installation once its admin can use it, fetch the current update script, which the installer saved in `/opt/nomad` when it ran, and run it: `sudo curl -fsSL https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/update_nomad.sh -o /opt/nomad/update_nomad.sh && sudo bash /opt/nomad/update_nomad.sh`.

## Contributing
Contributions are welcome and appreciated! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on how to contribute to the project.

### Testing Auto-Updates (Dry Run)

Nomad can automatically install **minor/patch** updates of itself during a configurable window, after a cool-off period, and only when pre-flight checks pass (sufficient disk for the new image, no downloads or app installs in progress). Major versions always require a manual update.

Because exercising this logic with real version bumps is impractical, an Ace command runs the **entire decision pipeline without ever triggering an update**. Run it from the `admin/` directory:

```bash
# 1) Deterministic scenario suite — no network, DB, or Docker required.
#    Proves every branch (major-only, cool-off, prerelease/draft, window wrap, …)
#    and exits non-zero on failure, so it's safe to wire into CI.
node ace auto-update:dry-run --scenarios

# 2) Simulate "what would happen if I were running 1.32.0 right now?"
#    against the LIVE GitHub releases feed and real pre-flight checks:
node ace auto-update:dry-run --current=1.32.0 --force-enabled

# 3) Fully offline simulation with a canned release list and a fixed clock:
node ace auto-update:dry-run --current=1.32.0 --force-enabled \
  --releases-file=./fixtures/releases.json --now=2026-06-04T21:00:00Z \
  --window-start=20:00 --window-end=23:00 --cooloff=72 --skip-preflight
```

It prints the resolved decision — current version, whether the clock is inside the window, the eligible target (if any), and pre-flight blockers — ending in a clear verdict such as `WOULD UPDATE → v1.33.2` or `WOULD NOT UPDATE (outside-window): …`. **No real update is ever requested.**

| Flag | Description |
|------|-------------|
| `--scenarios` | Run the built-in deterministic scenario suite and exit |
| `--current=<version>` | Simulate this currently-running version (e.g. `1.32.0`) |
| `--force-enabled` | Treat auto-update as enabled, ignoring the saved setting |
| `--cooloff=<hours>` | Override the cool-off period |
| `--window-start=<HH:MM>` / `--window-end=<HH:MM>` | Override the update window |
| `--now=<ISO timestamp>` | Simulate the clock at a specific time |
| `--releases-file=<path>` | Use a local JSON releases array instead of fetching GitHub (offline) |
| `--skip-preflight` | Bypass the Docker/disk/queue pre-flight checks |

## Community & Resources

- **Source:** [hermes-os/nomad](https://github.com/hermes-os/nomad) on GitHub
- **Upstream:** [Crosstalk-Solutions/project-nomad](https://github.com/Crosstalk-Solutions/project-nomad) - The project this fork tracks
- **Website:** [www.projectnomad.us](https://www.projectnomad.us) - Learn more about the project
- **Discord:** [Join the Community](https://www.projectnomad.us/discord) - Get help, share your builds, and connect with other Nomad users
- **Benchmark Leaderboard:** [benchmark.projectnomad.us](https://benchmark.projectnomad.us) - See how your hardware stacks up against other Nomad builds
- **FAQ:** [FAQ.md](FAQ.md) - Find answers to frequently asked questions
- **Community Add-Ons:** [admin/docs/community-add-ons.md](admin/docs/community-add-ons.md) - Third-party content packs built by the community

## License

Nomad is licensed under the [Apache License 2.0](LICENSE).

## Helper Scripts
Once installed, Nomad has a few helper scripts should you ever need to troubleshoot issues or perform maintenance that can't be done through the Nomad admin app. All of these scripts are found in Nomad's install directory, `/opt/nomad`

###

###### Start Script - Starts all installed project containers
```bash
sudo bash /opt/nomad/start_nomad.sh
```
###

###### Stop Script - Stops all installed project containers
```bash
sudo bash /opt/nomad/stop_nomad.sh
```
###

###### Update Script - Attempts to pull the latest images for the Nomad admin app and its dependencies (i.e. mysql) and recreate the containers. Note: this *only* updates those management containers. It does not update the installable application containers - that should be done through the Nomad admin app
```bash
sudo bash /opt/nomad/update_nomad.sh
```

###### Uninstall Script - Need to start fresh? Use the uninstall script to make your life easy. Note: this cannot be undone!
```bash
curl -fsSL https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/uninstall_nomad.sh -o uninstall_nomad.sh && sudo bash uninstall_nomad.sh
```
