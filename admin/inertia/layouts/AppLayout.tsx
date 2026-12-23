import AppShell from './AppShell'

export default function AppLayout({
  children,
}: {
  children: React.ReactNode
  /**
   * Kept so upstream pages that pass it still compile. It used to pick a smaller header than the
   * full-height branding block; the app bar is the only header now, so it changes nothing.
   */
  compact?: boolean
}) {
  return <AppShell footer>{children}</AppShell>
}
