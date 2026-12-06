export function dialogFocusables(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return [...root.querySelectorAll<HTMLElement>(
    'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])',
  )].filter(element => {
    if (element.matches(':disabled') || element.closest('[hidden], [inert]')) return false
    // Native summary remains reachable when details is closed; its contents do not.
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor.tagName === 'DETAILS' && !ancestor.hasAttribute('open')) {
        const summary = ancestor.querySelector('summary')
        if (!summary?.contains(element)) return false
      }
      if (ancestor === root) break
    }
    return true
  })
}
