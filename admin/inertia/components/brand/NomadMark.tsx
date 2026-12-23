interface NomadMarkProps {
  /** Size and colour come from the class: `size-6 text-accent-ink`. Both parts draw in currentColor. */
  className?: string
  /** An accessible name. Leave it out where the mark sits beside the word "Nomad". */
  title?: string
}

/**
 * The Nomad mark: the favicon's hexagon and N (public/favicon.svg), drawn in currentColor so it
 * follows the theme at any size. The hexagon is the rounded, pointy-top silhouette of the
 * nomad-primary.svg lockup, which is kept for the README only. Pair the mark with the word
 * "Nomad" set as text, never baked into an image.
 */
export default function NomadMark({ className, title }: NomadMarkProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <path
        d="M11.16 2.09Q12 1.6 12.84 2.09L20.16 6.31Q21 6.8 21 7.77V16.23Q21 17.2 20.16 17.69L12.84 21.91Q12 22.4 11.16 21.91L3.84 17.69Q3 17.2 3 16.23V7.77Q3 6.8 3.84 6.31Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M8.75 7.5h2l2.5 5.25V7.5h2v9h-2l-2.5-5.25v5.25h-2Z" fill="currentColor" />
    </svg>
  )
}
