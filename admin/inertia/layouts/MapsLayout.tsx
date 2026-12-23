import AppShell from './AppShell'

/** The map fills the space under the app bar; the page brings its own toolbar and no footer. */
export default function MapsLayout({ children }: { children: React.ReactNode }) {
  return <AppShell fill>{children}</AppShell>
}
