// One roving tab stop. The dX strip chooses the next enabled page.
export function tabKey(key, reverse = false) {
  switch (key) {
    case 'Home': return 'first'
    case 'End': return 'last'
    case 'ArrowLeft': return reverse ? 'next' : 'previous'
    case 'ArrowRight': return reverse ? 'previous' : 'next'
  }
}

export function tabs(box, send) {
  const buttons = new Map()
  const panel = document.createElement('div')
  panel.className = 'tab-page'
  panel.setAttribute('role','tabpanel')
  box.setAttribute('role','tablist')
  box.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
    const action = tabKey(event.key, getComputedStyle(box).direction === 'rtl')
    if (action) {
      event.preventDefault()
      send('tab',action)
    }
  })
  return {
    panel,
    sync(n, prefix) {
      const focused = box.contains(document.activeElement)
      const data = n.tabs
      panel.id = prefix + '-page'
      box.setAttribute('aria-disabled',String(n.disabled))
      const visible = new Set(data.items.map(item => item.id))
      for (const [id, b] of buttons) {
        if (visible.has(id)) continue
        buttons.delete(id)
        b.remove()
      }
      for (const [i, item] of data.items.entries()) {
        let b = buttons.get(item.id)
        if (!b) {
          b = document.createElement('button')
          b.type = 'button'
          b.id = prefix + '-tab-' + item.id
          b.setAttribute('role','tab')
          b.setAttribute('aria-controls',panel.id)
          b.addEventListener('click', () => {
            if (buttons.get(item.id) === b && !b.disabled) send('tab',item.id)
          })
          buttons.set(item.id,b)
        }
        const selected = item.id === data.selected
        b.disabled = n.disabled || item.disabled
        b.tabIndex = selected && !b.disabled ? 0 : -1
        b.setAttribute('aria-selected',String(selected))
        if (b.textContent !== item.label) b.textContent = item.label
        if (b !== box.children[i]) box.insertBefore(b,box.children[i] ?? null)
      }
      this.active = buttons.get(data.selected)
      panel.setAttribute('aria-labelledby',this.active.id)
      if (focused && !n.disabled && this.active !== document.activeElement) this.active.focus({preventScroll:true})
    },
    dispose() { buttons.clear(); panel.remove() },
  }
}
