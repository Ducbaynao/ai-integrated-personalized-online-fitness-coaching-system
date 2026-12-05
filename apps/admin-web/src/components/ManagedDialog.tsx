import { useEffect, useRef, type HTMLAttributes } from 'react'
export function ManagedDialog({
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const dialog = ref.current
    const focusable = () =>
      [
        ...(dialog?.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ) ?? []),
      ].filter((e) => !e.hasAttribute('disabled'))
    focusable()[0]?.focus()
    const key = (e: KeyboardEvent) => {
      const nodes = focusable(),
        first = nodes[0],
        last = nodes.at(-1)
      if (e.key === 'Escape') {
        const cancel = nodes.find((n) =>
          /^(Hủy|Đóng|Bỏ qua)/.test(n.textContent?.trim() ?? ''),
        )
        if (cancel) {
          e.preventDefault()
          cancel.click()
        }
      }
      if (e.key === 'Tab' && e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus()
      }
      if (e.key === 'Tab' && !e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      if (previous?.isConnected) previous.focus()
    }
  }, [])
  return (
    <div ref={ref} tabIndex={-1} aria-label="Xử lý quản trị" {...props}>
      {children}
    </div>
  )
}
