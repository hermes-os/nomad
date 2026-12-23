# Keeping Nomad Updated

Nomad works best when it's kept current while you have internet, so it's ready with the latest software and content the next time you go offline. This page explains what can be updated, how to do it on demand, and how to let Nomad handle it for you automatically.

---

## The three kinds of updates

There are three separate things that can be updated, and you control each one independently:

1. **Software (the core)** — Nomad itself: this web app, new features, bug fixes, and security improvements.
2. **Apps** — the installable apps from the [Supply Depot](/supply-depot) (Kiwix, the AI Assistant, and any others you've added).
3. **Content** — your offline material: Wikipedia and other Kiwix libraries, and downloaded map regions.

You can update any of these on demand, or set any of them to update automatically.

---

## Updating on demand

To check for and install updates yourself:

1. Go to **[Settings → Updates](/settings/update)**.
2. If a software update is available, click **Start Update**. Nomad downloads the update and restarts (usually 2–5 minutes).
3. Apps are updated from their card in the [Supply Depot](/supply-depot): a card shows **Update available** when a newer version is out, and the app's **Manage** menu offers **Update to** that version.
4. For content, click **Check for Content Updates** on the same Updates page. It lists the installed libraries and map regions that have a newer version, and you can update them one at a time or all at once.

If a software or app update ever fails, Nomad is designed to recover gracefully. If the new version cannot be downloaded, the current version keeps running. Once a new software version is downloaded, Nomad waits up to 5 minutes for it to pass its health check; if it does not, Nomad starts the previous version again, and the Updates page says the update failed. If an app's new container fails to start or does not stay running, Nomad rolls back to the version that was working.

---

## Automatic updates

Nomad can keep itself current without you having to remember to check. **Automatic updates are opt-in and off by default** — nothing updates on its own until you turn it on. You manage all of it from **Settings → Updates**.

A few things are true across all three:

- **You choose a time window.** Automatic updates only run during the hours you set, so they never interrupt you mid-use.
- **Major versions are never automatic.** Only minor and patch updates apply on their own; a big version jump always waits for you to do it manually, on purpose.
- **Safety checks come first.** Before applying anything, Nomad confirms there's enough disk space and that no other update, download, or install is already in progress.
- **Being offline is harmless.** If Nomad can't reach the internet to check, it simply skips that round and tries again later.

### Automatic software (core) updates

Turn this on from **Settings → Updates**. When enabled, Nomad updates its own core to newer releases within the same major version, during your chosen window, after a configurable **cool-off** period (so a brand-new release has time to prove itself before your server takes it). The same page shows the toggle, the window, the cool-off setting, and live status. If updates fail repeatedly for a real reason, Nomad turns the feature back off and lets you know rather than retrying forever.

### Automatic app updates

App auto-updates are opt-in at **two levels**: a master switch in **Settings → Updates**, *and* a per-app **Auto-update** switch in each app's **Manage** menu in the [Supply Depot](/supply-depot). Both have to be on for an app to update itself; until the master switch is on, that menu item reads **App auto-updates off — open Settings**. Custom apps you add yourself have no such switch: update them from their **Manage** menu. App updates share the same update window and cool-off as the core, apply only minor and patch versions, and back off automatically for any individual app that keeps failing.

### Automatic content updates

Installed Wikipedia/ZIM libraries and map regions can refresh themselves too. Because content downloads are large (often many gigabytes), content updates run in their **own window** (overnight by default) with an optional **data cap** (none by default), separate from the software and app schedule. Nomad checks the upstream Kiwix and map catalogs directly, and when a Wikipedia library is replaced with a newer version, it keeps the AI Knowledge Base in sync automatically.

---

## Early Access Channel

Want new features before they reach the stable release? Turn on **Enable Early Access** on the [Updates](/settings/update) page to receive release-candidate builds. Early-access builds may contain rough edges — you can switch back to stable at any time.

---

## Before you go offline

Whatever you choose, the habit that matters most is simple: **update while you still have internet.** Whether you do it by hand or let automatic updates handle it, make sure your software and content are current before you head somewhere without a connection. When you're offline, you'll have the last synced versions of everything ready to go.

**[Open Updates →](/settings/update)** · **[See what's new in each version →](/docs/release-notes)**
