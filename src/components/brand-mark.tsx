export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
    </span>
  )
}

export function BrandWordmark() {
  return (
    <>
      <BrandMark />
      <span className="brand-word shrink-0">AIEA</span>
      <span lang="en" className="text-xs leading-tight text-[var(--muted)]">AIEA Is Emulating Atoms</span>
    </>
  )
}
