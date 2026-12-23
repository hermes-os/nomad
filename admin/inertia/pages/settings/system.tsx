import { Head } from '@inertiajs/react'
import SettingsLayout from '~/layouts/SettingsLayout'
import { SystemInformationResponse } from '../../../types/system'
import { formatBytes } from '~/lib/util'
import { getAllDiskDisplayItems } from '~/hooks/useDiskDisplayData'
import CircularGauge, { usageLevel } from '~/components/systeminfo/CircularGauge'
import HorizontalBarChart from '~/components/HorizontalBarChart'
import InfoCard from '~/components/systeminfo/InfoCard'
import Alert from '~/components/Alert'
import GpuPassthroughAlert from '~/components/GpuPassthroughAlert'
import { useSystemInfo } from '~/hooks/useSystemInfo'
import StatusCard from '~/components/systeminfo/StatusCard'
import StyledSectionHeader from '~/components/StyledSectionHeader'
import { IconCpu, IconDatabase, IconServer, IconDeviceDesktop, IconComponents } from '@tabler/icons-react'

// The memory bar follows the Memory Usage gauge's scale, in the storage bars' fills.
const MEMORY_BAR_FILL = {
  success: 'bg-success-solid',
  warning: 'bg-warning-solid',
  danger: 'bg-danger-solid',
} as const

export default function SettingsPage(props: {
  system: { info: SystemInformationResponse | undefined }
}) {
  const { data: info } = useSystemInfo({
    initialData: props.system.info,
  })

  // Use (total - available) to reflect actual memory pressure.
  // mem.used includes reclaimable buff/cache on Linux, which inflates the number.
  const memoryUsed = info?.mem.total && info?.mem.available != null
    ? info.mem.total - info.mem.available
    : info?.mem.used || 0
  const memoryUsagePercent = info?.mem.total
    ? ((memoryUsed / info.mem.total) * 100).toFixed(1)
    : 0

  const swapUsagePercent = info?.mem.swaptotal
    ? ((info.mem.swapused / info.mem.swaptotal) * 100).toFixed(1)
    : 0
  // A host without swap would show an empty 0 of 0 gauge, so the gauge is left out.
  const hasSwap = (info?.mem.swaptotal ?? 0) > 0

  const uptimeSeconds = info?.uptime.uptime || 0
  const uptimeDays = Math.floor(uptimeSeconds / 86400)
  const uptimeHours = Math.floor((uptimeSeconds % 86400) / 3600)
  const uptimeMinutes = Math.floor((uptimeSeconds % 3600) / 60)
  const uptimeDisplay = uptimeDays > 0
    ? `${uptimeDays}d ${uptimeHours}h ${uptimeMinutes}m`
    : uptimeHours > 0
      ? `${uptimeHours}h ${uptimeMinutes}m`
      : `${uptimeMinutes}m`

  // Build storage display items - fall back to fsSize when disk array is empty
  const storageItems = getAllDiskDisplayItems(info?.disk, info?.fsSize)

  return (
    <SettingsLayout>
      <Head title="System" />
      <div className="xl:pl-72 w-full">
        <main className="px-4 sm:px-6 lg:px-12 py-6 lg:py-8">
          <div className="mb-8">
            <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink mb-2">System</h1>
            <p className="text-ink-2">
              Real-time monitoring and diagnostics • Last updated: {new Date().toLocaleString()} •
              Refreshing data every 30 seconds
            </p>
          </div>
          {Number(memoryUsagePercent) > 90 && (
            <div className="mb-6">
              <Alert
                type="error"
                title="Very High Memory Usage Detected"
                message="System memory usage exceeds 90%. Performance degradation may occur."
                variant="bordered"
              />
            </div>
          )}
          <section className="mb-12">
            <StyledSectionHeader title="Resource Usage" />

            <div className={`grid grid-cols-1 md:grid-cols-2 gap-8 ${hasSwap ? 'lg:grid-cols-3' : ''}`}>
              <div className="bg-surface rounded-lg p-6 border border-line">
                <CircularGauge
                  value={info?.currentLoad.currentLoad || 0}
                  label="CPU Usage"
                  size="lg"
                  scale="usage"
                  subtext={`${info?.cpu.cores || 0} cores`}
                  icon={<IconCpu className="w-8 h-8" />}
                />
              </div>
              <div className="bg-surface rounded-lg p-6 border border-line">
                <CircularGauge
                  value={Number(memoryUsagePercent)}
                  label="Memory Usage"
                  size="lg"
                  scale="usage"
                  subtext={`${formatBytes(memoryUsed)} / ${formatBytes(info?.mem.total || 0)}`}
                  icon={<IconDatabase className="w-8 h-8" />}
                />
              </div>
              {hasSwap && (
                <div className="bg-surface rounded-lg p-6 border border-line">
                  <CircularGauge
                    value={Number(swapUsagePercent)}
                    label="Swap Usage"
                    size="lg"
                    scale="usage"
                    subtext={`${formatBytes(info?.mem.swapused || 0)} / ${formatBytes(info?.mem.swaptotal || 0)}`}
                    icon={<IconServer className="w-8 h-8" />}
                  />
                </div>
              )}
            </div>
          </section>
          <section className="mb-12">
            <StyledSectionHeader title="System Details" />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <InfoCard
                title="Operating System"
                icon={<IconDeviceDesktop className="w-5 h-5" />}
                variant="elevated"
                data={[
                  { label: 'Distribution', value: info?.os.distro },
                  { label: 'Kernel Version', value: info?.os.kernel },
                  { label: 'Architecture', value: info?.os.arch },
                  { label: 'Hostname', value: info?.os.hostname },
                  { label: 'Platform', value: info?.os.platform },
                ]}
              />
              <InfoCard
                title="Processor"
                icon={<IconCpu className="w-5 h-5" />}
                variant="elevated"
                data={[
                  { label: 'Manufacturer', value: info?.cpu.manufacturer },
                  { label: 'Brand', value: info?.cpu.brand },
                  { label: 'Cores', value: info?.cpu.cores },
                  { label: 'Physical Cores', value: info?.cpu.physicalCores },
                  {
                    label: 'Virtualization',
                    value: info?.cpu.virtualization ? 'Enabled' : 'Disabled',
                  },
                ]}
              />
              {info?.gpuHealth?.status === 'unsupported' && (
                <div className="lg:col-span-2">
                  <Alert
                    type="info"
                    title="No GPU acceleration available"
                    message={`${
                      info.gpuHealth.gpuVendor === 'intel' ? 'An Intel' : 'A'
                    } GPU is present, but Nomad can only accelerate the AI Assistant on NVIDIA (CUDA) and AMD (ROCm) hardware. Inference will run on the CPU, so expect lower throughput than the hardware suggests.`}
                    variant="bordered"
                  />
                </div>
              )}
              {info?.gpuHealth?.status === 'passthrough_failed' && (
                <div className="lg:col-span-2">
                  <GpuPassthroughAlert gpuHealth={info.gpuHealth} assistantName="AI Assistant" />
                </div>
              )}
              {info?.graphics?.controllers && info.graphics.controllers.length > 0 && (
                <InfoCard
                  title="Graphics"
                  icon={<IconComponents className="w-5 h-5" />}
                  variant="elevated"
                  data={info.graphics.controllers.map((gpu, i) => {
                    const prefix = info.graphics.controllers.length > 1 ? `GPU ${i + 1} ` : ''
                    return [
                      { label: `${prefix}Model`, value: gpu.model },
                      { label: `${prefix}Vendor`, value: gpu.vendor },
                      { label: `${prefix}VRAM`, value: gpu.vram ? `${gpu.vram} MB` : 'N/A' },
                    ]
                  }).flat()}
                />
              )}
            </div>
          </section>
          <section className="mb-12">
            <StyledSectionHeader title="Memory Allocation" />
            <div className="bg-surface rounded-lg p-8 border border-line">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-8">
                <div className="text-center">
                  <div className="text-3xl font-semibold text-ink mb-1">
                    {formatBytes(info?.mem.total || 0)}
                  </div>
                  <div className="text-sm text-ink-2">
                    Total RAM
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-3xl font-semibold text-ink mb-1">
                    {formatBytes(memoryUsed)}
                  </div>
                  <div className="text-sm text-ink-2">
                    Used RAM
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-3xl font-semibold text-ink mb-1">
                    {formatBytes(info?.mem.available || 0)}
                  </div>
                  <div className="text-sm text-ink-2">
                    Available RAM
                  </div>
                </div>
              </div>
              <div className="mb-2 text-right text-sm font-medium text-ink">
                {memoryUsagePercent}% utilized
              </div>
              <div className="relative h-3 bg-surface-2 rounded-full overflow-hidden border border-line">
                <div
                  className={`absolute left-0 top-0 h-full transition-all duration-1000 ${
                    MEMORY_BAR_FILL[usageLevel(Number(memoryUsagePercent))]
                  }`}
                  style={{ width: `${memoryUsagePercent}%` }}
                ></div>
              </div>
            </div>
          </section>
          <section className="mb-12">
            <StyledSectionHeader title="Storage Devices" />

            <div className="bg-surface rounded-lg p-8 border border-line">
              {storageItems.length > 0 ? (
                <HorizontalBarChart
                  items={storageItems}
                  progressiveBarColor={true}
                  statuses={[
                    {
                      label: 'Normal',
                      min_threshold: 0,
                      color_class: 'bg-desert-olive',
                    },
                    {
                      label: 'Warning - Usage High',
                      min_threshold: 75,
                      color_class: 'bg-desert-orange',
                    },
                    {
                      label: 'Critical - Disk Almost Full',
                      min_threshold: 90,
                      color_class: 'bg-desert-red',
                    },
                  ]}
                />
              ) : (
                <div className="text-center text-ink-2 py-8">
                  No storage devices detected
                </div>
              )}
            </div>
          </section>
          <section>
            <StyledSectionHeader title="System Status" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <StatusCard title="System Uptime" value={uptimeDisplay} />
              <StatusCard title="CPU Cores" value={info?.cpu.cores || 0} />
              <StatusCard title="Storage Devices" value={storageItems.length} />
            </div>
          </section>
        </main>
      </div>
    </SettingsLayout>
  )
}
