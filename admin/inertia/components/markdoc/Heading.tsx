import React, { JSX } from 'react'

export function Heading({
  level,
  id,
  children,
}: {
  level: number
  id: string
  children: React.ReactNode
}) {
  const Component = `h${level}` as keyof JSX.IntrinsicElements
  const styles: Record<number, string> = {
    // The page title matches the app's other page titles; sections step down from it.
    1: 'text-2xl font-semibold tracking-[-0.01em] text-ink pb-3 mb-6 mt-2 border-b border-line',
    2: 'text-xl font-semibold text-ink mb-4 mt-10',
    3: 'text-lg font-semibold text-ink mb-3 mt-8',
    4: 'text-base font-semibold text-ink mb-2 mt-6',
    5: 'text-base font-semibold text-ink-2 mb-2 mt-5',
    6: 'text-sm font-semibold text-ink-2 mb-2 mt-4',
  }

  return (
    // @ts-ignore
    <Component id={id} className={styles[level]}>
      {children}
    </Component>
  )
}
