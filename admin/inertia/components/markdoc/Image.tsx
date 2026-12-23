export function Image({ src, alt, title }: { src: string; alt?: string; title?: string }) {
  return (
    <figure className="my-8">
      <div className="overflow-hidden rounded-lg border border-line">
        <img
          src={src}
          alt={alt || ''}
          title={title}
          className="w-full h-auto dark:brightness-[.85]"
          loading="lazy"
        />
      </div>
      {alt && (
        <figcaption className="mt-3 text-center text-sm text-ink-3">
          {alt}
        </figcaption>
      )}
    </figure>
  )
}
