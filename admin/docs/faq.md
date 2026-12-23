# Frequently Asked Questions

## General Questions

### What is Nomad?
Nomad is a personal server that gives you access to knowledge, education, and AI assistance without requiring an internet connection. It runs on your own hardware, keeping your data private and accessible anytime.

### Do I need internet to use Nomad?
No — that's the whole point. Once your content is downloaded, everything works offline. You only need internet to:
- Download new content
- Update the software
- Sync the latest versions of Wikipedia, maps, etc.

### What operating system does Nomad need?
Debian-based Linux. **Ubuntu 26.04 LTS is what we recommend and test on** for new installs.

Ubuntu 24.04 LTS and Debian 12 are also supported, so there is no need to reinstall if you are already on one of those. Windows users can follow the [WSL2 guide](https://www.projectnomad.us/install/wsl2), which is community-supported.

macOS and non-Debian distributions like Fedora or Arch are not officially supported. Nomad does not need a desktop environment, so Ubuntu Server is a fine choice if you are comfortable at the terminal.

For a full walkthrough including the Ubuntu install itself, see the [Installation Guide](https://www.projectnomad.us/install).

### What hardware do I need?
Nomad is designed for capable hardware, especially if you want to use the AI features. Recommended:
- Modern multi-core CPU (AMD Ryzen 7 with Radeon graphics is the community sweet spot)
- 16GB+ RAM (32GB+ for best AI performance)
- SSD storage: Nomad itself needs about 5GB, and about 25GB with the AI Assistant. Everything else is for the content you download: 250GB holds the AI Assistant with full Wikipedia, the Khan Academy courses and a few map regions, and 1TB or more leaves room for more models and libraries
- NVIDIA or AMD GPU recommended for faster AI responses

**For detailed build recommendations at three price points ($150–$1,000+), see the [Hardware Guide](https://www.projectnomad.us/hardware).**

### How much RAM do I need?

**Without the AI Assistant, the whole stack sits under 1GB.** Measured on a running
install: the Nomad admin app 241MB, MySQL 444MB, Redis 9MB, Kiwix 101MB, and the
knowledge base index 155MB. That is why 4GB is a real minimum rather than a
defensive one.

**The AI is the variable, and it is the model rather than Nomad.** Ollama idles at
roughly 1.2GB, and a model needs about its download size resident while it answers,
so an 8B model at ~4.6GB wants about that much on top. **8GB is workable for a small model, 16GB is comfortable, and 32GB is the recommendation if you want to run larger ones.**

Where that memory comes from depends on your hardware. With a discrete GPU the model
loads into VRAM and never touches system RAM, so VRAM is the number that limits which
models you can run. With an integrated GPU or no GPU at all, it comes out of system
RAM, which is why a CPU-only box needs more of it.

### How much storage do I need?

**To install Nomad itself: about 5GB, so leave 10GB free.** That covers the
Nomad admin app and its database, before any content. Adding the AI Assistant
brings the total to roughly 25GB, because Ollama and a general-purpose model are
both large.

After that it depends entirely on what you download:
- Full Wikipedia: ~95GB
- Khan Academy courses: ~50GB
- Medical references: ~500MB
- US state maps: ~2-3GB each
- AI models: 10-40GB depending on model

So 250GB is enough for the AI Assistant with full Wikipedia, the Khan Academy courses and a few map regions. Start with essentials and add more as needed.

---

## Content Questions

### How do I add more Wikipedia content?
1. Go to **Settings** (in the bar at the top, or in its menu on a small screen)
2. Click **Content Explorer**
3. Browse available Wikipedia packages
4. Click Download on items you want

You can also use the **Content Explorer** to browse all available ZIM content beyond Wikipedia.

### How do I add more educational courses?
1. Open **Kolibri**
2. Sign in as an admin
3. Go to **Device → Channels**
4. Browse and import available channels

### How current is the content?
Content is as current as when it was last downloaded. Wikipedia snapshots are typically updated monthly. Check the file names or descriptions for dates.

### Can I add my own files?
Yes — with the Knowledge Base. Upload PDFs, text files, and other documents to the [Knowledge Base](/knowledge-base), and the AI can reference them when answering your questions. This uses semantic search to find relevant information from your uploaded files.

For Kiwix content, Nomad uses standard ZIM files. For educational content, Kolibri uses its own channel format.

### What are curated collection tiers?
When selecting content in the Easy Setup wizard or Content Explorer, collections are organized into three tiers:
- **Essential** — Core content for the category (smallest download)
- **Standard** — Essential plus additional useful content
- **Comprehensive** — Everything available for the category (largest download)

This helps you balance content coverage against storage usage.

---

## AI Questions

### How do I use the AI chat?
1. Click **AI Assistant** on the home screen (or the name you gave your assistant), or go to [AI Chat](/chat)
2. Type your question or request
3. The AI responds in conversational style

The AI must be installed first — enable it during Easy Setup or install it from the [Supply Depot](/supply-depot) page.

### How do I upload documents to the Knowledge Base?
1. Go to **[Knowledge Base →](/knowledge-base)**
2. Upload your documents (PDFs, text files, etc.)
3. Documents are processed and indexed automatically
4. Ask questions in AI Chat — the AI will reference your uploaded documents when relevant

You can also remove documents from the Knowledge Base when they're no longer needed.

Nomad's own documentation is added to the Knowledge Base automatically when the AI Assistant is installed, so you do not need to upload it.

### What is the System Benchmark?
The System Benchmark tests your hardware performance and generates a Nomad Score — a weighted composite of CPU, memory, disk, and AI performance. You can create a Builder Tag (a Nomad-themed identity like "Tactical-Llama-1234") and share your results with the [community leaderboard](https://benchmark.projectnomad.us).

Go to **[System Benchmark →](/settings/benchmark)** to run one.

### What is the Early Access Channel?
The Early Access Channel lets you opt in to receive release candidate builds with the latest features and improvements before they hit stable releases. You can enable or disable it from **Settings → Updates**. Early access builds may contain bugs — if you prefer stability, stay on the stable channel.

---

## Troubleshooting

### A feature isn't loading or shows a blank page

**Try these steps:**
1. Wait 30 seconds — some features take time to start
2. Refresh the page (Ctrl+R or Cmd+R)
3. Go back to the home screen and try again
4. Check the app's card in the [Supply Depot](/supply-depot) to see whether it is running
5. Try restarting the app from its **Manage** menu in the Supply Depot

### Maps show a gray/blank area

The Maps feature requires downloaded map data. If you see a blank area:
1. Go to **Settings → Maps Manager**
2. Download map regions for your area
3. Wait for downloads to complete
4. Return to Maps and refresh

### ERROR: Failed to load the XML library file '/data/kiwix-library.xml'

This usually means the Information Library service started before its Kiwix library index was fully initialized.

Try this recovery flow:
1. Go to **[Supply Depot](/supply-depot)**
2. Stop **Information Library (Kiwix)**
3. Wait 10-15 seconds, then start it again
4. If the error persists, choose **Force Reinstall** from the Information Library's **Manage** menu on the same page. Your downloaded libraries are kept: they live in Nomad's storage folder, which Force Reinstall does not touch

After restart/reinstall completes, refresh the Information Library page.

### AI responses are slow

Local AI requires significant computing power. To improve speed:
- **Add a GPU** — An NVIDIA GPU with the NVIDIA Container Toolkit can improve AI speed by 10-20x or more
- Close other applications on the server
- Ensure adequate cooling (overheating causes throttling)
- Consider using a smaller/faster AI model if available

### How do I enable GPU acceleration for AI?

Nomad automatically detects NVIDIA GPUs when the NVIDIA Container Toolkit is installed on the host system. To set up GPU acceleration:

1. **Install an NVIDIA GPU** in your server (if not already present)
2. **Install the NVIDIA Container Toolkit** on the host — follow the [official installation guide](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html)
3. **Reinstall the AI Assistant** — Go to [Supply Depot](/supply-depot), find the AI Assistant, and choose **Force Reinstall** from its **Manage** menu

Nomad will detect the GPU during installation and configure the AI to use it automatically. You'll see "NVIDIA container runtime detected" in the installation progress.

**Tip:** Run a [System Benchmark](/settings/benchmark) before and after to see the difference. GPU-accelerated systems typically see 100+ tokens per second vs 10-15 on CPU only.

### I added/changed my GPU but AI is still slow

When you add or swap a GPU, Nomad needs to reconfigure the AI container to use it:

1. Make sure the **NVIDIA Container Toolkit** is installed on the host
2. Go to **[Supply Depot](/supply-depot)**
3. Find the **AI Assistant** and choose **Force Reinstall** from its **Manage** menu

Force Reinstall recreates the AI container with GPU support enabled. Your downloaded models are kept, because they live in Nomad's storage folder rather than in the container. Without this step, the AI continues to run on CPU only.

### I see a "GPU Not Accessible to AI Assistant" warning

Nomad checks whether your GPU is actually accessible inside the AI container. If a GPU is detected on the host but isn't working inside the container, you'll see a warning banner on the **System** page and on the AI Assistant's own page in Settings, which carries the name you gave your assistant. Click the **"Fix: Reinstall AI Assistant"** button (on the assistant's page it uses that name too) to recreate the container with proper GPU access. This preserves your downloaded AI models. On an AMD GPU that ROCm does not support out of the box, the button reads **"Fix: Set GFX Override"** instead: enter the GFX version it suggests, and Nomad recreates the container with it, keeping your models.

### AI Chat not available

The AI Chat page requires the AI Assistant to be installed first:
1. Go to **[Supply Depot](/supply-depot)**
2. Install the **AI Assistant**
3. Wait for the installation to complete
4. The AI Chat will then be accessible from the home screen or [Chat](/chat)

### Knowledge Base upload stuck

If a document upload appears stuck in the Knowledge Base:
1. Check that the AI Assistant is running in the **[Supply Depot](/supply-depot)**
2. Large documents take time to process — wait a few minutes
3. Try uploading a smaller document to verify the system is working
4. Open the Knowledge Base panel in [AI Chat](/chat): it shows each file's status, and a file marked Failed or Stalled has a **Retry** button

### Benchmark won't submit to leaderboard

To share results with the community leaderboard:
- You must run a **Full Benchmark** (not System Only or AI Only)
- The benchmark must include AI results (AI Assistant must be installed and working)
- Your score must be higher than any previous submission from the same hardware

If submission fails, check the error message for details.

### "Service unavailable" or connection errors

The service might still be starting up. Wait 1-2 minutes and try again.

If the problem persists:
1. Go to the **[Supply Depot](/supply-depot)**
2. Find the app's card
3. Open its **Manage** menu and choose **Restart**
4. Wait 30 seconds, then try again

### Downloads are stuck or failing

1. Check your internet connection
2. Check the free space under **Storage Devices** in **[Settings → System](/settings/system)**
3. If storage is full, delete unused content
4. Cancel the stuck download and try again

### The server won't start

If you can't open Nomad at all:
1. Verify the server hardware is powered on
2. Check network connectivity
3. Try accessing directly via the server's IP address
4. Check server logs if you have console access

### "Unknown host name" (error 421)

Nomad answers only to names that belong to it. These always work, with or without a port:
- its IP addresses, such as `http://192.168.1.36:8080` (an IPv6 address goes in brackets, such as `http://[fd00::5]:8080`)
- `localhost`
- a name without dots, such as `http://nomad:8080`
- a name ending in `.local`, `.lan` or `.home.arpa`, such as `http://nomad.local:8080`
- the host in the `URL` setting the installer wrote to `/opt/nomad/compose.yml`

Opened under any other name, Nomad shows a short "Unknown host name" page that names the refused name, and API calls get the same message as JSON, both with HTTP status 421. This stops a website you visit from using your browser to read and change Nomad by pointing its own name at Nomad's address (DNS rebinding).

To open Nomad under another name, such as your reverse proxy's name or a Tailscale MagicDNS name, list it in `NOMAD_ALLOWED_HOSTS` in the admin service of `/opt/nomad/compose.yml`, right below `URL`. Separate names with commas; capitals and ports do not matter, and a URL such as `https://nomad.example.com` counts by its name:

```yaml
      - NOMAD_ALLOWED_HOSTS=nomad.example.com,nomad.tail1234.ts.net
```

An entry Nomad cannot read as a name, such as a wildcard, is ignored, and the admin's log names it. Then recreate the admin so it reads the change:

```bash
sudo docker compose -p nomad -f /opt/nomad/compose.yml up -d admin
```

A reverse proxy that sends its own name in `X-Forwarded-Host` needs that name listed too. If your `compose.yml` has no `NOMAD_ALLOWED_HOSTS` line, add it yourself, or let the update script add an empty one: fetch the current script first, because the copy in `/opt/nomad` is the one your installer saved (`sudo curl -fsSL https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/update_nomad.sh -o /opt/nomad/update_nomad.sh`), then run `sudo bash /opt/nomad/update_nomad.sh`. Listing a name does not make Nomad safe to put on the internet: it still has no login, so keep it on a network you trust.

### A custom app can't reach another app

Custom apps run on their own Docker network, `nomad_custom_apps`, so container names such as `nomad_ollama` or `nomad_mysql` do not resolve inside them. Point the custom app at your Nomad's LAN address and the other app's host port instead, such as `http://192.168.1.36:11434` for Ollama. The same goes the other way: a Nomad setting that names a custom app by its container name, such as the AI Assistant's remote Ollama URL set to `http://nomad_custom_llamacpp:8080`, needs your Nomad's LAN address and that app's host port instead (`http://192.168.1.36:8080`). The [Supply Depot Apps](/docs/supply-depot-apps) guide explains this under "Bringing your own app".

### I forgot my Kolibri password

Kolibri passwords are managed separately:
1. If you're an admin, you can reset user passwords in Kolibri's user management
2. If you forgot the admin password, you may need to reset it via command line (contact your administrator)

---

## Updates and Maintenance

### How do I update Nomad?
1. Go to **Settings → Updates**
2. If an update is available, click **Start Update**
3. The system will download updates and restart automatically
4. This typically takes 2-5 minutes

### Should I update regularly?
Yes, while you have internet access. Updates include:
- Bug fixes
- New features
- Security improvements
- Performance enhancements

### Can Nomad update itself automatically?
Yes. Nomad can keep its software, its installed apps, and its content current on its own. Automatic updates are **opt-in and off by default** — you turn on what you want from **Settings → Updates** (and, for catalog apps, a per-app **Auto-update** switch in the app's **Manage** menu in the Supply Depot). They only run inside a time window you choose, after safety checks, and never apply major version jumps automatically. See the **[Updates guide](/docs/updates)** for a full walkthrough.

### How do I update content (Wikipedia, etc.)?
Content updates are separate from software updates:
1. Go to **[Settings → Updates](/settings/update)**
2. Under **Manual Content Updates**, click **Check for Content Updates**
3. Update the libraries and map regions it lists, one at a time or all at once

You can also turn on **automatic content updates** so installed Wikipedia/ZIM libraries and map regions refresh on their own overnight — see the [Updates guide](/docs/updates).

Tip: New Wikipedia snapshots are released approximately monthly.

### What happens if an update fails?
The system is designed to recover gracefully. If an update fails:
1. If the new version could not be downloaded, the current version keeps running. A software update whose new version does not pass its health check within 5 minutes is rolled back to the previous version, and so is an app update whose new container does not start or does not stay running
2. Try the update again later from **Settings → Updates**, and open **View Update Logs** while it runs to see where it stops

### Command-Line Maintenance

For advanced troubleshooting or when you can't access the web interface, Nomad includes helper scripts in `/opt/nomad`:

**Start all services:**
```bash
sudo bash /opt/nomad/start_nomad.sh
```

**Stop all services:**
```bash
sudo bash /opt/nomad/stop_nomad.sh
```

**Update Nomad:**
```bash
sudo bash /opt/nomad/update_nomad.sh
```
*Note: This updates Nomad's admin app and the containers that support it, such as its database, not individual apps. Update apps through the web interface.*

New installations give Redis, the admin app's job queue, a random password, as they do for the database, once the admin version they install can use it; until then Redis runs without one, and the installer says so. On an installation whose `compose.yml` has none, or leaves `REDIS_PASSWORD` empty in both services, this script adds one, but only once the admin version it runs can use it; until then, or when it cannot check the admin version, it says so, and Redis keeps running without a password. The copy of this script in `/opt/nomad` is the one your installer saved, so fetch the current one before you run it: `sudo curl -fsSL https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/update_nomad.sh -o /opt/nomad/update_nomad.sh`. The in-app update does not add one. If your `compose.yml` has its own Redis settings, the script leaves them alone and says how to get a password: stop Nomad and run the installer again, which also replaces any other manual edits to that file.

**Uninstall Nomad:**
```bash
curl -fsSL https://raw.githubusercontent.com/hermes-os/nomad/refs/heads/main/install/uninstall_nomad.sh -o uninstall_nomad.sh
sudo bash uninstall_nomad.sh
```
*Warning: This removes all of Nomad's containers and cannot be undone. It then asks whether to delete `/opt/nomad`, which holds your content and data; answer no to keep them.*

---

## Privacy and Security

### Is my data private?
Yes. Nomad runs on your own hardware, and Nomad itself has no analytics or tracking. Your AI conversations, Knowledge Base documents, notes and searches of your library stay on your server. Nomad does fetch public update and content catalogues when you open some pages, and Content Explorer sends what you search for to the Kiwix catalogue. On new installations the usage beacon and automatic release check of the bundled log viewer (Dozzle) are turned off; the Legal Notices page says how to check an older one. The **[Legal Notices](/settings/legal)** page in Settings lists every network call and when it happens.

### Can others access my server?
By default, Nomad is accessible on your local network. It has no login, so anyone on the same network can use every page, including Settings. Run it only on a network you trust: Nomad is not designed to be exposed directly to the internet.

Nomad also answers only to its IP addresses and to names that belong on a local network (see "Unknown host name" (error 421) under Troubleshooting above). That stops a trick by which a website you visit could use your browser to read and change Nomad (DNS rebinding), but it is not a login and does not make Nomad safe to expose to the internet.

### Does the AI send data anywhere?
No. The AI runs locally and your conversations are not sent to any external service. The one exception is your own choice: if you point the AI Assistant at another host in its settings, your chats go to that host. The AI chat is built into Nomad, so there's no separate service to configure.

---

## Getting More Help

### The AI can help
Try asking a question in [AI Chat](/chat). The local AI can answer questions about many topics, including technical troubleshooting. Nomad adds its own documentation to the Knowledge Base when the AI Assistant is installed, so it can also help with Nomad-specific questions.

### Check the documentation
You're in the docs now. Use the menu to find specific topics.

### Join the community
Get help from other Nomad users on **[Discord](https://www.projectnomad.us/discord)**.

### Release Notes
See what's changed in each version: **[Release Notes](/docs/release-notes)**
