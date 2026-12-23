# Release Notes

## Unreleased

### Features
- **Upstream**: Synced with upstream Project NOMAD 1.35.3 (December 2026). Everything released upstream between 1.29.0 and 1.35.3 is now in Nomad: the Supply Depot with custom apps, automatic core, app and content updates, offline Translate, the Drug Reference, Benchmark Score v2 with live telemetry, map markers, vision attachments and RAG citations in chat, the Kiwix catalog browser, and the OpenAPI reference. See the version sections below for the full list
- **Look and feel**: Nomad has a new, calmer look: a slim bar on every page, light cards instead of dark slabs, one warm palette in light and dark mode, and its own fonts
- **Typography**: Nomad now ships its own fonts (IBM Plex Sans and Plex Mono), so the interface looks the same on every device, with aligned numbers.
- **Add to Home Screen**: Nomad can be added to a phone or tablet home screen as an app, with its own icon and colours.
- **Navigation**: A slim bar at the top of every page takes you home and to Supply Depot, Easy Setup, Docs and Settings, switches between light and dark, and opens the AI chat when the assistant is installed.
- **Home**: Your apps now start right under the bar, with setup and settings in their own row below. A new install points you to Easy Setup.
- **About**: Settings has an About page with the version and the debug info to copy into a bug report.

### Bug Fixes
- **Install**: The update script stops before pulling images, and says to rerun the installer, when a compose file carried over from an upstream install pulls the updater or disk-collector sidecar as a prebuilt image; Nomad builds both on the host and publishes no such images
- **Benchmark**: Leaderboard submissions are signed with the key the upstream benchmark API currently accepts, so sharing a result works again
- **Settings**: Scheduled update checks now refresh release information instead of reading stale cached values
- **Security**: The settings API no longer exposes the Homebox API-key pepper. Upstream 1.35.3 let any client on the network read it or overwrite it, and overwriting it breaks every Homebox API key
- **Security**: Content update requests whose resource id or version would place the downloaded file outside content storage (including in a subdirectory that does not exist) are now rejected with an "Invalid resource id or version" error instead of being written to the requested path or failing mid-download
- **Security**: Nomad now refuses changes sent from other websites open in your browser. If you reach Nomad through a reverse proxy and saving fails with a 403 error, set `URL` to the address you use to open Nomad.
- **Custom Apps**: System folders, the root user's home folder, home folders themselves and the SSH keys, start-up files, other hidden files and bin folder in them, Docker's own data, the system's package database and Nomad's install folder, also under its old upstream name, can no longer be mounted into an app, even with Install anyway. Other folders inside a home folder, Nomad storage you moved into a hidden folder, and data drives still work.
- **Custom Apps**: If you moved Nomad's storage, saving an app that still points at the old storage folder shows a warning with the new folder to use.
- **Custom Apps**: If you moved Nomad's storage, editing an app or updating its image now mounts its folders from the new location, as installing it does, and no folder gets a doubled path when the new location is inside the old storage folder.
- **Custom Apps**: Adding an app whose name a leftover container still uses is refused with a message that names the container, and adding one whose install cannot start no longer leaves a card behind. Deleting an app whose container cannot be removed keeps the app instead of hiding a container that still runs. If saving an edit fails because an old copy of the container is in the way, the app is started again instead of being removed.
- **Custom Apps**: Apps with a read-only folder, such as MeshCore Web, can be edited and saved again.
- **Custom Apps**: The Add Custom App form warns while you type when the app name is already taken or held by a leftover container, instead of only after you click Install. The Display Name stops at 100 characters, the longest name Nomad accepts.
- **Custom Apps**: A volume path with a colon now gets a clear "Not allowed" explanation in the Add Custom App form instead of a general error.
- **Custom Apps**: Long "Not allowed" and warning messages wrap inside the form on phones, and the Memory and CPU limit fields have visible labels and keep to the range the server allows (at least 64 MB; 0.1 to 64 CPUs).
- **Maps**: Base map assets always come from the built-in source. A damaged or unexpected download leaves your current map styles in place.
- **Maps**: Map files downloaded from a link that carries a query string get a clean file name.
- **Errors**: Error pages no longer include the stack trace or request details, and they still show while the database is down instead of the raw error text. Those details stay in the logs.
- **Settings**: The remote AI server address is set on the AI models page only, and the internet test address cannot be a localhost or link-local address.
- **Settings**: An internet test address saved before localhost and link-local addresses were refused is now ignored, and the default test addresses are used instead.
- **Settings**: When Nomad refuses a setting, the page now says why instead of showing an error and then a success message.
- **Storage**: Temporary upload files no longer pile up in the system temp folder.
- **Install**: Re-running the installer keeps your database, settings and credentials, and moves the admin to the latest release when one can be reached (never to an older one, unless the version you run is no longer on the machine and cannot be downloaded again). It replaces the compose file and helper scripts. A relocated storage folder is kept; other manual edits to the compose file, such as changed ports, are lost: re-apply them after the installer finishes. An existing data directory is only set aside (never deleted) when no credentials can be reused.
- **Updates**: `docker compose up` no longer pulls a new admin image on its own, so bringing the stack back after a storage move or a recovery works offline. When a release is published, the installer and `update_nomad.sh` pin the admin to it and move it only forward, so a host on an early-access prerelease is not taken back to an older release, unless that prerelease is no longer on the machine and cannot be downloaded again.
- **Updates**: When an in-app update cannot download the new images (registry unreachable, missing image), Nomad stays on the installed version. Malformed release tags are refused before they reach the host.
- **Updates**: If the new version does not start, or does not pass its health check within 5 minutes, during an in-app update, Nomad goes back to the version you had and the Update page says the update failed instead of reporting success. An existing installation gets this updater when you re-run the installer.
- **Updates**: Re-running the installer downloads an early-access version again when its image is no longer on the machine, instead of replacing it with an older release. `update_nomad.sh` no longer fails when the version it names can no longer be downloaded, such as one kept from an upstream installation: it moves to the latest release instead, if one is published.
- **Install**: Re-running the installer now also updates the helpers that run in-app updates and read disk usage, which in-app updates do not replace.
- **Install**: The update script's closing message now shows the full path of the start script, and the install and update scripts call the app Nomad instead of Command Center.
- **System**: Drives and network shares whose name or mount point contains a space (for example a USB drive labelled "My Passport") now appear in disk usage instead of being left out or blanking the whole panel, and a network share that stops responding no longer holds up the disk figures.
- **System**: The core count is shown once, and the memory gauge and the Memory Allocation line show the same percentage.
- **Reliability**: The admin waits for the database to be ready before running migrations, so restarts and updates no longer log spurious migration failures.
- **Downloads and background jobs**: If the background worker crashes, it now starts again by itself. Before, downloads, embeddings and automatic updates stopped until the admin container restarted.
- **Updates**: Nomad's admin app stops at once when it is restarted or updated, instead of after a 10-second wait.
- **Apps**: A Docker restart no longer makes installed apps vanish from the dashboard or show as not installed, and installing an app refuses to replace a container that already exists.
- **Apps**: After an upgrade the app catalog shows current names, descriptions and versions, and apps you have not installed yet install the version the catalog pins.
- **Apps**: Two installs, updates, reinstalls or edits of the same app can no longer run at once; the second is refused. An app no longer stays stuck as installing when its install cannot start, or when Nomad restarts during an install, update or reinstall.
- **Apps**: An app is never updated to an older version, and an app reinstalled after a catalog change no longer offers its old version as an update.
- **AI Assistant**: Saving an edit to the AI Assistant in the Supply Depot keeps its GPU access and the settings Nomad installed it with, instead of moving the model to the CPU and turning Ollama's cloud features back on. If you edited it before this release, Force Reinstall restores them; your models are kept.
- **Updates**: An app whose install failed no longer holds back automatic Nomad updates.
- **Updates**: The Early Access switch no longer loses keyboard focus while it saves, and the small buttons on the Updates page are easier to tap on touch screens.
- **Content Updates**: Being offline during a check, or getting a block page instead of the catalog, no longer wipes a pending content update or restarts its cool-off (72 hours by default). The update check now tells you when the catalog could not be reached instead of reporting everything up to date.
- **Content**: ZIM files downloaded from presigned or percent-encoded mirror links are saved under their real filename, show up in the library, and are listed once.
- **Content**: Content Explorer no longer offers a book you already have when its library link is percent-encoded, content update checks find newer versions of such books, and a book downloaded from a presigned link shows its real file name while the Knowledge Base processes it.
- **Downloads**: A file that is already downloading is no longer downloaded a second time from another link, which left a damaged file, and a failed global map download can be started again.
- **Reliability**: Update checks, catalog browsing and the FDA manifest fetch time out instead of hanging on a stalled connection. Curated manifests are served from cache for an hour after each refresh. When a refresh fails, the saved copy is used for 15 minutes before trying again, so an offline box no longer waits on GitHub every time a settings page opens.
- **Reliability**: The downloads page no longer makes the admin app's memory use grow over time.
- **Manual**: A mistyped manual link shows the not-found page instead of a server error.
- **Home**: Edit and Remove on your own link tiles now work from the keyboard and on phones.
- **Home**: The Sand link tile colour no longer blends into the page, the colour picker shows true colours, and hiding the benchmark notice says why when Nomad refuses it.
- **Home**: In the dark theme, the Green and Olive link tiles, and their swatches in the link colour picker, now look different.
- **Settings**: On phones and tablets the settings menu opens from a labelled button in the top bar and no longer covers page titles.
- **AI Chat**: The chat window no longer freezes the page when the AI backend is unreachable or still loading.
- **AI Chat**: Attaching an unsupported, oversized or extra image now shows a clear message instead of silently dropping your selection.
- **AI Chat**: Screen readers are told when the assistant is thinking or answering, and new messages and finished answers are announced. The chat window also has a name.
- **AI Chat**: An answer that stops while the model is still reasoning no longer looks as if it is still being written.
- **AI Chat**: If the chat cannot load, for example in a tab left open across an update, a dialog offers to reload instead of the whole page breaking. A refused Knowledge Base switch says why, and sending twice quickly no longer starts two chats.
- **AI Chat**: On a phone, Escape with the conversation list open closes only the list, also in the chat window on Home, and Escape in the Knowledge Base or Nomad.md window closes only that window.
- **AI Chat**: The Remote Connected badge, chat bubbles, reasoning panel and code blocks are readable in dark mode, and opening the chat while the Knowledge Base database is stopped no longer shows a generic error.
- **Easy Setup**: If the appliance does not accept an install or download, the wizard stays on the review step and shows exactly what was not started. Pressing Complete Setup again retries only those items.
- **Easy Setup**: The wizard's buttons fit on phone screens. Nothing is cut off, the page no longer scrolls sideways, and the app cards give their text more room on small phones.
- **Easy Setup**: You can choose a content tier with the keyboard: Tab reaches the tiers, the arrow keys change the choice, and screen readers say which tier is selected. The auto-index buttons show keyboard focus, and the remote Ollama checkbox is easier to see in the dark theme.
- **System Update**: A failed update check now says so and keeps your version shown, instead of reporting 'System is up to date'. Start Update explains why it was refused, starting an update again after a failed one shows Starting Update instead of the old failure, and reloading the page during an update shows its progress again.
- **Benchmark**: Run Full Benchmark and AI Only now correctly require the AI Assistant to be installed.
- **Benchmark**: The live AI tile shows tokens per second and the time to the first token while the AI test runs.
- **Debug Info**: The Copy button only says 'Copied!' when the text really was copied. Otherwise it leaves the text selected and asks you to press Ctrl/Cmd+C.
- **Dashboard**: The What's new banner appears after every upgrade to a new Nomad release line, including jumps over several versions.
- **Support**: Links and the Ko-fi button are readable in light and dark mode, and links are underlined.
- **Content Manager**: When a ZIM upload is refused, for example because a file with that name already exists, the uploader now shows the reason instead of a network or firewall error. It also no longer uploads the whole file three more times first
- **Content Manager**: If the list of downloaded ZIM files cannot be loaded, the Content Manager and Content Explorer now show one error message instead of four
- **Maps**: A failed map collection download, custom map download or map file deletion no longer also shows a success message, and a failed deletion keeps its dialog open
- **Maps**: The map pages open on an offline Nomad whose base map files are missing, with a notice to download them, instead of an error page, and the check before a map download gives up after 15 seconds on a server that never answers.
- **Maps**: Without internet, the map pages no longer try to download the base map files on every visit: they wait a minute after a failed try, and Download Base Assets and Download Base Map in Maps Manager still try at once. Opening the map in two tabs no longer starts two downloads of the world base map, and a second link to a map file that is still getting ready is refused instead of corrupting the download.
- **Maps**: When the base map files are not installed, the Maps page shows only the notice and the button to manage map regions, without an empty map or coordinate controls that do nothing.
- **Maps**: The Saved Locations panel fits on the map, so its whole list can be scrolled, and the country picker's Start Download button waits for the size estimate of your current selection.
- **Maps**: A pin that could not be deleted stays on the map, selected with its details open, instead of disappearing until the next reload.
- **Maps**: The map's buttons, pin popups and scale-unit control match the dark theme. On phones and tablets a saved pin's delete button is always visible, and the pin list no longer runs under the zoom buttons.
- **Maps**: In the country picker, screen readers say which countries and quick picks are selected and how many are selected, the country list shows keyboard focus, and the zoom slider is easier to see in the dark theme.
- **Maps**: In the pin form, a selected green colour or custom icon is now marked in the dark theme too.
- **Maps Manager**: Downloading the base map or the global map and refreshing collections no longer report success after a failure, and an offline Nomad no longer shows an error each time you open the page.
- **Content Explorer**: A failed content tier download no longer also shows a "Started downloading" message
- **Content Explorer**: When the online Kiwix library cannot be reached, a notice with Try again replaces the list and the error messages. Refreshing, downloading and managing custom libraries no longer report success after a failure, a refused library says why, and books that are already downloading are no longer offered. On small phones the search box and the language list fit the screen.
- **AI Assistant**: A failed model download or deletion now shows one error message instead of two
- **AI Assistant**: The AI Assistant settings page fits on phones, and a refused change there says why instead of also reporting success. A switch or list whose change cannot be saved goes back to the value that is really saved, even after several quick changes.
- **Knowledge Base**: The data for reading text from images and scanned PDFs is kept in Nomad's storage, so it is downloaded once instead of again after every update.
- **Knowledge Base**: When its database is missing or stopped, the error now says how to fix it (Start Qdrant in the Knowledge Base panel, or reinstall the AI Assistant from the Supply Depot) instead of pointing to Settings.
- **Knowledge Base**: Failed requests in the Knowledge Base no longer also report success, and Start Qdrant says why when it cannot start the database.
- **Knowledge Base**: Pressing Escape in the Nomad.md editor no longer throws away changes you have not saved, and a collection name you type above the Upload button is used even if you do not press Enter first, instead of the collection chosen earlier.
- **Knowledge Base**: On a phone, the Collection field and the Upload button are no longer cut off, and a collection list that opens upward sits right on its field. File status labels, warnings and confirmations are easier to read in both themes.
- **Creator Packs**: Installing or removing a pack no longer reports success after the request failed.
- **Creator Packs**: Packs can be installed, selected and updated from the keyboard, and installed packs are no longer greyed out.
- **Supply Depot**: An app's Manage menu closes when you pick an item, and when Nomad refuses to add, edit, update, delete or uninstall an app, it now shows the reason, such as a leftover container, instead of a generic error.
- **Supply Depot**: When Docker is not responding, the Supply Depot and Home say so, and apps show Status unknown instead of Stopped. The Supply Depot no longer offers actions that cannot work without Docker.
- **Supply Depot**: A long app name is shortened on its card instead of pushing the app's status out of the card.
- **UI**: The Knowledge Base View button, and the Maps Manager's Choose Countries button and country download notice, show their icons again
- **Tooltips**: Info tooltips are as wide as their text and stay on the screen on phones, instead of showing one word per line.
- **Drug Reference**: Searching by situation no longer lists allergy medicines or cold-sore creams under Fever, decongestants or blood pressure medicines under Gas & bloating, or colorectal labels under Hemorrhoids, and lists far fewer cold-sore creams under Common cold. Fever reducers and cold-and-flu medicines are still listed where they belong.
- **Drug Reference**: A drug's Commonly used for list now matches whole words, so ulcer and reflux medicines no longer show Gas & bloating there.
- **Drug Reference**: Situations such as athlete's foot, traveler's diarrhea and swimmer's ear now match drug labels whether the label writes the apostrophe straight or curly.
- **Drug Reference**: In the dark theme, the Add to interaction comparison and Add buttons stay readable when you point at them.
- **Drug Reference**: The condition pages, with their natural remedy cards and cautions, are readable in the dark theme.

### Improvements
- **Install**: The updater and disk-collector sidecars are built on the host from this repository's files instead of pulled from the upstream registry, so in-app updates target this fork's image and install directory
- **Security**: Updating rewrites `DOZZLE_ENABLE_SHELL=true` to `false` in an already deployed compose file on hosts whose updater scripts include this change; older installs keep the shell route until the installer is re-run
- **Security**: Nomad now answers only to its own addresses and names. This stops a website you visit from reaching your Nomad by pointing its own web address at it. IP addresses, localhost, single names like nomad, names ending in .local, .lan or .home.arpa, and the address in the `URL` setting keep working. Under any other name Nomad shows an "Unknown host name" page. To open Nomad under another name, such as a reverse proxy's or a Tailscale name, add that name to `NOMAD_ALLOWED_HOSTS` in the admin service of compose.yml (a URL such as https://nomad.example.com works too), then recreate the admin. The update script adds this setting to an existing install, and running the installer again keeps what you listed.
- **Custom Apps**: Custom apps now run on a network of their own and can no longer reach Nomad's own services or the catalog apps by name. Custom apps you already have are moved the next time Nomad starts, and the update script moves them on an install from before the rename. If a custom app talked to another app by its container name, point it at your Nomad's IP address and the port Nomad shows for that app instead. The same goes for a Nomad setting that names a custom app by its container name, such as the AI Assistant's remote server address. Uninstalling Nomad also removes this network.
- **Security**: Redis, which holds Nomad's background job queue, gets a password once your admin version can use one. New installs get it then, and running the current update script, or the installer again, adds it to an existing install. An update from inside the app does not add one.
- **Privacy**: New installations turn off the usage beacon and automatic release check of the bundled log viewer, Dozzle. An older installation gets the same settings when you re-run the installer, and Legal Notices says how to check and add them yourself.
- **Privacy**: The API Reference page no longer loads anything from other websites: its web fonts, Ask AI, Generate MCP and developer toolbar are turned off.
- **Branding**: Renamed the product and its repository-owned install, package, container, service, and image identifiers to Nomad while preserving existing installation data, bind mounts, and generated credentials during migration
- **Readability**: A single warm palette in both themes: page, cards and help text now match, and small grey text is readable on every surface (WCAG AA).
- **Dark theme**: The dark theme follows your device's dark-mode setting until you choose one, and switches without flashing. Status panels inside the Knowledge Base and chat follow the toggle rather than the device.
- **Dark theme**: Warning banners, error text, links and the accent stay readable in the dark. Links in the guides change colour when you point at them and keep a visible underline.
- **Dark theme**: The upload panels in the Content Manager and the Knowledge Base, and the Nomad.md editor, follow the light and dark switch. Where the browser blocks site data, pages no longer open light before turning to your device's dark setting.
- **Dark theme**: Comments, links and headings in the Nomad.md editor are easier to read in the dark theme.
- **Printing**: Reference pages print cleanly in black on white, without menus, buttons or open dialogs, even when the dark theme is on.
- **Accessibility**: Animations stop when your system asks for reduced motion, and checkboxes and radio buttons use Nomad's olive accent in both themes.
- **Docs**: Documentation pages now fit phone screens, long commands included, and each one shows its own title in the browser tab.
- **Errors**: Missing pages and server errors show a clear message and a way back to the dashboard.
- **Accessibility**: Screen readers announce each new page and keyboard focus moves to its content. Pages with the top bar start with a Skip to content link, and focused items are never hidden under the bar.
- **Speed**: Pages load less code; the chat loads when you open it.
- **Dialogs**: Press Escape or click outside a dialog to close it, except while it is still working, and dialog text now lines up on the left
- **Dialogs**: The country picker, custom app, Manage Collections and download link dialogs open at a width that suits them instead of the widest size.
- **Accessibility**: Most buttons keep keyboard focus while they work, and keyboard focus is clearly visible on buttons, fields, switches and table expand buttons
- **Accessibility**: Keyboard focus now shows at once, and on more controls such as map popups, the pin panel and the Supply Depot Manage menu, and text fields in the chat, the Knowledge Base, the country picker and the pin panel have clearer edges. More buttons and switches are announced by name, and small controls on phones, such as country chips, are easier to tap.
- **Accessibility**: When your system asks for reduced motion, Easy Setup, links into the docs and new chat replies jump into view instead of scrolling smoothly. The automatic update and Knowledge Base switches, the chat box and the Send button keep keyboard focus while they work.
- **Updates**: The release notes email field has a visible Email address label, and your browser can fill it in.
- **Updates**: After an in-app update, the previous version's image stays on the device, so it can be started again by hand without an internet connection.
- **Screen readers**: Info tooltips and the icon-only close, remove and cancel buttons in the tier picker, custom app form and download lists are announced by name
- **Screen readers**: Download, model download, file processing and update progress bars, and the bars that show how full each disk is, now have a name and a value that screen readers can read.
- **Tooltips**: Info tooltips stay open while you move the pointer onto them, and Escape closes them
- **Tooltips**: The info buttons in the chat and on the Benchmark page are easier to tap.
- **Notifications**: Messages now have a close button and no longer close when you click on the message itself. They close with Escape once you tab to them, and stay on screen while you point at them or tab to them. Error messages stay for 10 seconds, the internal error message included.
- **Appearance**: Alerts, text fields and switches are readable in both light and dark mode, and the System page uses plain flat cards
- **System**: The CPU, memory and swap gauges and the memory bar turn amber and then red as usage climbs, the gauge track is visible in dark mode, and benchmark score gauges use three clearly different colours
- **Benchmark**: Scores, badges and cards use the app's colours in light and dark mode, also in the report shown after a run, and the links to install the AI Assistant now name the Supply Depot.
- **Easy Setup**: A clearer storage bar, a one-line step indicator on phones, and capabilities, map regions and AI models you can pick with the keyboard
- **Easy Setup**: After a reload, the completion page shows a short note instead of an empty activity box.
- **Settings**: A grouped settings menu with an Updates entry, the same page margins everywhere, and pages that fit on phones
- **Settings**: Clearer error messages on the Advanced page and disk bars on the System page that match their labels
- **Dialogs**: Add a Link and Add Custom App keep their buttons in view on small screens
- **Content**: Light content cards that work with the keyboard, and an Open Supply Depot button when Kiwix or the AI Assistant is missing
- **Content**: An empty Content Manager points you to Content Explorer, its sort buttons are easier to tap, and screen readers say how the list is sorted. Content Explorer says that books already on this device or downloading are left out of its list, the list is no taller than it needs to be, and the button that removes a custom library says which library it removes.
- **Maps**: The map's toolbar sits above the map instead of covering its top edge, and wraps onto a second row on phones.
- **Maps**: You can reach saved pins with the Tab key and open them with Enter or Space, close a pin's popup with Escape, and screen readers announce each pin by its name. A pin outside the visible map moves into view when you reach it, and keyboard focus keeps a sensible place when a pin's popup or the Saved Locations panel opens or closes and when you delete a pin.
- **Maps**: The zoom, compass, fullscreen and scale-unit buttons, the map itself and the Manage Map Regions button show a clear focus outline when you use the keyboard.
- **Downloads**: Pages no longer show an empty downloads section; it appears when a download starts. Download cards show failed and stalled downloads in the app's colours in light and dark mode, and their status dots no longer pulse.
- **Supply Depot**: App cards use neutral category labels, show plain port numbers and have a smaller Install button. A custom app shows one Custom badge instead of two, and the category filters are easier to tap on phones.
- **Supply Depot**: The Manage menu works with the keyboard (arrow keys, Escape, Tab), screen readers hear which app each button is for, and the Force Reinstall dialog says exactly what it deletes and what it keeps.
- **Custom Apps**: The Add Custom App form has clear section headings, and screen readers announce which port, volume or variable row each field belongs to.
- **Drug Reference**: The page lines up with the rest of the app and has a calmer empty state
- **Drug Reference**: The search boxes and filters have clearer edges and a visible keyboard focus ring, and screen readers hear which filters and situations are selected and which panels are open. The warning banners, boxed warning and labels follow the dark theme, and the buttons that remove a drug from the comparison are easier to tap on a phone.
- **Docs**: Documentation pages match the rest of the app, with smaller headings, readable links, light tables and code blocks you can scroll with the keyboard
- **Docs**: The guides, FAQ and README now call screens by the names the app shows, such as the home screen, Settings > Updates, the Supply Depot and its Set custom URL item, and describe the current Easy Setup steps and the map's coordinate box. They say plainly that Nomad has no login, so anyone who can reach it can use every page, including Settings, and that it belongs on a network you trust.
- **Docs**: The API guide gives the full address, port included, and the header to send with JSON, and says that changes sent from a page at another address are refused. The FAQ uses the GPU warning's real title and says the uninstaller asks before it deletes your data, and the Drug Reference guide says you can compare up to five labels.
- **Docs**: The Supply Depot guide now says that uninstalling the old Education Platform keeps its data, and to tick Also remove the Docker image to free space.
- **Docs**: The FAQ's storage figures now agree with the install requirements: about 5GB for Nomad itself, about 25GB with the AI Assistant, and 250GB for the AI Assistant with full Wikipedia, the courses and a few maps.
- **Docs**: The guides send you to Settings > Updates for content updates and to each app's Manage menu in the Supply Depot to restart or reinstall it, and say what Force Reinstall and Uninstall keep. They no longer ask you to upload Nomad's documentation to the Knowledge Base, and they say that only catalog apps update automatically and that custom apps have no Docs item.
- **Docs**: The Updates guide calls the content data cap optional and off by default. It and the FAQ say that Nomad goes back to the previous version when a software update does not pass its health check within 5 minutes. The Easy Setup steps show as one numbered list, with the Creator Packs step where a build offers it, and the Supply Depot guide says what the page shows while Docker is not responding.
- **Docs**: The Supply Depot guide matches the Manage menu: the Update to and Update (pull latest) items, the Auto-update switch and the Save & Recreate button for edits. It also says which folders a custom app cannot be given, and that the app can change the files in a folder you give it.
- **Docs**: The API Reference guide says that every API address answers in JSON, and which errors Nomad returns when a server it calls for you fails.
- **Accessibility**: Better contrast on the Legal, Benchmark, Content Explorer and Updates pages, and a Debug Info dialog that is readable in dark mode
- **Accessibility**: Error messages in the chat, the Knowledge Base, the Drug Reference comparison and the custom URL dialog are readable in light and dark mode
- **Drug Reference**: Drug detail pages now show the warnings before the dose, in the same order as a Drug Facts label.
- **AI Assistant**: The assistant now tells you when it is unsure, marks answers that did not come from your Knowledge Base, and names the source it used. For medicines, first aid, water and food safety, electricity, fuel and firearms, it gives the safest well-established advice, lists the warning signs that mean you should get help now, and tells you to check doses against the product label and the reference material on your Nomad. The added instructions are short, so small models still have room for your Knowledge Base passages.
- **AI Assistant**: When the FDA drug data is installed, the assistant points drug questions to the offline Drug Reference and the product label.
- **AI Assistant**: The Delete Model confirmation uses a red Delete button.
- **AI Chat**: On narrow screens the chat header wraps its controls onto more rows instead of squeezing them.
- **AI Chat**: Screen readers can name the message box and tell which conversation is open, keyboard focus shows on more chat buttons, and the banner that asks whether to index new files fits on a phone. On a phone, opening the conversation list moves the keyboard into it, and closing it brings you back to the menu button.
- **Knowledge Base**: The Knowledge Base and Nomad.md windows now act like other dialogs: the keyboard stays inside them, Escape closes them (the Nomad.md window only when nothing is left unsaved), and focus goes back to the button you opened them with. You can pick a collection with the arrow keys and Enter, and the highlighted choice is easy to see.
- **Legal**: The Privacy Statement in Settings > Legal Notices now lists every network connection Nomad makes, when it happens and what is sent, including those of the bundled log viewer, Dozzle. The list fits phone, tablet and laptop screens without scrolling sideways. The page now also credits Nomad's fonts, says where Nomad keeps its database and your apps' data instead of naming Docker volumes, and says the uninstall script asks before it deletes Nomad's folder.
- **Legal**: Legal Notices now credits OpenStreetMap contributors for the map data and lists the map libraries Nomad uses, with their licenses.

## Version 1.35.3 - December 8, 2026

### Features

### Bug Fixes

### Improvements
- **Dependencies**: update various dependencies to their latest versions to improve security and stability (#1727). Thanks @jakeaturner for the contribution!

## Version 1.35.2 - November 24, 2026

### Features

### Bug Fixes
- **Apps**: keep a path UI location when editing an app, so the AI Assistant tile opens chat instead of the Ollama API, and repair rows already saved with the broken location (#1584, #1604). Thanks @FuryNocturn and @jakeaturner for the contribution!
- **Collections**: repoint Military Medicine to its renamed ZIM (#1556). Thanks @suvenaga for the contribution!
- **Collections**: keep installs, updates and cleanup working when openZIM renames a curated ZIM (#1561, #1588). Thanks @chriscrosstalk for the contribution!
- **Docker**: cap container logs at 3 x 10 MB so they can't fill the root disk (#1419). Thanks @chriscrosstalk for the contribution!
- **Docs**: stop a Markdoc warning from taking a docs page down, which returned a 500 on the FAQ (#1431). Thanks @mmoyles87 for the contribution!
- **Downloads**: prevent content loss from Wikipedia detection, partial files, cancels, and full disks, and mark failures that skip retries as terminal (#1488). Thanks @FuryNocturn and @jakeaturner for the contribution!
- **Downloads**: pick the speed unit after rounding, so a speed near the boundary shows 1.0 KB/s instead of 1024 B/s (#1565). Thanks @Yi-111-a for the contribution!
- **GPU**: report an Intel GPU as unsupported instead of healthy, stop Intel iGPUs passing as discrete cards, and skip the verdict when an external Ollama handles inference (#1404, #1612). Thanks @Yi-111-a and @jakeaturner for the contribution!
- **Install**: check mount propagation and published ports before the installer writes anything to the host (#1333). Thanks @rcronk for the contribution!
- **Maps**: serve map assets and styles with CORS so other apps can read them, without exposing the write API (#1257). Thanks @cclavin for the contribution!
- **Maps**: give the region size estimate 10 minutes, report a timeout plainly, and kill estimates the user abandoned (#1423). Thanks @chriscrosstalk for the contribution!
- **RAG**: seek ZIM batches instead of rescanning from the start, and stop failing a file on its last, empty batch (#1386). Thanks @aaronvt and @jakeaturner for the contribution!
- **Security**: pin the 21 Oct and 11 Nov 2026 Node security releases and patched undici builds, and run CI on the shipped Node version (#1459, #1600). Thanks @cpugenius and @jakeaturner for the contribution!
- **Translate**: stop crash-looping on CPUs without AVX, and show why translation is unavailable (#1527). Thanks @MiguelGalrao for the contribution!
- **UI**: let the Service Logs sidebar link honor a custom URL (#1374). Thanks @Yi-111-a and @chriscrosstalk for the contribution!

### Improvements
- **Docs**: simplify the FAQ memory requirements section (#1430). Thanks @mdtasnimulhoque for the contribution!

## Version 1.35.1 - October 5, 2026

### Features

### Bug Fixes
- **AI**: probe a model the list reports without vision before disabling image attachments, so `gemma3` accepts images again (#1409). Thanks @chriscrosstalk for the contribution!
- **Translate**: forward upstream redirects instead of following them, so books open styled and their article links resolve (#1379). Thanks @chriscrosstalk for the contribution!
- **Translate**: download every released language instead of crashing on pre-release models, and list all supported languages in the docs (#1405). Thanks @chriscrosstalk for the contribution!

### Improvements

## Version 1.35.0 - September 29, 2026

### Features
- **AI**: support local vision attachments in chat (#1288). Thanks @gabegraves and @chriscrosstalk for the contribution!
- **AI**: show source document and date as citations under RAG answers (#1287). Thanks @chriscrosstalk for the contribution!
- **AI**: budget the prompt and actually set the context window on a native Ollama chat path (#1253). Thanks @jakeaturner for the contribution!
- **AI**: give chat a sampler with four response-style profiles instead of backend defaults (#1282). Thanks @jakeaturner for the contribution!
- **AI**: constrain the structured task calls (titles, chips, query rewrite) instead of asking nicely (#1259). Thanks @jakeaturner for the contribution!
- **AI**: let retrieval decline via a post-rerank relevance floor (#1281). Thanks @jakeaturner for the contribution!
- **AI**: add opt-in relevance check for off-topic retrieval (#1365). Thanks @jakeaturner for the contribution!
- **AI**: specify a lightweight model for ancillary tasks (#1244). Thanks @jakeaturner for the contribution!
- **AI**: make RAG retrieval optional per chat (#1247). Thanks @jakeaturner for the contribution!
- **Dashboard**: user-added link tiles for services Nomad does not manage (#1293). Thanks @chriscrosstalk for the contribution!
- **KB**: per-file active toggle plus collection grouping and bulk toggle (#1286). Thanks @just-jbc and @chriscrosstalk for the contribution!
- **Kiwix Library**: browse the remote Kiwix catalog in any language, not just English (#1299). Thanks @chriscrosstalk for the contribution!
- **Maps**: full marker management (visibility, search/sort, per-marker icon and colour, coordinate navigation, delete confirmation) (#1291). Thanks @kennethbrewer3 and @chriscrosstalk for the contribution!
- **Translate**: offline machine translation for the Information Library, shipped as a Supply Depot app (#1292). Thanks @chriscrosstalk for the contribution!

### Bug Fixes
- **AI**: stop `<think>` output leaking into titles, chips, and the RAG rewrite (#1254). Thanks @jakeaturner for the contribution!
- **AI**: report a failed Ollama model pull as a failure instead of a success (#1274). Thanks @chriscrosstalk for the contribution!
- **AI**: don't probe the native embed endpoint on a non-Ollama backend (#1284). Thanks @chriscrosstalk for the contribution!
- **AI**: don't classify the backend as non-Ollama when it is merely unreachable (#1357). Thanks @chriscrosstalk for the contribution!
- **AI**: bump the Ollama pin to 0.33.3 to fix the disconnect hang (#1356). Thanks @chriscrosstalk for the contribution!
- **AI**: remove the long-dead default rewrite model warning (#1249). Thanks @jakeaturner for the contribution!
- **Benchmark**: show the v2 score in Benchmark History (#1210). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: stop WSL2 submitting "Microsoft Basic Render Driver" as the GPU model (#1277). Thanks @chriscrosstalk for the contribution!
- **Chat**: abort abandoned response streams (#1220). Thanks @NgoQuocViet2001 for the contribution!
- **Chat**: stop capping answers at 1024 tokens and surface truncation (#1360). Thanks @jakeaturner for the contribution!
- **Chat**: render the user's message before creating the session (#1301). Thanks @chriscrosstalk for the contribution!
- **Content**: re-download content updates after a failed attempt (#1213). Thanks @Osamaali313 for the contribution!
- **Database**: allow `dataset` in `installed_resources.resource_type` (#1243). Thanks @rcorvus for the contribution!
- **Downloads**: guard orphaned model jobs (#1245). Thanks @NgoQuocViet2001 for the contribution!
- **GPU**: detect Ollama CPU fallback from logs so auto-remediation fires (#1109). Thanks @fpolica91 for the contribution!
- **GPU**: detect Ollama CPU fallback on AMD and offer the right fix (#1370). Thanks @jakeaturner for the contribution!
- **GPU**: stop a missing `/dev/kfd` blocking the AI Assistant install entirely (#1276). Thanks @chriscrosstalk for the contribution!
- **GPU**: keep an existing AMD HSA override across reinstall and update (#1390). Thanks @jakeaturner for the contribution!
- **Install**: time out Redis readiness probes (#1347). Thanks @dajiaohuang for the contribution!
- **Install**: match the HawkPoint1 lspci string for gfx1103 AMD GPU detection (#1385). Thanks @Yi-111-a for the contribution!
- **KB**: stop leaking Qdrant vectors when a ZIM is deleted or replaced (#1227). Thanks @just-jbc for the contribution!
- **KB**: stop the orphan sweep purging an empty but present scan root (#1393). Thanks @jakeaturner for the contribution!
- **KB**: persist the source active toggle when no ingest state row exists (#1395). Thanks @jakeaturner for the contribution!
- **Maps**: stop world basemap provisioning running pmtiles extract twice (#1394). Thanks @jakeaturner for the contribution!
- **Queue**: clear terminal jobs before re-dispatch so downloads aren't silently dropped (#1225). Thanks @chriscrosstalk for the contribution!
- **Queue**: stop stalled-job recovery forking the embedding chain (#1270). Thanks @chriscrosstalk for the contribution!
- **RAG**: don't abandon a ZIM after one sparse batch (#1242). Thanks @rcorvus for the contribution!
- **Security**: reject oversized custom URLs (#1354). Thanks @dajiaohuang for the contribution!
- **Seeder**: keep an installed app's host port across catalog sync (#1300). Thanks @johno10661 and @chriscrosstalk for the contribution!
- **System**: resolve a placeholder GPU name on the System page too (#1285). Thanks @chriscrosstalk for the contribution!
- **UI**: restore dark mode text contrast (#1358). Thanks @Tiancheng-Xu for the contribution!
- **ZIM**: resolve flavoured and non-English ZIMs in the update check (#1298). Thanks @chriscrosstalk for the contribution!

### Improvements
- **Brand**: replace the retired Nomad badge with the new logo (#1375). Thanks @chriscrosstalk for the contribution!
- **CI**: add a weekly schedule trigger to collection URL validation (#1217). Thanks @cclavin for the contribution!
- **Dashboard**: tighten the Drug Reference tile description (#1297). Thanks @chriscrosstalk for the contribution!
- **Docs**: add SECURITY.md and tighten .gitignore for credential files (#1223). Thanks @chriscrosstalk for the contribution!
- **Docs**: state how much disk Nomad needs before any content (#1278). Thanks @chriscrosstalk for the contribution!
- **Eval**: standardized RAG quality evaluation harness with a frozen corpus and golden question set (#1233). Thanks @jakeaturner for the contribution!
- **Install**: add the Nomad ASCII banner to the installer (#1310). Thanks @chriscrosstalk for the contribution!

## Version 1.34.0 - August 4, 2026

### Features
- **AI**: nomad.md for custom instructions (#1127). Thanks @jakeaturner for the contribution!
- **AI**: per-model thinking toggle with global default (off) (#1079). Thanks @chriscrosstalk for the contribution!
- **API Documentation**: Auto-generating OpenAPI docs with Scalar UI (#1128). Thanks @jakeaturner for the contribution!
- **Benchmark**: official multi-arch sysbench, resolved digest, platform metadata (#1158). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: lock Score v2 AI reference to 13.2 (measured, was placeholder) (#1097). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: dashboard re-run banner prompting a Score v2 re-run (#1096). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: Score v2 app client — raws, uncapped score, v2 payload + UI. Thanks @chriscrosstalk for the contribution!
- **Benchmark**: harness hardening — fail loudly + pin sysbench + record provenance (#1089). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: end-of-run score reveal + NVIDIA GPU-util overlay (#1087). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: authoritative in-test sysbench numbers + results strip (#1085). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: live telemetry during benchmark runs (#1082) (#1084). Thanks @chriscrosstalk for the contribution!
- **Collections**: support gated downloads for self-hosted curated content (#1172). Thanks @chriscrosstalk for the contribution!
- **Creator Packs**: gated per-creator video packs, offline via Kiwix (#1106). Thanks @chriscrosstalk for the contribution!
- **Dashboard**: add dismissable "What's new" banner for v1.34 (#1112). Thanks @chriscrosstalk for the contribution!
- **Dashboard**: round out the v1.34 What's new highlights (#1197). Thanks @chriscrosstalk for the contribution!
- **Debug Info**: add storage, docker, GPU health, and auto-update diagnostics (#1102). Thanks @chriscrosstalk for the contribution!
- **Drug Reference**: Add offline FDA drug reference (labels, interaction view, conditions, remedies) (#1040). Thanks @caweis for the contribution!
- **Kiwix Library**: Expandable rows in Kiwix Library browser (#1060). Thanks @jarvisxyz for the contribution!
- **Maps**: add notes input to map pin placement popup (#926). Thanks @chriscrosstalk for the contribution!
- **RAG**: add subject/collection organization to knowledge base (#1063). Thanks @just-jbc for the contribution!

### Bug Fixes
- **AI**: stream thinking from /v1 reasoning field + abort on client disconnect (#1078). Thanks @chriscrosstalk for the contribution!
- **AI**: stop forcing HSA_OVERRIDE=11.0.0 on natively-supported AMD iGPUs (#1076). Thanks @chriscrosstalk for the contribution!
- **AI**: set OLLAMA_IGPU_ENABLE on AMD provisioning so iGPUs are used (#1074). Thanks @chriscrosstalk for the contribution!
- **AI**: coerce gfx1103 (780M) to HSA_OVERRIDE 11.0.0 so it stays on GPU (#1134). Thanks @jakeaturner for the contribution!
- **Benchmark**: fix various typescript errors. Thanks @jakeaturner for the contribution!
- **Benchmark**: partial runs are not the Nomad Score (relabel + renormalize) (#1088). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: remove stale progress setter (#1136). Thanks @NgoQuocViet2001 for the contribution!
- **Benchmark**: surface a clear reason when leaderboard submission fails (#1138). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: warm the AI model before timed runs for reproducible scores (#1140). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: block leaderboard submission when AI runs on a remote host (#1157). Thanks @chriscrosstalk for the contribution!
- **Benchmark**: don't block submission when the AI host is this machine (#1166). Thanks @chriscrosstalk for the contribution!
- **Chat**: make conversation layout responsive (#1090). Thanks @Bortlesboat for the contribution!
- **Chat**: open full chat in place instead of a new window (#1181). Thanks @chriscrosstalk for the contribution!
- **Content**: resolve current ZIM URL before download (#1091). Thanks @NgoQuocViet2001 for the contribution!
- **Content**: refresh installed ZIMs when a download completes to prune ghost entries (#1099). Thanks @chriscrosstalk for the contribution!
- **Creator Packs**: add missing Modern Rogue banner asset (#1147). Thanks @chriscrosstalk for the contribution!
- **Downloads**: send a descriptive User-Agent so Wikimedia mirrors don't 403 (#1114). Thanks @chriscrosstalk for the contribution!
- **Downloads**: add retry button and resource download link for failed downloads (#1059). Thanks @jarvisxyz for the contribution!
- **Downloads**: don't 500 the jobs endpoint on an orphaned BullMQ job (#1191). Thanks @chriscrosstalk for the contribution!
- **Downloads**: don't retry a rejected entitlement for four hours (#1205). Thanks @chriscrosstalk for the contribution!
- **Downloads**: let interrupted content downloads resume (#1202). Thanks @chriscrosstalk for the contribution!
- **Easy Setup**: streamline wizard + robust model recommendations (#1110). Thanks @chriscrosstalk for the contribution!
- **Install**: define missing header_red + colors in uninstall/update scripts (#1098). Thanks @chriscrosstalk for the contribution!
- **KB**: stop the collection dropdown in from being clipped, widen the modal (#1198). Thanks @chriscrosstalk for the contribution!
- **KB**: keep the collection when a file is indexed after assignment (#1200). Thanks @chriscrosstalk for the contribution!
- **KVStore**: fix missing apps.homebox key. Thanks @jakeaturner for the contribution!
- **Maps**: warn when world basemap missing instead of silent grey map (#1104). Thanks @not-knope for the contribution!
- **RAG**: add proper .docx text extraction via mammoth (#1100). Thanks @just-jbc for the contribution!
- **RAG**: stop re-creating payload indexes on every embedded document (#1135). Thanks @bragaus for the contribution!
- **Content**: respect ingest policy when a ZIM is uploaded locally (#1184). Thanks @chriscrosstalk for the contribution!
- **Supply Depot**: generate Homebox API key pepper so it stops crash-looping (#1077). Thanks @chriscrosstalk for the contribution!
- **UI**: add API reference link to the Settings sidebar. Thanks @jakeaturner for the contribution!
- **Updater**: prune superseded images after update to reclaim disk (#1101). Thanks @chriscrosstalk for the contribution!

### Improvements
- **Brand**: add ™ to Nomad wordmark on prominent surfaces. Thanks @chriscrosstalk for the contribution!
- **Brand**: standardize brand name to Nomad, retire backronym. Thanks @chriscrosstalk for the contribution!
- **Build**: run drug reference codegen step (#1132). Thanks @jakeaturner for the contribution!
- **Supply Depot**: sunset orphaned Meshtastic Daemon card (#1049). Thanks @chriscrosstalk for the contribution!
- **Catalog**: add The Modern Rogue creator pack (dev) (#1146). Thanks @chriscrosstalk for the contribution!
- **CI**: fix collection URL validation. Thanks @jakeaturner for the contribution!
- **Collections**: update stale URLs (#1148). Thanks @jakeaturner for the contribution!
- **Collections**: fix four dead Wikipedia download URLs (#1189). Thanks @chriscrosstalk for the contribution!
- **Content Manager**: filter non-content sections + render tables in ZIM extraction (#1044). Thanks @chriscrosstalk for the contribution!
- **Dependencies**: bump tar, vite, and dockerode in admin. Thanks @jakeaturner for the contribution!
- **Dependencies**: bump axios and systeminformation in admin. Thanks @jakeaturner for the contribution!
- **Docs**: make storage-relocation guidance accurate and consistent (#1103). Thanks @chriscrosstalk for the contribution!
- **Docs**: add UI Consistency section (#1080). Thanks @chriscrosstalk for the contribution!
- **Docs**: recommend Ubuntu 26.04 LTS as the default base (#1141). Thanks @chriscrosstalk for the contribution!
- **Docs**: point MeshCore Web to the official meshcore.io site (#1142). Thanks @chriscrosstalk for the contribution!
- **Drug Reference**: make collections JSON the single source for curated data (#1130). Thanks @caweis for the contribution!
- **Drug Reference**: tabbed redesign with grouped search, multi-select situations, and a disclaimer gate (#1137). Thanks @chriscrosstalk for the contribution!

## Version 1.33.0 - June 23, 2026

### Features
- **Supply Depot — Custom Apps**: The Supply Depot is Nomad's new home for installable apps, and it now lets you run your *own* custom Docker containers — not just the curated catalog. Specify an image, port mappings, volume binds, environment variables, and memory/CPU limits, and Nomad spins it up as a managed sibling container. A live, debounced pre-flight check warns about port conflicts and resource limits as you type and hard-blocks unsafe configurations, with an "install anyway" override for warning-only cases (e.g. an untrusted registry or a `:latest` tag). Installed custom apps can be edited, updated (re-pull latest + recreate with a safe rollback if the new container fails), and removed (optionally deleting the image), and every installed app — curated or custom — gets per-container **Logs** and **Stats** modals. Host-path binds are hardened against escapes and logs/stats are scoped to Nomad-managed containers only. Thanks @jakeaturner for the contribution!
- **Supply Depot — Curated App Onboarding & Fixes**: Each curated app now ships with Nomad-specific getting-started docs (first run, default logins, where data lives, what does and doesn't work offline), deep-linked from a **Manage › Docs** item on the card. Alongside it is a round of install fixes so the nine documented apps — Stirling PDF, File Browser, Calibre-Web, IT Tools, Excalidraw, Homebox, Vaultwarden, Jellyfin, Meshtastic Web — work out of the box: seeded logins instead of random passwords buried in logs, a bundled Calibre library, HTTPS-by-default where the app requires a secure context (Vaultwarden), corrected internal ports (Meshtastic Web), pre-created media folders (Jellyfin), and a swap to a maintained image (Homebox). You can now also **edit curated apps**, not just custom ones — edits are merged into the app's existing config (preserving advanced settings like GPU device requests) and flag the app so the seeder stops overwriting it, while untouched apps still receive catalog updates. Thanks @chriscrosstalk for the contribution!
- **Automatic Core Updates**: Nomad's own admin/core image can now update itself hands-off, gated by layered safety checks. It's opt-in and off by default, runs only inside a user-configured time window, and applies only same-major, strictly-newer GA releases (major bumps stay manual) past a configurable cool-off — behind pre-flight checks for the update sidecar, no in-flight updates/downloads/installs, and sufficient host disk. It auto-disables after repeated genuine failures, while transient offline release lookups are treated as harmless skips. Settings → Updates exposes the toggle, window, cool-off, and live status. This is the first leg of the auto-update trilogy. Thanks @jakeaturner for the contribution!
- **Automatic App Updates**: Installed apps (the "Supply Depot" sibling containers) can now keep themselves up to date with opt-in, hands-off minor/patch updates, mirroring the core auto-update feature. Updates are gated behind a two-level opt-in — a global master switch in Settings → Updates **and** a per-app toggle in the Supply Depot — and respect the shared update window, cool-off period, disk/in-progress pre-flight checks, and per-app failure backoff. Major versions are never auto-applied. Thanks @jakeaturner for the contribution!
- **Automatic Content Updates**: Completing the auto-update trilogy, installed Kiwix ZIM files and PMTiles maps can now update themselves on an opt-in basis. Content updates run on their own dedicated overnight window and bandwidth cap (separate from the app/core schedule, since content downloads are multi-GB), check the upstream Kiwix and PMTiles catalogs directly (no more reliance on external Nomad API), and keep the AI Knowledge Base in sync when a ZIM is replaced. Thanks @jakeaturner for the contribution!
- **Supply Depot — Custom Launch URLs**: You can now override an app's "Open" link with a reverse-proxy or local-DNS address (e.g. `https://jellyfin.myhomelab.net`). The override is stored separately so the default link is always recoverable, survives reseeds/upgrades, and is validated on both client and server. Thanks @jakeaturner for the contribution!
- **Supply Depot — Version & Update visibility**: App cards now show the installed version next to the app name (e.g. `Kiwix · 3.7.0`), and the "Update available" pill now stands out with a solid desert-orange fill so available updates actually draw the eye. Thanks @chriscrosstalk for the contribution!
- **Maps — Persistent View**: The Maps page now remembers your position and zoom across refreshes instead of resetting to the default US-wide view. The saved view is bounds-checked, so a corrupt value safely falls back to the default. Thanks @chriscrosstalk for the contribution!
- **Content Manager — Rescan Library**: A new "Rescan Library" button rebuilds the Kiwix index from the ZIM files currently on disk, so files **sideloaded** outside Nomad's download flow (USB stick, SSH, network share) can be served without dropping to a terminal. It reports how many new books were found and, in library mode, hot-reloads without a container restart. Thanks @chriscrosstalk for the contribution!
- **Configuration — Redis database selection**: Added a `REDIS_DB` environment variable so operators can pick a Redis logical database (0–15) for the job queue and live-update transport. This prevents key collisions when a single Redis instance is shared across multiple stacks (common in homelabs). Defaults to db 0, preserving existing behavior. Thanks @johno10661 for the contribution!
- **Advanced Settings — Internet Test URL**: Added a new Advanced Settings page with an option to override the default internet test "beacon" URL (more advanced settings to come). Previously, overriding this URL required an ENV variable change and container restart. The legacy ENV variable is still respected if you've set it. Thanks @jakeaturner for the contribution!
- **RAG**: Embedding jobs can now be cancelled, allowing users to clear stuck jobs that haven't explicitly failed. Thanks @jakeaturner for the contribution!

### Bug Fixes
- **Storage**: When the admin storage volume is relocated to another disk, child apps (Kiwix, Ollama, Qdrant, Flatnotes, Kolibri) now automatically follow to the new location instead of mounting the old, empty path. The host storage root is now derived from the admin's actual mount, with an explicit `NOMAD_STORAGE_PATH` override and clearer compose comments. Thanks @chriscrosstalk for the fix!
- **System**: A failed service update now rolls back to the previous container if the new one fails to start, so the service stays up on the old version instead of being left down. Also clears any stale leftover container so a retry can't wedge indefinitely. Thanks @chriscrosstalk for the fix!
- **System**: Service install failures caused by a host port conflict (commonly a native Ollama install already on port 11434) now show a clear, actionable message with the exact commands to resolve it, instead of a raw Docker error. Thanks @chriscrosstalk for the fix!
- **System**: The per-service Update button is now disabled and shows "Updating..." while an update is in flight, preventing double-clicks that previously raced into Docker errors. The in-progress state is durable, so it survives a page reload during a multi-GB pull. Thanks @chriscrosstalk for the fix!
- **System Updates**: Update checks no longer crash for images with more than 1,000 tags (e.g Ollama). Registry pagination URLs are now resolved correctly, so the "Check for Updates" flow returns versions instead of failing silently — fixing Ollama appearing pinned at an old version. Thanks @chriscrosstalk for the fix!
- **System**: Internet status checks no longer report "No internet connection" on networks that block or hijack Cloudflare's 1.1.1.1. The check now probes additional hosts the app already contacts (GitHub and the Nomad API) in parallel and accepts any HTTP response as "online." Thanks @akashsalan for the fix!
- **AI Assistant**: Oversized embedding chunks are now truncated and retried instead of being silently dropped, ending the retry storm that could peg the GPU and flood logs (the "api/embed for weeks" issue). The OpenAI-compatible fallback path now also passes context and truncation settings. Thanks @chriscrosstalk for the fix!
- **AI Assistant**: Chat suggestions now use your selected model (falling back to the *smallest* installed model) instead of the largest. This prevents a flagship model that exceeds available VRAM from hanging the chat page and returning a 500 error. Thanks @johno10661 for the fix!
- **AI Assistant**: The assistant no longer disclaims "Sorry, I couldn't find specific context regarding X..." when relevant material was actually retrieved. The RAG prompt now treats retrieved context as the authoritative source and falls back to general knowledge silently, the model-visible relevance scores that primed smaller models to distrust correct context were replaced with neutral source-title labels, and a conservative heading-match boost improves the ranking of already-retrieved chunks. Thanks @jakeaturner for the fix!
- **Knowledge Base**: The embedded-chunk count for batched ZIM ingestion is now persisted accurately across continuation batches, instead of reporting only the final batch's count. Thanks @Metbcy for the fix!
- **Knowledge Base**: The "ingestion may have stalled" (partial-stall) warning no longer fires falsely on link-out- or PDF-heavy ZIMs that legitimately have little embeddable text. Thanks @chriscrosstalk for the fix!
- **Knowledge Base**: ZIM ingestion progress no longer freezes at 99% on multi-page archives (e.g. iFixit). Progress now creeps forward monotonically and only reports 100% on the genuinely final batch. Thanks @chriscrosstalk for the fix!
- **Content**: Installing a newer version of a curated map or ZIM now removes the superseded file from disk, preventing silent accumulation of orphaned content (potentially hundreds of GB). Deletion is gated behind strict safety rails — only tracked, genuinely-replaced, strictly-newer files within the content store are ever removed; sideloaded files are never touched. Thanks @chriscrosstalk for the fix!
- **Content**: Curated Wikipedia-themed ZIMs (e.g. `wikipedia_en_medicine_maxi` from Medicine → Comprehensive) are no longer wiped on restart. Reconciliation now skips only the single file actually managed by the Wikipedia selector, matched by exact filename. Thanks @chriscrosstalk for the fix!
- **Maps**: Having both an old and new copy of the same map region on disk no longer blanks the entire map. Map sources are now de-duplicated to the newest file per region, and already-broken installs recover automatically on the next page load. Thanks @chriscrosstalk for the fix!
- **Information Library (Kiwix)**: Kiwix now self-heals a missing or corrupt library file on startup by rebuilding it from the ZIM files on disk, instead of coming up with an empty library and no path to recovery. Thanks @chriscrosstalk for the fix!
- **Docker**: Failed image pulls (dropped/metered connection, bad manifest, disk full mid-pull) are now correctly treated as failures across all pull paths, instead of proceeding to create a container from a missing or partial image and surfacing a confusing downstream error. Thanks @chriscrosstalk for the fix!
- **Security**: Hardened the private-URL/SSRF guard by replacing the regex blocklist with proper IP-range classification (`ipaddr.js`) and normalizing the host first. This blocks alternate IP encodings and trailing-dot bypasses (e.g. `localhost.`) while no longer over-blocking legitimate public addresses. RFC1918 ranges and bare LAN hostnames remain allowed for local appliances. Thanks @chriscrosstalk for the fix!
- **Install**: Hardened the install script — the NVIDIA toolkit GPG step now runs non-interactively so it doesn't silently skip on non-TTY installs, and helper-script downloads now retry to reduce transient partial-install failures. Thanks @Gujiassh for the fix!

### Improvements
- **License & Docs**: Corrected the package license metadata to `Apache-2.0` (the project has been Apache-2.0 for some time), added a real project description, and fixed a dead Troubleshooting link plus several README typos. Thanks @aqilaziz for the contribution!
- **Docs**: Fixed a few typos and punctuation in the README. Thanks @teccdev for the contribution!
- **Dependencies**: Bumped React and React DOM. Thanks @jakeaturner for the contribution!
- **Dependencies**: Bumped autoprefixer. Thanks @jakeaturner for the contribution!
- **Dependencies**: Bumped BullMQ to 5.77.6 and updated affected job calls to the new arguments shape. Thanks @jakeaturner for the contribution!
- **Supply Depot**: Pinned all curated image versions to ensure consistent baseline deployments. Thanks @jakeaturner for the contribution!
- **Supply Depot**: Bumped the default versions of CyberChef to 10.24.0 and Ollama to 0.24.0. Thanks @jakeaturner for the contribution!

## Version 1.32.1 - May 27, 2026

### Features

### Bug Fixes
- fix(logging): also write production logs to stdout for docker visibility (#870). Thanks @chriscrosstalk for the contribution!
- fix(KB): cursor on Always/Manual ingest policy buttons (#927). Thanks @chriscrosstalk for the contribution!

### Improvements
- perf(KB): swap Qdrant full-scroll for facet on source enumeration (#928). Thanks @chriscrosstalk for the contribution!
- chore(deps): bump various dependencies. Thanks @jakeaturner for the contribution!

## Version 1.32.0 - May 20, 2026

### Features
- **AI:** improved AMD GPU acceleration for Ollama via ROCm + HSA override (#804)
- **chat:** confirm-on-switch + one-chat-model-at-a-time enforcement (#ffa70a5)
- **content-manager:** add sortable file size column (#698), closes #685
- **content-updates:** show size, surface downloads in Active Downloads (#299b767)
- **Content:** custom ZIM library sources with pre-seeded mirrors (#593) (#62e75fd), closes #576
- **easy-setup:** split AI into its own conditional step (issue #905) (#0617d54), closes #907
- **GPU:** auto-remediate nomad_ollama passthrough loss on admin boot (#755) (#2997637), closes #208 #804
- **KB:** Always/Manual ingest policy toggle (RFC #883 §1/§4) (#894) (#8eb8809), closes #880 #886 #886 #886 #888 #888 #888 #888 #888
- **KB:** conditional warnings A + B on Stored Files (RFC #883 §6) (#563f86a), closes #891 #891 #890 #881
- **KB:** first-chat JIT prompt for ingest policy (RFC #883 Phase 3 task 12) (#fd153b4), closes #894 #894 #894
- **KB:** group admin docs into single row in Stored Files (RFC #883 §9) (#c64ec97)
- **KB:** guardrail modal at 50GB / 10%-free thresholds (RFC #883 §7) (#cf3a924), closes #897 #897 #894 #899
- **KB:** per-file ingest action + state indicator on Stored Files (RFC #883 §5) (#d850cb9), closes #907 #907 #907 #908
- **KB:** per-file ingest state machine (Phase 1 of RFC #883) (#888) (#743549c), closes #880 #886 #886 #886
- **KB:** ratio registry for disk + time estimates (Phase 1B of RFC #883) (#159d57b)
- **KB:** status pill + last-activity timestamp on Processing Queue (RFC #883 §5/§10) (#43ca584)
- **KB:** surface embedding-disk estimate in curated tier-change modal (RFC #883 §1) (#e68c753), closes #891 #891
- **KB:** wizard AI policy step (RFC #883 Phase 3 task 13) (#7a681d0), closes #899 #894 #894 #899
- **Maps:** regional map downloads via go-pmtiles extract (#780) (#94059b0)
- **maps:** show map coordinates on mouse move (#786) (#08838b1)

### Bug Fixes
- **AI:** add truncation DEBUG log (#e3b758f)
- **AI:** improve remote Ollama url validation to prevent SSRF vulnerability (#989a401)
- **AI:** pre-cap embed input + log fallback reason (#881) (#2dec5bf), closes #369 #670
- **AI:** preserve semver tag in DB on AMD Ollama updates (#019a5a4)
- **AI:** rewrite RAG query on first follow-up (off-by-one in skip-rewrite threshold) (#43645e4)
- **AI:** vendor-aware AMD HSA override + benchmark discrete-GPU detection (#a2e2f7f), closes #804 #804 #810
- **API:** accept notes, marker_type, and position on markers endpoints (#770) (#132ec9c), closes #768
- **API:** skip compression for Server-Sent Events (#798) (#4b21ea6)
- **content:** show selected tier on cards while downloads are in flight (#059cf2a), closes #36b6d8e
- **DockerService:** improve volume logic and documentation in forceReinstall (#501860a)
- **Downloads:** treat missing Content-Type as octet-stream (#848) (#3abf338)
- **install:** warn loudly on non-x86_64 architectures before pulling images (#797) (#cb129d2), closes #419
- **KB:** add re-embed and reset & rebuild opts to fix broken embeddings (#886) (#4c21196)
- **KB:** align chunks_per_mb column type with TS contract (#4d6b140)
- **KB:** blank-screen on panel open + tooltips on bulk-action buttons (#633a3c3), closes #892 #895 #post-#892
- **KB:** guardrail bypass during estimate load + Transition sibling (PR #901 review) (#7e768f3)
- **KB:** remove redundant Refresh button from Processing Queue (#4e8cadd), closes #893
- **KB:** respect Manual ingest policy on post-download dispatch (#a5fe52f), closes #909
- **KB:** silent maybe-later error + redundant prompt-state refetches (PR #899 review) (#9a684a5)
- **KB:** surface file-warning compute failures instead of masking as healthy (PR #895 review) (#a0047c1)
- **KB:** TierSelectionModal hook order + register IconLibrary (#6e5284e), closes #915
- **KB:** union Stored Files list with state-machine file paths (#898) (#8ed0bdf), closes #886 #888 #888
- **Maps:** render notes in marker popup when populated (#f41027c), closes #770
- **Maps:** send filename instead of full path to delete endpoint (#6a68bac)
- **models:** correct inverted belongsTo keys on ChatMessage.session (#921) (#82f67de)
- **queue:** singleton QueueService to stop ioredis connection leak (#ba53702), closes #872
- **RAG:** add start button in kb modal and ensure restart policy exists (#700) (#2d8a02f)
- **RAG:** anchor continuation-batch initial progress to overall-file frame (#889) (#f304d80)
- **RAG:** pace continuation batches when embedding is CPU-only (#a22c640)
- **RAG:** pass num_ctx and truncate to Ollama embed call (#763) (#7bebedc), closes #756 #369 #670
- **RAG:** report ZIM ingestion progress in overall-file frame (#d28eb9b)
- **RAG:** unbreak multi-batch ZIM ingestion (jobId dedupe) (#74cef75)
- **security:** canonicalize hostnames to block IPv4-mapped IPv6 IMDS bypass (#736c9bd)
- **security:** match IPv6 SSRF patterns against unbracketed hostnames (#b3dac9b)
- **System:** correct AMD VRAM in Graphics card + harden log probe (#d2f2172), closes #835 #850 #208
- **System:** correct NVIDIA VRAM in Graphics card (#835) (#6c799dd), closes #804
- **System:** self-heal stale updateAvailable flag after sidecar-driven update (#825) (#318276c)
- **System:** validate StartedAt with fallback to tail:500 (PR review) (#662a6c4)
- **UI:** Country Picker UX polish + auto-refresh stored files (#817) (#8c06b5b), closes #780
- **UI:** four fixes for the System Update page (#827) (#3a2e92a)
- **UI:** improve global map banner display logic (#702) (#5517e82)
- **UI:** wire map file delete confirmation to API (#732) (#e561ce8)
- **ZIM:** preserve co-existing Wikipedia corpora on cleanup (#884) (#5e2c599)

### Improvements

## Version 1.31.1 - April 21, 2026

### Features
- feat(content): custom ZIM library sources with pre-seeded mirrors (#593). Thanks @chriscrosstalk!
- feat(content-manager): add sortable file size column (#698). Thanks @chriscrosstalk!
- feat(ai-chat): allow cancelling in-progress model downloads (#701). Thanks @chriscrosstalk!
- feat(content-updates): show size, surface downloads in Active Downloads (#773). Thanks @chriscrosstalk!
- feat(maps): regional map downloads via go-pmtiles extract (#780). Thanks @bgauger!
- feat(maps): show map coordinates on mouse move (#786). Thanks @kennethbrewer3!
- feat(AI): re-enable AMD GPU acceleration for Ollama via ROCm + HSA override (#804). Thanks @chriscrosstalk!
- feat(GPU): auto-remediate nomad_ollama passthrough loss on admin boot (#878). Thanks @chriscrosstalk!
- feat(KB): per-file ingest state machine (Phase 1 of RFC #883) (#888). Thanks @chriscrosstalk!
- feat(KB): ratio registry for disk + time estimates (Phase 1B of RFC #883) (#891). Thanks @chriscrosstalk!
- feat(KB): group admin docs into single row in Stored Files (§9) (#892). Thanks @chriscrosstalk!
- feat(KB): status pill + last-activity on Processing Queue (§5/§10) (#893). Thanks @chriscrosstalk!
- feat(KB): Always/Manual ingest policy toggle (§1/§4) (#894). Thanks @chriscrosstalk!
- feat(KB): conditional warnings A + B on Stored Files (§6) (#895). Thanks @chriscrosstalk!
- feat(KB): surface embedding-disk estimate in curated tier-change modal (§1) (#897). Thanks @chriscrosstalk!
- feat(KB): first-chat JIT prompt for ingest policy (Phase 3 task 12) (#899). Thanks @chriscrosstalk!
- feat(KB): wizard AI policy step (Phase 3 task 13) (#900). Thanks @chriscrosstalk!
- feat(KB): guardrail modal at 50GB / 10%-free thresholds (§7) (#901). Thanks @chriscrosstalk!
- feat(easy-setup): split AI into its own conditional step (#908). Thanks @chriscrosstalk!
- feat(KB): per-file ingest action + state indicator on Stored Files (§5) (#909). Thanks @chriscrosstalk!
- feat(chat): confirm-on-switch + one-chat-model-at-a-time enforcement (#916). Thanks @chriscrosstalk!

### Bug Fixes
- fix(downloads): stage downloads to .tmp to prevent Kiwix loading partial files (#448). Thanks @artbird309!
- fix(security): close remaining security audit items 3 & 4 (CWE-918, CWE-209) (#552). Thanks @LuisMIguelFurlanettoSousa!
- fix(ai-chat): add null check to model name (#645). Thanks @hestela!
- fix(ai-chat): qwen2.5 loading on every chat message (#649). Thanks @hestela!
- fix(disk-collector): fix storage reporting for NFS mounts (#686). Thanks @bgauger!
- fix(rag): add start button in kb modal and ensure restart policy exists (#700). Thanks @hestela!
- fix(admin): only hide global map banner after download (#702). Thanks @Gujiassh!
- fix(maps): wire delete confirmation to API (#732). Thanks @cuyua9!
- fix: prevent ZIM corrupt file crash and deduplicate Ollama download logs (#741). Thanks @jakeaturner!
- fix(ai): stop local nomad_ollama when remote Ollama is configured (#744). Thanks @chriscrosstalk!
- fix(rag): repair ZIM embedding pipeline (sync filter, batch gate, DOM walk) (#745). Thanks @chriscrosstalk!
- fix(zim): accumulate across Kiwix pages to prevent empty Content Explorer (#746). Thanks @chriscrosstalk!
- fix(qdrant): disable anonymous telemetry by default (#747). Thanks @chriscrosstalk!
- fix(disk-display): gate NAS Storage label on network filesystem type (#749). Thanks @bgauger!
- fix(docker): write /app/version.json from VERSION build-arg (#754). Thanks @chriscrosstalk!
- fix(rag): pass num_ctx and truncate to Ollama embed call (#763). Thanks @chriscrosstalk!
- fix(api): accept notes, marker_type, and position on markers endpoints (#770). Thanks @jrsphoto!
- fix(install): warn loudly on non-x86_64 architectures before pulling images (#797). Thanks @chriscrosstalk!
- fix(stream): skip compression for Server-Sent Events (#798). Thanks @chriscrosstalk!
- fix(maps): Country Picker UX polish + auto-refresh stored files (#817). Thanks @chriscrosstalk!
- fix(System): self-heal stale updateAvailable flag after sidecar-driven update (#825). Thanks @jakeaturner!
- fix(settings/update): four UI/UX fixes for the System Update page (#827). Thanks @chriscrosstalk!
- fix(Maps): send filename instead of full path to delete endpoint (#829). Thanks @bgauger!
- fix(Maps): render notes in marker popup when populated (#830). Thanks @chriscrosstalk!
- fix(AI): vendor-aware AMD HSA override + benchmark discrete-GPU detection (#832). Thanks @chriscrosstalk!
- fix(System): correct NVIDIA VRAM in Graphics card (#850). Thanks @bgauger!
- fix(Downloads): treat missing Content-Type as octet-stream (#859). Thanks @bgauger!
- fix(AI): preserve semver tag in DB on AMD Ollama updates (#868). Thanks @chriscrosstalk!
- fix(AI): rewrite RAG query on first chat follow-up (#869). Thanks @chriscrosstalk!
- fix(RAG): unbreak multi-batch ZIM ingestion (jobId dedupe) (#872). Thanks @chriscrosstalk!
- fix(RAG): pace continuation batches when embedding is CPU-only (#873). Thanks @chriscrosstalk!
- fix(queue): singleton QueueService to stop ioredis connection leak (#877). Thanks @chriscrosstalk!
- fix(System): correct AMD VRAM in Graphics card + harden log probe (#879). Thanks @chriscrosstalk!
- fix(RAG): report ZIM ingestion progress in overall-file frame (#880). Thanks @chriscrosstalk!
- fix(KB): add re-embed and reset & rebuild options to fix broken embeddings (#886). Thanks @jakeaturner!
- fix(ZIM): preserve co-existing Wikipedia corpora on cleanup (#887). Thanks @chriscrosstalk!
- fix(RAG): anchor continuation-batch initial progress to overall-file frame (#889). Thanks @chriscrosstalk!
- fix(AI): pre-cap embed input + log fallback reason (#890). Thanks @chriscrosstalk!
- fix(KB): remove redundant Refresh button from Processing Queue (#896). Thanks @chriscrosstalk!
- fix(KB): union Stored Files list with state-machine file paths (#898). Thanks @chriscrosstalk!
- fix(KB): blank-screen on panel open + tooltips on bulk-action buttons (#907). Thanks @chriscrosstalk!
- fix(KB): TierSelectionModal hook order + register IconLibrary (#917). Thanks @chriscrosstalk!
- fix(content): show selected tier on cards while downloads are in flight (#918). Thanks @chriscrosstalk!
- fix(KB): respect Manual ingest policy on post-download dispatch (#919). Thanks @chriscrosstalk!
- fix(AI): improve remote Ollama url validation to prevent SSRF vuln (#920). Thanks @jakeaturner!
- fix(models): correct inverted belongsTo keys on ChatMessage.session (#921). Thanks @jakeaturner!

### Improvements
- docs: add Community Add-Ons page with field manuals + W3Schools packs (#753). Thanks @chriscrosstalk!
- docs: add map marker API reference (#783). Thanks @kennethbrewer3!
- docs: require linked issue for non-trivial PRs (#799). Thanks @chriscrosstalk!
- docs(map): updated notes on the map pin api (#803). Thanks @kennethbrewer3!
- docs: link to new WSL2 install guide from README and FAQ (#811). Thanks @chriscrosstalk!
- build(deps): bump picomatch in /admin (#544). Thanks @dependabot[bot]!
- build(deps): bump lodash from 4.17.23 to 4.18.1 in /admin (#643). Thanks @dependabot[bot]!
- build(deps-dev): bump vite from 6.4.1 to 6.4.2 in /admin (#677). Thanks @dependabot[bot]!
- build(deps): bump axios from 1.13.5 to 1.15.0 in /admin (#708). Thanks @dependabot[bot]!
- build(deps): bump @adonisjs/http-server from 7.8.0 to 7.8.1 in /admin (#724). Thanks @dependabot[bot]!
- build(deps): bump follow-redirects from 1.15.11 to 1.16.0 in /admin (#729). Thanks @dependabot[bot]!
- build(deps): bump protocol-buffers-schema from 3.6.0 to 3.6.1 in /admin (#736). Thanks @dependabot[bot]!
- build(deps): bump protobufjs from 7.5.4 to 7.5.5 in /admin (#737). Thanks @dependabot[bot]!

## Version 1.31.1 - April 21, 2026

### Features
- **AI Assistant**: Added improved support for AMD GPU acceleration for Ollama via ROCm + HSA override. Thanks @chriscrosstalk for the contribution!
- **Content Explorer**: Added support for custom ZIM library sources and pre-seeded ZIM library mirrors in addition to the default Kiwix library. Thanks @chriscrosstalk for the contribution!
- **Content Manager**: Content update sizes and downloads are now properly displayed in Active Downloads with progress bars and friendly names. Thanks @chriscrosstalk for the contribution!
- **Maps**: Map regions can now be extracted and downloaded locally from PMTiles to avoid the need for a full global map download for users who only want specific regions. Thanks @bgauger for the contribution!

### Bug Fixes
- **API**: Compression is now skipped for Server-Sent Events (SSE) responses to prevent issues with streaming endpoints. Thanks @chriscrosstalk for the fix!
- **Maps**: Fixed logic issues with the global map banner display. Thanks @Gujiassh for the fix!
- **Maps**: The selected map file is now properly deleted after confirming the action in the UI. Thanks @cuyua9 for the fix!
- **System**: Fixed an issue where the a pending update could still be indicated in the UI even after the system was updated successfully. Thanks @jakeaturner for the fix!

### Improvements
- **Build**: The Command Center image now uses the VERSION build arg to write `app/version.json` with the current version for improved version tracking and debugging, even in RC environments. Thanks @chriscrosstalk for the contribution!
- **Content Manager**: Added a sortable file size column to the ZIM files table in the Content Manager for easier management of storage space. Thanks @chriscrosstalk for the contribution!
- **Dependencies**: All package.json dependencies have been pinned to specific versions to ensure stability and reduce the risk of unexpected breaking changes/supply-chain compromises from upstream packages. Thanks @jakeaturner for the contribution!
- **Dependencies**: Updated various dependencies to close security vulnerabilities and improve stability
- **Docs**: Update CONTIRBUTING.md to require an issue to be opened before submitting a PR for non-trivial changes to ensure proper discussion and review of proposed changes. Thanks @chriscrosstalk for the contribution!
- **Docs**: Added the map markers endpoints to the API reference documentation. Thanks @kennethbrewer3 for the contribution!
- **Docs**: Added a link to the new WSL2 install guide in the README and FAQ. Thanks @chriscrosstalk for the contribution!
- **Install**: The install script now warns loudly if the user is attempting to install on a non-x86_64/amd64 platform to prevent unsupported installations and potential issues. Thanks @chriscrosstalk for the contribution!
- **Maps**: The maps API endpoints now properly accept and validate notes, marker_type, and position data for map markers and persist them in the database for retrieval in the UI. Thanks @jrsphoto for the contribution!
- **Maps**: The current coordinates of the mouse pointer can now be displayed in the map viewer for easier navigation and exploration. Thanks @kennethbrewer3 for the contribution!
- **RAG**: Nomad now properly passed `num_ctx` and truncation to the Ollama embedding endpoint to ensure that the context window of the model is best utilized for embeddings. Thanks @chriscrosstalk for the contribution!
- **RAG**: Added a manual start button for Qdrant and a self-healing mechanism for Qdrant's restart-policy to ensure that the vector database is running properly for embedding and retrieval tasks. Thanks @hestela for the contribution!

## Version 1.31.1 - April 21, 2026

### Features

### Bug Fixes
- **AI Assistant**: In-progress model downloads can now be cancelled properly and the progress UI now matches that of file downloads. Thanks @chriscrosstalk for the contribution!
- **AI Assistant**: Fixed an issue where the AI Assistant settings page could crash if a model object did not have a details property. Thanks @hestela for the fix!
- **AI Assistant**: Fixed an issue with non-embeddable files being queued for embedding and flooding logs with errors. Thanks @sbruschke for the bug report and @chriscrosstalk for the fix!
- **AI Assistant**: Fixed an issue with ZIM batch embedding using the wrong batch count and causing remaining batches to be skipped. Thanks @sbruschke for the bug report and @chriscrosstalk for the fix!
- **AI Assistant**: Fixed an issue with ZIM content extraction only extracting the first-level children of the article body and thus missing a lot of content. Thanks @sbruschke for the bug report and @chriscrosstalk for the fix!
- **Disk Collector**: Improved reporting for NFS mount stats and display in the UI. Thanks @bgauger and @bravosierra99 for the contribution!
- **Downloads**: Downloads are now staged to .tmp files and atomically renamed upon completion to prevent issues with incomplete/corrupt files. Thanks @artbird309 for the contribution!
- **Downloads**: Removed a duplicate error listener and improved stability when handling Range requests for file downloads. Thanks @jakeaturner for the contribution!
- **Downloads**: Added improved handling for corrupt ZIM file downloads and removed duplicate Ollama download logs. Thanks @aegisman for the contribution!
- **Security**: Closed a potential SSRF vulnerability in the map file download functionality by implementing stricter URL validation and blocking private IP ranges. Thanks @LuisMIguelFurlanettoSousa for the fix!
- **Security**: Sanitized error messages from the backend to prevent potential information disclosure. Thanks @LuisMIguelFurlanettoSousa for the fix!
- **UI**: Fixed an issue with broken pagination for the Content Explorer that could cause some users to see a "No records found" message indefinitely. Thanks @johno10661 for the bug report and @chriscrosstalk for the fix!
- **UI**: Fixed an issue where all storage devices could report as "NAS Storage" regardless of actual type. Thanks @bgauger for the fix!

### Improvements
- **AI Assistant**: Now uses the currently loaded model for query rewriting and chat title generation for improved performance and consistency. Thanks @hestela for the contribution!
- **AI Assistant**: When a remote Ollama URL is configured, the Command Center will now attempt to stop Nomad's local Ollama container to free up resources and avoid confusion. Thanks @chriscrosstalk for the contribution!
- **Dependencies**: Updated various dependencies to close security vulnerabilities and improve stability
- **Docs**: Added a "Community Add-Ons" page to the documentation to highlight some of the amazing community contributions that have been made since launch. Thanks @chriscrosstalk for the contribution!
- **Privacy**: Added the appropriate environment variable to disable telemetry for the Qdrant container. Note that this will only take effect on new installations of if the Qdrant container is force re-installed on existing installations. Thanks @berkdamerc for the find and @chriscrosstalk for the contribution!

## Version 1.31.0 - April 3, 2026

### Features
- **AI Assistant**: Added support for remote OpenAI-compatible hosts (e.g. Ollama, LM Studio, etc.) to support running models on seperate hardware from the Command Center host. Thanks @hestela for the contribution!
- **AI Assistant**: Disabled Ollama Cloud support (not compatible with Nomad's architecture) and added support for flash_attn to improve performance of compatible models. Thanks @hestela for the contribution!
- **Information Library (Kiwix)**: The Kiwix container now uses an XML library file approach instead of a glob-based approach to inform the Kiwix container of available ZIM files. This allows for much more robust handling of ZIM files and avoids issues with the container failing to start due to incomplete/corrupt ZIM files being present in the storage directory. Thanks @jakeaturner for the contribution!
- **RAG**: Added support for EPUB file embedding into the Knowledge Base. Thanks @arn6694 for the contribution!
- **RAG**: Added support for multiple file uploads (<=5, 100mb each) to the Knowledge Base. Thanks @jakeaturner for the contribution!
- **Maps**: Added support for customizable location markers on the map with database persistence. Thanks @chriscrosstalk for the contribution!
- **Maps**: The global map file can now be downloaded directly from PMTiles for users who want to the full map and/or regions outside of the U.S. that haven't been added to the curated collections yet. Thanks @bgauger for the contribution!
- **Maps**: Added a scale bar to the map viewer with imperial and metric options. Thanks @chriscrosstalk for the contribution!
- **Downloads**: Added support/improvements for rich progress, friendly names, cancellation, and live status updates for active downloads in the UI. Thanks @chriscrosstalk for the contribution!
- **UI**: Converted all PNGs to WEBP for reduced image sizes and improved performance. Thanks @hestela for the contribution!
- **UI**: Added an Installed Models section to AI Assistant settings. Thanks @chriscrosstalk for the contribution!

### Bug Fixes
- **Maps**: The maps API endpoints now properly check for "X-Forwarded-Proto" to support scenarios where the Command Center is behind a reverse proxy that terminates TLS. Thanks @davidgross for the fix!
- **Maps**: Fixed an issue where the maps API endpoints could fail with an internal error if a hostname was used to access the Command Center instead of an IP address or localhost. Thanks @jakeaturner for the fix!
- **Queue**: Increased the BullMQ lockDuration to prevent jobs from being killed prematurely on slower systems. Thanks @bgauger for the contribution!
- **Queue**: Added better handling for very large downloads and user-initated cancellations. Thanks @bgauger for the contribution!
- **Install**: The install script now checks for the presence of gpg (required for NVIDIA toolkit install) and automatically attempts to install it if it's missing. Thanks @chriscrosstalk for the fix!
- **Security**: Added key validation to the settings read API endpoint. Thanks @LuisMIguelFurlanettoSousa for the fix!
- **Security**: Improved URL validation logic for ZIM downloads to prevent SSRF vulnerabilities. Thanks @sebastiondev for the fix!
- **UI**: Fixed the activity feed height in Easy Setup and added automatic scrolling to the latest message during installation. Thanks @chriscrosstalk for the contribution!

### Improvements

- **Dependencies**: Updated various dependencies to close security vulnerabilities and improve stability
- **Docker**: Nomad now adds 'com.docker.compose.project': 'nomad-managed' and 'io.nomad.managed': 'true' labels to all containers installed via the Command Center to improve compatibility with other Docker management tools and make it easier to identify and manage Nomad containers. Thanks @techyogi for the contribution!
- **Docs**: Added a simple API reference for power users and developers. Thanks @hestela for the contribution!
- **Docs**: Re-formatted the Quick Install command into multiple lines for better readability in the README. Thanks @samsara-02 for the contribution!
- **Docs**: Updated the CONTRIBUTING and FAQ guides with the latest information and clarified some common questions. Thanks @jakeaturner for the contribution!
- **Ops**: Bumped GitHub Actions to their latest versions. Thanks @salmanmkc for the contribution!
- **Performance**: Shrunk the bundle size of the Command Center UI significantly by optimizing dependencies and tree-shaking, resulting in faster load times and a snappier user experience. Thanks @jakeaturner for the contribution!
- **Performance**: Implemented gzip compression by default for all HTTP registered routes from the Command Center backend to further improve performance, especially on slower connections. The DISABLE_COMPRESSION environment variable can be used to turn off this feature if needed. Thanks @jakeaturner for the contribution!
- **Performance**: Added light caching of certain Docker socket interactions and custom AI Assistant name resolution to improve performance and reduce redundant calls to the Docker API. Thanks @jakeaturner for the contribution!
- **Performance**: Switched to Inertia router navigation calls where appropriate to take advantage of Inertia's built-in caching and performance optimizations for a smoother user experience. Thanks @jakeaturner for the contribution!

## Version 1.30.3 - March 25, 2026

### Features

### Bug Fixes
- **Benchmark**: Fixed an issue where CPU and Disk Write scores could be displayed as 0 if the measured values was less than half of the reference mark. Thanks @bortlesboat for the fix!
- **Content Manager**: Fixed a missing API client method that was causing ZIM file deletions to fail. Thanks @LuisMIguelFurlanettoSousa for the fix!
- **Install**: Fixed an issue where the install script could incorrectly report the Docker NVIDIA runtime as missing. Thanks @brenex for the fix!
- **Support the Project**: Fixed a broken link to Rogue Support. Thanks @chriscrosstalk for the fix!

### Improvements
- **AI Assistant**: Improved error reporting and handling for model downloads. Thanks @chriscrosstalk for the contribution!
- **AI Assistant**: Bumped the default version of Ollama installed to v0.18.1 to take advantage of the latest performance improvements and bug fixes.
- **Apps**: Improved error reporting and handling for service installation failures. Thanks @trek-e for the contribution!
- **Collections**: Updated various curated collection links to their latest versions. Thanks @builder555 for the contribution!
- **Cyberchef**: Bumped the default version of CyberChef installed to v10.22.1 to take advantage of the latest features and bug fixes.
- **Docs**: Added a link to the step-by-step installation guide and video tutorial. Thanks @chriscrosstalk for the contribution!
- **Install**: Increased the retries limit for the MySQL service in Docker Compose to improve stability during installation on systems with slower performance. Thanks @dx4956 for the contribution!
- **Install**: Fixed an issue where stale data could cause credentials mismatch in MySQL on reinstall. Thanks @chriscrosstalk for the fix!

## Version 1.30.0 - March 20, 2026

### Features
- **Night Ops**: Added our most requested feature — a dark mode theme for the Command Center interface! Activate it from the footer and enjoy the sleek new look during your late-night missions. Thanks @chriscrosstalk for the contribution!
- **Debug Info**: Added a new "Debug Info" modal accessible from the footer that provides detailed system and application information for troubleshooting and support. Thanks @chriscrosstalk for the contribution!
- **Support the Project**: Added a new "Support the Project" page in settings with links to community resources, donation options, and ways to contribute.
- **Install**: The main Nomad image is now fully self-contained and directly usable with Docker Compose, allowing for more flexible and customizable installations without relying on external scripts. The image remains fully backwards compatible with existing installations, and the install script has been updated to reflect the simpler deployment process.

### Bug Fixes
- **Settings**: Storage usage display now prefers real block devices over tempfs. Thanks @Bortlesboat for the fix!
- **Settings**: Fixed an issue where device matching and mount entry deduplication logic could cause incorrect storage usage reporting and missing devices in storage displays.
- **Maps**: The Maps page now respects the request protocol (http vs https) to ensure map tiles load correctly. Thanks @davidgross for the bug report!
- **Knowledge Base**: Fixed an issue where file embedding jobs could cause a retry storm if the Ollama service was unavailable. Thanks @skyam25 for the bug report!
- **Curated Collections**: Fixed some broken links in the curated collections definitions (maps and ZIM files) that were causing some resources to fail to download.
- **Easy Setup**: Fixed an issue where the "Start Here" badge would persist even after visiting the Easy Setup Wizard for the first time. Thanks @chriscrosstalk for the fix!
- **UI**: Fixed an issue where the loading spinner could look strange in certain use cases.
- **System Updates**: Fixed an issue where the update banner would persist even after the system was updated successfully. Thanks @chriscrosstalk for the fix!
- **Performance**: Various small memory leak fixes and performance improvements across the UI to ensure a smoother experience.

### Improvements
- **Ollama**: Improved GPU detection logic to ensure the latest GPU config is always passed to the Ollama container on update
- **Ollama**: The detected GPU type is now persisted in the database for more reliable configuration and troubleshooting across updates and restarts. Thanks @chriscrosstalk for the contribution!
- **Downloads**: Users can now dismiss failed download notifications to reduce clutter in the UI. Thanks @chriscrosstalk for the contribution!
- **Logging**: Changed the default log level to "info" to reduce noise and focus on important messages. Thanks @traxeon for the suggestion!
- **Logging**: Nomad's internal logger now creates it's own log directory on startup if it doesn't already exist to prevent errors on fresh installs where the logs directory hasn't been created yet.
- **Dozzle**: Dozzle shell access and container actions are now disabled by default. Thanks @traxeon for the recommendation!
- **MySQL & Redis**: Removed port exposure to host by default for improved security. Ports can still be exposed manually if needed. Thanks @traxeon for the recommendation!
- **Dependencies**: Various dependency updates to close security vulnerabilities and improve stability
- **Utility Scripts**: Added a check for the expected Docker Compose version (v2) in all utility scripts to provide clearer error messages and guidance if the environment is not set up correctly.
- **Utility Scripts**: Added an additional warning to the installation script to inform about potential overwriting of existing customized configurations and the importance of backing up data before running the installation script again.
- **Documentation**: Updated installation instructions to reflect the new option for manual deployment via Docker Compose without the install script.


## Version 1.29.0 - March 11, 2026

### Features
- **AI Assistant**: Added improved user guidance for troubleshooting GPU pass-through issues
- **AI Assistant**: The last used model is now automatically selected when a new chat is started
- **Settings**: Nomad now automatically performs nightly checks for available app updates, and users can select and apply updates from the Apps page in Settings

### Bug Fixes
- **Settings**: Fixed an issue where the AI Assistant settings page would be shown in navigation even if the AI Assistant was not installed, thus causing 404 errors when clicked
- **Security**: Path traversal and SSRF mitigations
- **AI Assistant**: Fixed an issue that was causing intermittent failures saving chat session titles

### Improvements
- **AI Assistant**: Extensive performance improvements and improved RAG intelligence/context usage

## Version 1.28.0 - March 5, 2026

### Features
- **RAG**: Added support for viewing active embedding jobs in the processing queue and improved job progress tracking with more granular status updates
- **RAG**: Added support for removing documents from the knowledge base (deletion from Qdrant and local storage)

### Bug Fixes
- **Install**: Fixed broken url's in install script and updated to prompt for Apache 2.0 license acceptance
- **Docs**: Updated legal notices to reflect Apache 2.0 license and added Qdrant attribution
- **Dependencies**: Various minor dependency updates to close security vulnerabilities

### Improvements
- **License**: Added Apache 2.0 license file to repository for clarity and legal compliance

## Version 1.27.0 - March 4, 2026

### Features
- **Settings**: Added pagination support for Ollama model list
- **Early Access Channel**: Allows users to opt in to receive early access builds with the latest features and improvements before they hit stable releases

### Bug Fixes

### Improvements
- **AI Assistant**: Improved chat performance by optimizing query rewriting and response streaming logic
- **CI/CD**: Updated release workflows to support release candidate versions
- **KV Store**: Improved type safety in KV store implementation

## Version 1.26.0 - February 19, 2026

### Features
- **AI Assistant**: Added support for showing reasoning stream for models with thinking capabilities
- **AI Assistant**: Added support for response streaming for improved UX

### Bug Fixes

### Improvements


## Version 1.25.2 - February 18, 2026

### Features

### Bug Fixes
- **AI Assistant**: Fixed an error from chat suggestions when no Ollama models are installed
- **AI Assistant**: Improved discrete GPU detection logic
- **UI**: Legacy links to /docs and /knowledge-base now gracefully redirect to the correct pages instead of showing 404 errors

### Improvements
- **AI Assistant**: Chat suggestions are now disabled by default to avoid overwhelming smaller hardware setups

## Version 1.25.1 - February 12, 2026

### Features

### Bug Fixes
- **Settings**: Fix potential stale cache issue when checking for system updates
- **Settings**: Improve user guidance during system updates

### Improvements


## Version 1.25.0 - February 12, 2026

### Features
- **Collections**: Complete overhaul of collection management with dynamic manifests, database tracking of installed resources, and improved UI for managing ZIM files and map assets
- **Collections**: Added support for checking if newer versions of installed resources are available based on manifest data
### Bug Fixes
- **Benchmark**: Improved error handling and status code propagation for better user feedback on submission failures
- **Benchmark**: Fix a race condition in the sysbench container management that could lead to benchmark test failures

### Improvements

---

## Version 1.24.0 - February 10, 2026

### 🚀 Features

- **AI Assistant**: Query rewriting for enhanced context retrieval
- **AI Assistant**: Allow manual scan and resync of Knowledge Base
- **AI Assistant**: Integrated Knowledge Base UI into AI Assistant page
- **AI Assistant**: ZIM content embedding into Knowledge Base
- **Downloads**: Display model download progress
- **System**: Cron job for automatic update checks
- **Docs**: Polished documentation rendering with desert-themed components

### 🐛 Bug Fixes

- **AI Assistant**: Chat suggestion performance improvements
- **AI Assistant**: Inline code rendering
- **GPU**: Detect NVIDIA GPUs via Docker API instead of lspci
- **Install**: Improve Docker GPU configuration
- **System**: Correct memory usage percentage calculation
- **System**: Show host OS, hostname, and GPU instead of container info
- **Collections**: Correct devdocs ZIM filenames in Computing & Technology
- **Downloads**: Sort active downloads by progress descending
- **Docs**: Fix multiple broken internal links and route references

### ✨ Improvements

- **Docs**: Overhauled in-app documentation with sidebar ordering
- **Docs**: Updated README with feature overview
- **GPU**: Reusable utility for running nvidia-smi

---

## Version 1.23.0 - February 5, 2026

### 🚀 Features

- **Maps**: Maps now use full page by default
- **Navigation**: Added "Back to Home" link on standard header pages
- **AI**: Fuzzy search for AI models list
- **UI**: Improved global error reporting with user notifications

### 🐛 Bug Fixes

- **Kiwix**: Avoid restarting the Kiwix container while download jobs are running
- **Docker**: Ensure containers are fully removed on failed service install
- **AI**: Filter cloud models from API response and fallback model list
- **Curated Collections**: Prevent duplicate resources when fetching latest collections
- **Content Tiers**: Rework tier system to dynamically determine install status on the server side

### ✨ Improvements

- **Docs**: Added pretty rendering for markdown tables in documentation pages

---

## Version 1.22.0 - February 4, 2026

### 🚀 Features

- **Content Manager**: Display friendly names (Title and Summary) instead of raw filenames for ZIM files
- **AI Knowledge Base**: Automatically add Nomad documentation to AI Knowledge Base on install

### 🐛 Bug Fixes

- **Maps**: Ensure map asset URLs resolve correctly when accessed via hostname
- **Wikipedia**: Prevent loading spinner overlay during download
- **Easy Setup**: Scroll to top when navigating between wizard steps
- **AI Chat**: Hide chat button and page unless AI Assistant is actually installed
- **Settings**: Rename confusing "Port" column to "Location" in Apps Settings

### ✨ Improvements

- **Ollama**: Cleanup model download logic and improve progress tracking

---

## Version 1.21.0 - February 2, 2026

### 🚀 Features

- **AI Assistant**: Built-in AI chat interface — no more separate Open WebUI app
- **Knowledge Base**: Document upload with OCR, semantic search (RAG), and contextual AI responses via Qdrant
- **Wikipedia Selector**: Dedicated Wikipedia content management with smart package selection
- **GPU Support**: NVIDIA and AMD GPU passthrough for Ollama (faster AI inference)

### 🐛 Bug Fixes

- **Benchmark**: Detect Intel Arc Graphics on Core Ultra processors
- **Easy Setup**: Remove built-in System Benchmark from wizard (now in Settings)
- **Icons**: Switch to Tabler Icons for consistency, remove unused icon libraries
- **Docker**: Avoid re-pulling existing images during install

### ✨ Improvements

- **Ollama**: Fallback list of recommended models if api.projectnomad.us is down
- **Ollama/Qdrant**: Docker images pinned to specific versions for stability
- **README**: Added website and community links
- Removed Open WebUI as a separate installable app (replaced by built-in AI Chat)

---

## Version 1.20.0 - January 28, 2026

### 🚀 Features

- **Collections**: Expanded curated categories with more content and improved tier selection modal UX
- **Legal**: Expanded Legal Notices and moved to bottom of Settings sidebar

### 🐛 Bug Fixes

- **Install**: Handle missing curl dependency on fresh Ubuntu installs
- **Migrations**: Fix timestamp ordering for builder_tag migration

---

## Version 1.19.0 - January 28, 2026

### 🚀 Features

- **Benchmark**: Builder Tag system — claim leaderboard spots with Nomad-themed tags (e.g., "Tactical-Llama-1234")
- **Benchmark**: Full benchmark with AI now required for community sharing; HMAC-signed submissions
- **Release Notes**: Subscribe to release notes via email
- **Maps**: Automatically download base map assets if missing

### 🐛 Bug Fixes

- **System Info**: Fall back to fsSize when disk array is empty (fixes "No storage devices detected")

---

## Version 1.18.0 - January 24, 2026

### 🚀 Features

- **Collections**: Improved curated collections UX with persistent tier selection and submit-to-confirm workflow

### 🐛 Bug Fixes

- **Benchmark**: Fix AI benchmark connectivity (Docker container couldn't reach Ollama on host)
- **Open WebUI**: Fix install status indicator

### ✨ Improvements

- **Docker**: Container URL resolution utility and networking improvements

---

## Version 1.17.0 - January 23, 2026

### 🚀 Features

- **System Benchmark**: Hardware scoring with Nomad Score, circular gauges, and community leaderboard submission
- **Dashboard**: User-friendly app names with "Powered by" open source attribution
- **Settings**: Updated nomenclature and added tiered content collections to Settings pages
- **Queues**: Support working all queues with a single command

### 🐛 Bug Fixes

- **Easy Setup**: Select valid primary disk for storage projection bar
- **Docs**: Remove broken service links that pointed to invalid routes
- **Notifications**: Improved styling
- **UI**: Remove splash screen
- **Maps**: Static path resolution fix

---

## Version 1.16.0 - January 20, 2026

### 🚀 Features

- **Apps**: Force-reinstall option for installed applications
- **Open WebUI**: Manage Ollama models directly from Command Center
- **Easy Setup**: Show selected AI model size in storage projection bar

### ✨ Improvements

- **Curated Categories**: Improved fetching from GitHub
- **Build**: Added dockerignore file

---

## Version 1.15.0 - January 19, 2026

### 🚀 Features

- **Easy Setup Wizard**: Redesigned Step 1 with user-friendly capability cards instead of app names
- **Tiered Collections**: Category-based content collections with Essential, Standard, and Comprehensive tiers
- **Storage Projection Bar**: Visual disk usage indicator showing projected additions during Easy Setup
- **Windows Support**: Docker Desktop support for local development with platform detection and NOMAD_STORAGE_PATH env var
- **Documentation**: Comprehensive in-app documentation (Home, Getting Started, FAQ, Use Cases)

### ✨ Improvements

- **Easy Setup**: Renamed step 3 label from "ZIM Files" to "Content"
- **Notifications**: Fixed auto-dismiss not working due to stale closure
- Added Survival & Preparedness and Education & Reference content categories

---

## Version 1.14.0 - January 16, 2026

### 🚀 Features

- **Collections**: Auto-fetch latest curated collections from GitHub

### 🐛 Bug Fixes

- **Docker**: Improved container state management

---

## Version 1.13.0 - January 15, 2026

### 🚀 Features

- **Easy Setup Wizard**: Initial implementation of the guided first-time setup experience
- **Maps**: Enhanced missing assets warnings
- **Apps**: Improved app cards with custom icons

### 🐛 Bug Fixes

- **Curated Collections**: UI tweaks
- **Install**: Changed admin container pull_policy to always

---

## Version 1.12.0 - 1.12.3 - December 24, 2025 - January 13, 2026

### 🚀 Features

- **System**: Check internet status on backend with custom test URL support

### 🐛 Bug Fixes

- **Admin**: Improved service install status management
- **Admin**: Improved duplicate install request handling
- **Admin**: Fixed base map assets download URL
- **Admin**: Fixed port binding for Open WebUI
- **Admin**: Improved memory usage indicators
- **Admin**: Added favicons
- **Admin**: Fixed container healthcheck
- **Admin**: Fixed missing ZIM download API client method
- **Install**: Fixed disk info file mount and stability
- **Install**: Ensure update script always pulls latest images
- **Install**: Use modern docker compose command in update script
- **Install**: Ensure update script is executable
- **Scripts**: Remove disk info file on uninstall

---

## Version 1.11.0 - 1.11.1 - December 24, 2025

### 🚀 Features

- **Maps**: Curated map region collections
- **Collections**: Map region collection definitions

### 🐛 Bug Fixes

- **Maps**: Fixed custom pmtiles file downloads
- **Docs**: Documentation renderer fixes

---

## Version 1.10.1 - December 5, 2025

### ✨ Improvements
- **Kiwix**: ZIM storage path improvements

---

## Version 1.10.0 - December 5, 2025

### 🚀 Features

- Disk info monitoring

### ✨ Improvements

- **Install**: Add Redis env variables to compose file
- **Kiwix**: Initial download and setup

---

## Version 1.9.0 - December 5, 2025

### 🚀 Features

- Background job management with BullMQ

### ✨ Improvements

- **Install**: Character escaping in env variables
- **Install**: Host env variable

---

## Version 1.8.0 - December 5, 2025

### 🚀 Features

- Alert and button styles redesign
- System info page redesign
- **Collections**: Curated ZIM Collections with slug, icon, and language support
- Custom map and ZIM file downloads (WIP)
- New maps system (WIP)

### ✨ Improvements

- **DockerService**: Cleanup old OSM stuff
- **Install**: Standardize compose file names

---

## Version 1.7.0 - December 5, 2025

### 🚀 Features

- Alert and button styles redesign
- System info page redesign
- **Collections**: Curated ZIM Collections
- Custom map and ZIM file downloads (WIP)
- New maps system (WIP)

### ✨ Improvements

- **DockerService**: Cleanup old OSM stuff
- **Install**: Standardize compose file names

---

## Version 1.6.0 - November 18, 2025

### 🚀 Features

- Added Kolibri to standard app library

### ✨ Improvements

- Standardize container names in management-compose

---

## Version 1.5.0 - November 18, 2025

### 🚀 Features

- Version footer and fix CI version handling

---

## Version 1.4.0 - November 18, 2025

### 🚀 Features

- **Services**: Friendly names and descriptions

### ✨ Improvements

- **Scripts**: Logs directory creation improvements
- **Scripts**: Fix typo in management-compose file path

---

## Version 1.3.0 - October 9, 2025

### 🚀 New Features

- Uninstall script now removes non-management Nomad app containers

### ✨ Improvements

- **OpenStreetMap**: Apply dir permission fixes more robustly

---

## Version 1.2.0 - October 7, 2025

### 🚀 New Features

- Added CyberChef to standard app library
- Added Dozzle to core containers for enhanced logs and metrics
- Added FlatNotes to standard app library
- Uninstall helper script available

### ✨ Improvements

- **OpenStreetMap**:
    - Fixed directory paths and access issues
    - Improved error handling
    - Fixed renderer file permissions
    - Fixed absolute host path issue
- **ZIM Manager**:
    - Initial ZIM download now hosted in Nomad GitHub repo for better availability

---

## Version 1.1.0 - August 20, 2025

### 🚀 New Features

**OpenStreetMap Installation**
- Added OpenStreetMap to installable applications
- Automatically downloads and imports US Pacific region during installation.
- Supports rendered tile caching for enhanced performance.

### ✨ Improvements

- **Apps**: Added start/stop/restart controls for each application container in settings
- **ZIM Manager**: Error-handling/resumable downloads + enhanced UI
- **System**: You can now view system information such as CPU, RAM, and disk stats in settings
- **Legal**: Added legal notices in settings
- **UI**: Added general UI enhancements such as alerts and error dialogs
- Standardized container naming to reduce potential for conflicts with existing containers on host system

### ⚠️ Breaking Changes

- **Container Naming**: As a result of standardized container naming, it is recommend that you do a fresh install of Nomad and any apps to avoid potential conflicts/duplication of containers

### 📚 Documentation

- Added release notes page

---

## Version 1.0.1 - July 11, 2025

### 🐛 Bug Fixes

- **Docs**: Fixed doc rendering
- **Install**: Fixed installation script URLs
- **OpenWebUI**: Fixed Ollama connection

---

## Version 1.0.0 - July 11, 2025

### 🚀 New Features

- Initial alpha release for app installation and documentation
- OpenWebUI, Ollama, Kiwix installation
- ZIM downloads & management

---

## Support

- **Discord:** [Join the Community](https://www.projectnomad.us/discord) — Get help, share your builds, and connect with other Nomad users
- **Bug Reports:** [GitHub Issues](https://github.com/hermes-os/nomad/issues)
- **Website:** [www.projectnomad.us](https://www.projectnomad.us)

---

*For the full changelog, see our [GitHub releases](https://github.com/hermes-os/nomad/releases).*
