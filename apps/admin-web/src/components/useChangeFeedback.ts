import { useLayoutEffect, useRef } from 'react'

function animate(node: HTMLElement, moved = 0) {
  if (!window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return
  const frames = moved
    ? [{ transform: 'translateY(' + Math.min(moved, 80) + 'px)', opacity: .5 }, { transform: 'translateY(0)', opacity: 1 }]
    : [{ backgroundColor: 'rgba(113, 86, 218, .2)' }, { backgroundColor: 'transparent' }]
  const run = node.animate?.(frames, {duration: moved ? 160 : 300, easing: 'ease-out'})
  return () => run?.cancel()
}

// Don't animate an initial load, a route change, or a refresh with identical data.
export function useChangeFeedback<T extends HTMLElement>(owner?: string, value?: string) {
  const ref = useRef<T>(null)
  const previous = useRef({owner, value})
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = {owner, value}
    if (ref.current && owner && owner === old.owner && old.value !== undefined && value !== undefined && old.value !== value)
      return animate(ref.current)
  }, [owner, value])
  return ref
}

export function useReviewTable(scope: string, items?: readonly {id: string; status: string}[]) {
  const ref = useRef<HTMLDivElement>(null)
  const previous = useRef<{scope: string; rows: Map<string, {status: string; top: number}>} | undefined>(undefined)
  const focused = useRef<string | null>(null)
  useLayoutEffect(() => {
    const container = ref.current
    if (!container || !items) {
      previous.current = undefined
      focused.current = null
      return
    }
    const old = previous.current?.scope === scope ? previous.current.rows : undefined
    const rows = new Map<string, {status: string; top: number}>()
    const nodes = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    const stop: Array<() => void> = []
    items.forEach(({id, status}, index) => {
      const node = nodes[index]
      if (!node) return
      const top = node.offsetTop
      rows.set(id, {status, top})
      const before = old?.get(id)
      if (!before) return
      if (before.status !== status || before.top > top) {
        const cancel = animate(node, Math.max(0, before.top - top))
        if (cancel) stop.push(cancel)
      }
    })
    const lost = focused.current
    if (lost && old?.has(lost) && !rows.has(lost) && document.activeElement === document.body) {
      const index = Array.from(old.keys()).indexOf(lost)
      const target = nodes[Math.min(index, nodes.length - 1)]?.querySelector<HTMLElement>('.button-link')
      const next = target ?? container.querySelector('h1')
      next?.focus({preventScroll:true})
    }
    previous.current = {scope, rows}
    const track = () => {
      const row = document.activeElement?.closest('tr')
      focused.current = row ? items[nodes.indexOf(row)]?.id ?? null : null
    }
    track()
    document.addEventListener('focusin', track)
    return () => {
      document.removeEventListener('focusin', track)
      stop.forEach(cancel => cancel())
    }
  }, [scope, items])
  return ref
}

