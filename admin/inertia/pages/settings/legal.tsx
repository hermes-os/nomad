import { Head } from '@inertiajs/react'
import SettingsLayout from '~/layouts/SettingsLayout'

/**
 * Every outbound connection Nomad makes, by purpose. Keep it in step with the
 * code: whoever reads this page is deciding whether to put Nomad in a clinic, a
 * shelter or a boat, and a row that the code contradicts is a trust problem.
 * Where the rows come from:
 * - SystemService: Nomad update check, internet check (also run by Debug Info),
 *   newsletter. CheckUpdateJob and AutoUpdateService: the GitHub release list.
 * - CheckServiceUpdatesJob, AppAutoUpdateService, ContainerRegistryService: app
 *   update checks, including custom apps' registries.
 * - CollectionManifestService: the collections (SettingsLayout loads the Creator
 *   Packs one on every Settings page). ZimService: Kiwix OPDS listing, search and
 *   languages.
 * - KiwixCatalogService, CollectionUpdateService, ContentAutoUpdateService,
 *   DrugReferenceService, DownloadDrugDataJob: content updates and the FDA dataset.
 * - OllamaService: the model catalogue and model pulls.
 * - MapService: protomaps builds and extracts, the upstream maps repository.
 * - DockerService, the updater sidecar, CreatorPackService: downloads and pulls.
 * - BenchmarkService: the sysbench image, the benchmark model, the leaderboard.
 * - RagService: the embedding model pull and, through tesseract.js, OCR data (kept in
 *   storage/ocr). install/nomad-translate: Translate.
 * - OpenApiController: no row. The API Reference page loads nothing from other hosts, because
 *   Scalar's default fonts, Ask AI, Generate MCP and developer tools are turned off there.
 * - install/management_compose.yaml and the updaters: the Dozzle container. Its usage beacon and
 *   automatic release check are off where compose.yml has the two settings (new installations,
 *   and hosts whose updaters added them); then it fetches its release list and DuckDB only on
 *   request. An update does not refresh the updaters a host already has, so the row and the note
 *   also cover a host where both are still on.
 */
const NETWORK_CALLS: { purpose: string; hosts: string; when: string; sent: string }[] = [
  {
    purpose: 'Nomad update check',
    hosts: 'api.github.com (the hermes-os/nomad releases)',
    when: 'Twice a day (02:00 and 14:00 server time), when you open Settings > Updates, and hourly inside your update window when automatic Nomad updates are on.',
    sent: 'A plain request for the release list. Nothing beyond what every web request carries, such as your public IP address.',
  },
  {
    purpose: 'App update check',
    hosts: 'Docker Hub (auth.docker.io, registry-1.docker.io), ghcr.io, api.github.com, and the registry of any custom app you added',
    when: 'Daily at 03:00 server time, when you click Check for Updates in the Supply Depot or open an app\u2019s update dialog, and inside your update window when automatic app updates are on.',
    sent: 'The names of the installed app images, to look up their newest tags, download sizes and release notes.',
  },
  {
    purpose: 'Content catalogues',
    hosts: 'raw.githubusercontent.com and github.com (the hermes-os/nomad collections), opds.library.kiwix.org, and the Kiwix mirrors and custom libraries you browse',
    when: 'When you open Easy Setup or a Settings page, such as Content Explorer or Maps Manager. The last copy fetched is used when offline.',
    sent: 'Plain requests for the public catalogue files and for the folders you open. Content Explorer searches send the words you type and the language you chose to opds.library.kiwix.org.',
  },
  {
    purpose: 'Content update check',
    hosts: 'opds.library.kiwix.org, api.github.com (the upstream project\u2019s Crosstalk-Solutions/project-nomad-maps repository), the hosts of any newer files found, api.fda.gov',
    when: 'When you click Check for Content Updates under Settings > Updates, and inside your update window when automatic content updates are on. The FDA drug dataset is checked only in that window, and only when it is installed.',
    sent: 'The names of the ZIM files you have installed, to look up newer versions. Maps and the drug dataset are checked with plain requests, and newer files with a request for their size.',
  },
  {
    purpose: 'AI model catalogue',
    hosts: 'api.projectnomad.us (the upstream project)',
    when: 'When you open Settings > AI Assistant or Easy Setup, at most once a day, and when you click Refresh Models.',
    sent: 'A plain request for the list of recommended models. Nothing about your Nomad.',
  },
  {
    purpose: 'Maps',
    hosts: 'build-metadata.protomaps.dev, build.protomaps.com, github.com (the upstream project\u2019s Crosstalk-Solutions/project-nomad-maps repository)',
    when: 'Each time you open Maps Manager; the first time you open Maps or Maps Manager, for the map style files and a small world base map; and when you estimate or download a region or the world map.',
    sent: 'Plain requests. A region estimate or download also requests the map tiles of the area you chose.',
  },
  {
    purpose: 'Downloads',
    hosts: 'download.kiwix.org and its mirrors, github.com, api.fda.gov and download.open.fda.gov, Docker Hub, ghcr.io, the Ollama model registry, any address you enter yourself, and the Creator Packs server on builds that carry a Creator Packs key',
    when: 'When you install, update or download something, when a file is added to the Knowledge Base and its embedding model (nomic-embed-text) is not installed yet, when you run a benchmark (it pulls its test image and, for the AI test, a model), and inside your update window when automatic updates are on.',
    sent: 'The request for the file being downloaded.',
  },
  {
    purpose: 'Internet check',
    hosts: '1.1.1.1 (Cloudflare), api.github.com, api.projectnomad.us',
    when: 'When you open the Supply Depot, Easy Setup, Content Explorer or Debug Info. All three are tried at once; the address can be changed under Settings > Advanced.',
    sent: 'An empty request. The first reply means "online".',
  },
  {
    purpose: 'Benchmark leaderboard',
    hosts: 'benchmark.projectnomad.us (the upstream project\u2019s public leaderboard)',
    when: 'When you click Share on a benchmark result, and when a program calls Nomad\u2019s benchmark comparison API, which reads the public leaderboard statistics. The interface does not call it.',
    sent: 'On Share, your scores and hardware details: CPU and GPU model, cores and threads, RAM, disk type, CPU architecture, OS name and version, Nomad and Ollama versions, where it ran, and the builder tag you set unless you share anonymously. The statistics request is a plain request.',
  },
  {
    purpose: 'Release-notes newsletter',
    hosts: 'api.projectnomad.us (the upstream project)',
    when: 'Only when you enter an email address and subscribe.',
    sent: 'The email address you typed.',
  },
  {
    purpose: 'Translate language models',
    hosts: 'firefox.settings.services.mozilla.com, firefox-settings-attachments.cdn.mozilla.net',
    when: 'When the Translate app starts and a configured language pair has not been downloaded yet.',
    sent: 'Plain requests for the public model files.',
  },
  {
    purpose: 'OCR language data',
    hosts: 'cdn.jsdelivr.net',
    when: 'When an image or a scanned PDF is added to the Knowledge Base and the OCR data is not in Nomad\u2019s storage folder yet. It is kept there, so it is fetched once, not after every update.',
    sent: 'A plain request for the English OCR data file.',
  },
  {
    purpose: 'Log viewer (Dozzle)',
    hosts:
      'b.dozzle.dev (only while the usage beacon is on), api.github.com (Dozzle\u2019s release list), cdn.jsdelivr.net, extensions.duckdb.org',
    when: 'Only when you ask, in Service Logs & Metrics: opening Dozzle\u2019s announcements menu makes Dozzle fetch its release list, and opening SQL Analytics for a container makes your browser load the DuckDB query engine and its JSON extension. That holds while Dozzle\u2019s usage beacon and automatic release check are off, as on new installations. An installation set up before these settings shipped keeps both on after an update until /opt/nomad/compose.yml has them; while they are on, Dozzle also sends the beacon when it starts, and the beacon and a release check each time you open Service Logs & Metrics. The note below says how to check.',
    sent: 'Plain requests for the release list and the query engine\u2019s files. While the beacon is on, also the usage data listed in the note below. No logs or container names.',
  },
]

/**
 * The maps. MapLibre GL JS, react-map-gl and PMTiles are bundled into the admin app, and
 * Protomaps Basemaps is the style the base map follows. Each license is the one its own
 * package.json and license file state (admin/node_modules/NAME). The map data is OpenStreetMap's, which asks for this
 * credit wherever its data is shown; the Protomaps maps are built from it.
 */
const MAP_ATTRIBUTIONS: { name: string; description: string; href: string }[] = [
  {
    name: 'OpenStreetMap',
    description:
      'Map data \u00a9 OpenStreetMap contributors, available under the Open Database License (ODbL). The base map and the regional maps are built from it.',
    href: 'https://www.openstreetmap.org/copyright',
  },
  {
    name: 'MapLibre GL JS',
    description: "Map renderer bundled with Nomad's interface (BSD-3-Clause License)",
    href: 'https://maplibre.org',
  },
  {
    name: 'react-map-gl',
    description:
      "React components for MapLibre by vis.gl, bundled with Nomad's interface (MIT License)",
    href: 'https://github.com/visgl/react-map-gl',
  },
  {
    name: 'PMTiles',
    description:
      "Map tile archive reader by Protomaps, bundled with Nomad's interface (BSD-3-Clause License)",
    href: 'https://github.com/protomaps/pmtiles',
  },
  {
    name: 'Protomaps Basemaps',
    description: 'Map styles for the base map (BSD-3-Clause License)',
    href: 'https://github.com/protomaps/basemaps',
  },
]

export default function LegalPage() {
  return (
    <SettingsLayout>
      <Head title="Legal Notices" />
      <div className="xl:pl-72 w-full">
        <main className="px-4 sm:px-6 lg:px-12 py-6 lg:py-8 max-w-4xl">
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink mb-8">Legal Notices</h1>

          {/* License Agreement */}
          <section className="mb-10">
            <h2 className="text-xl font-semibold text-ink mb-4">License Agreement</h2>
            <p className="text-text-primary mb-3">Copyright 2024-2026 Crosstalk Solutions, LLC</p>
            <p className="text-text-primary mb-3">
              Licensed under the Apache License, Version 2.0 (the &quot;License&quot;);
              you may not use this file except in compliance with the License.
              You may obtain a copy of the License at
            </p>
            <p className="text-text-primary mb-3">
              <a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 hover:text-ink">https://www.apache.org/licenses/LICENSE-2.0</a>
            </p>
            <p className="text-text-primary">
              Unless required by applicable law or agreed to in writing, software
              distributed under the License is distributed on an &quot;AS IS&quot; BASIS,
              WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
              See the License for the specific language governing permissions and
              limitations under the License.
            </p>
          </section>

          {/* Third-Party Software */}
          <section className="mb-10">
            <h2 className="text-xl font-semibold text-ink mb-4">Third-Party Software Attribution</h2>
            <p className="text-text-primary mb-4">
              Nomad integrates the following open source projects. We are grateful to
              their developers and communities:
            </p>
            <ul className="space-y-3 text-text-primary">
              <li>
                <strong>Kiwix</strong> - Offline Wikipedia and content reader (GPL-3.0 License)
                <br />
                <a href="https://kiwix.org" target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 hover:text-ink">https://kiwix.org</a>
              </li>
              <li>
                <strong>Kolibri</strong> - Offline learning platform by Learning Equality (MIT License)
                <br />
                <a href="https://learningequality.org/kolibri" target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 hover:text-ink">https://learningequality.org/kolibri</a>
              </li>
              <li>
                <strong>Ollama</strong> - Local large language model runtime (MIT License)
                <br />
                <a href="https://ollama.com" target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 hover:text-ink">https://ollama.com</a>
              </li>
              <li>
                <strong>CyberChef</strong> - Data analysis and encoding toolkit by GCHQ (Apache 2.0 License)
                <br />
                <a href="https://github.com/gchq/CyberChef" target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 hover:text-ink">https://github.com/gchq/CyberChef</a>
              </li>
              <li>
                <strong>FlatNotes</strong> - Self-hosted note-taking application (MIT License)
                <br />
                <a href="https://github.com/dullage/flatnotes" target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 hover:text-ink">https://github.com/dullage/flatnotes</a>
              </li>
              <li>
                <strong>Qdrant</strong> - Vector search engine for AI knowledge base (Apache 2.0 License)
                <br />
                <a href="https://github.com/qdrant/qdrant" target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 hover:text-ink">https://github.com/qdrant/qdrant</a>
              </li>
              <li>
                <strong>IBM Plex Sans and IBM Plex Mono</strong> - Typefaces by IBM, bundled with
                Nomad&apos;s interface (SIL Open Font License 1.1)
                <br />
                <a
                  href="https://github.com/IBM/plex/blob/master/LICENSE.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-link underline underline-offset-2 hover:text-ink [overflow-wrap:anywhere]"
                >
                  https://github.com/IBM/plex/blob/master/LICENSE.txt
                </a>
              </li>
              {MAP_ATTRIBUTIONS.map((item) => (
                <li key={item.name}>
                  <strong>{item.name}</strong> - {item.description}
                  <br />
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link underline underline-offset-2 hover:text-ink [overflow-wrap:anywhere]"
                  >
                    {item.href}
                  </a>
                </li>
              ))}
            </ul>
            <p className="text-text-primary mt-4">
              Nomad also installs separate services as container images, such as the Dozzle log
              viewer, MySQL and Redis, and any apps you add from the Supply Depot. Each of them
              comes under its own license.
            </p>
          </section>

          {/* Privacy Statement */}
          <section className="mb-10">
            <h2 className="text-xl font-semibold text-ink mb-4">Privacy Statement</h2>
            <p className="text-text-primary mb-3">
              Nomad itself has no analytics, usage tracking or crash reporting, and it does not
              send your chats, notes, documents, or your library, Knowledge Base and AI searches
              anywhere. It does make network requests to fetch public catalogues, updates and the
              files you choose, and new installations turn off the usage beacon and automatic
              release check of the log viewer it bundles, Dozzle. This is the complete list:
            </p>
            {/* Below md four columns are too narrow to read, so each entry stacks. */}
            <ul className="md:hidden mb-4 divide-y divide-border-subtle border-y border-border-subtle">
              {NETWORK_CALLS.map((row) => (
                <li key={row.purpose} className="py-3">
                  <h3 className="font-semibold text-text-primary">{row.purpose}</h3>
                  <dl className="mt-1 space-y-1 text-sm text-text-primary">
                    <div>
                      <dt className="text-sm font-medium text-ink-2">Connects to</dt>
                      <dd className="[overflow-wrap:anywhere]">{row.hosts}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-medium text-ink-2">When</dt>
                      <dd>{row.when}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-medium text-ink-2">What is sent</dt>
                      <dd>{row.sent}</dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
            {/*
              Fixed column widths: with automatic ones, the long host names made the table wider
              than tablet and small laptop screens and left the last column a sliver.
              [overflow-wrap:anywhere] breaks a name that does not fit its column.
            */}
            <div className="hidden md:block overflow-x-auto mb-4">
              <table className="w-full table-fixed text-sm text-left text-text-primary border-collapse">
                <thead>
                  <tr className="border-b border-border-subtle">
                    <th scope="col" className="w-[15%] py-2 pr-4 font-semibold">Purpose</th>
                    <th scope="col" className="w-[32%] py-2 pr-4 font-semibold">Connects to</th>
                    <th scope="col" className="w-[28%] py-2 pr-4 font-semibold">When</th>
                    <th scope="col" className="w-[25%] py-2 font-semibold">What is sent</th>
                  </tr>
                </thead>
                <tbody className="align-top [overflow-wrap:anywhere]">
                  {NETWORK_CALLS.map((row) => (
                    <tr key={row.purpose} className="border-b border-border-subtle">
                      <th scope="row" className="py-2 pr-4 text-left font-medium">{row.purpose}</th>
                      <td className="py-2 pr-4">{row.hosts}</td>
                      <td className="py-2 pr-4">{row.when}</td>
                      <td className="py-2">{row.sent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-text-primary mb-3">
              Dozzle&rsquo;s usage beacon and automatic release check are turned off by two settings
              in the environment of its service in /opt/nomad/compose.yml: DOZZLE_NO_ANALYTICS=true
              and DOZZLE_RELEASE_CHECK_MODE=manual. New installations have them. An older
              installation gets them when you stop Nomad and re-run the installer, or from an update
              once its update scripts are new enough to add them; until then, check that file and add
              the two lines yourself. To turn either back on, change its value to false or automatic
              instead of deleting the line, which a later update may add back. While the beacon is on, it
              sends Dozzle&rsquo;s version and settings, the Docker version, an ID that identifies
              this Docker installation, host and running-container counts, and your browser&rsquo;s
              user agent to b.dozzle.dev each time Dozzle starts and each time you open Service Logs
              &amp; Metrics. A change takes effect the next time Dozzle is recreated, for example by
              a Nomad update.
            </p>
            <ul className="list-disc list-inside space-y-2 text-text-primary">
              <li><strong>Local-first:</strong> Your downloaded content, Knowledge Base documents, AI conversations and notes stay on this device. The AI Assistant runs locally; if you point it at another host in its settings, your chats go to that host instead.</li>
              <li><strong>No accounts:</strong> Nomad has no login. Anyone on your network can use it, so run it on a network you trust. Nomad is not designed to be exposed directly to the internet.</li>
              <li>
                <strong>Works offline:</strong> Everything installed keeps working without internet,
                with three exceptions: adding a file to the Knowledge Base fetches its embedding
                model if that is not installed yet; reading text out of an image or a scanned PDF
                fetches the OCR language data once, the first time it is needed; and Translate
                fetches each language model once.
              </li>
              <li><strong>Apps you install</strong> from the Supply Depot have their own network behaviour. The Supply Depot guide in Docs notes what each one does offline.</li>
            </ul>
          </section>

          {/* Content Disclaimer */}
          <section className="mb-10">
            <h2 className="text-xl font-semibold text-ink mb-4">Content Disclaimer</h2>
            <p className="text-text-primary mb-3">
              Nomad provides tools to download and access content from third-party sources
              including Wikipedia, Wikibooks, medical references, educational platforms, and other
              publicly available resources.
            </p>
            <p className="text-text-primary mb-3">
              Crosstalk Solutions, LLC does not create, control, verify, or guarantee the accuracy,
              completeness, or reliability of any third-party content. The inclusion of any content
              does not constitute an endorsement.
            </p>
            <p className="text-text-primary">
              Users are responsible for evaluating the appropriateness and accuracy of any content
              they download and use.
            </p>
          </section>

          {/* Medical Disclaimer */}
          <section className="mb-10">
            <h2 className="text-xl font-semibold text-ink mb-4">Medical and Emergency Information Disclaimer</h2>
            <p className="text-text-primary mb-3">
              Some content available through Nomad includes medical references, first aid guides,
              and emergency preparedness information. This content is provided for general
              informational purposes only.
            </p>
            <p className="text-text-primary mb-3 font-semibold">
              This information is NOT a substitute for professional medical advice, diagnosis, or treatment.
            </p>
            <ul className="list-disc list-inside space-y-2 text-text-primary mb-3">
              <li>Always seek the advice of qualified health providers with questions about medical conditions.</li>
              <li>Never disregard professional medical advice or delay seeking it because of something you read in offline content.</li>
              <li>In a medical emergency, call emergency services immediately if available.</li>
              <li>Medical information may become outdated. Verify critical information with current professional sources when possible.</li>
            </ul>
          </section>

          {/* Data Storage Notice */}
          <section className="mb-10">
            <h2 className="text-xl font-semibold text-ink mb-4">Data Storage</h2>
            <p className="text-text-primary mb-3">
              All data associated with Nomad is stored locally on your device:
            </p>
            <ul className="list-disc list-inside space-y-2 text-text-primary">
              <li><strong>Installation Directory:</strong> /opt/nomad</li>
              <li><strong>Downloaded Content:</strong> /opt/nomad/storage</li>
              <li><strong>Application Data:</strong> Nomad&apos;s database in /opt/nomad/mysql and its Redis data in /opt/nomad/redis. Installed apps keep their data in folders under /opt/nomad/storage, unless you gave an app another folder in the Supply Depot.</li>
            </ul>
            <p className="text-text-primary mt-3">
              You maintain full control over your data. Deleting these directories permanently
              removes all associated data. The uninstall script asks before it deletes /opt/nomad.
            </p>
          </section>

        </main>
      </div>
    </SettingsLayout>
  )
}
