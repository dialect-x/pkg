import {navigation} from './program.js'

const color = value => '#' + value.toString(16).padStart(6, '0')

// A single tab stop owns the native scroll position. Only rows in the
// current window have DOM identities, including partially visible ones.
export function listbox(box, send) {
  const track = document.createElement('div')
  track.setAttribute('role', 'presentation')
  box.setAttribute('role', 'listbox')
  box.append(track)
  const mounted = new Map()
  let current
  // Firefox can land half a logical pixel past an integer at a long list's
  // far edge. Do not feed that rounding error back into the program.
  const aligned = offset => Math.abs(box.scrollTop - offset) <= 0.5
  box.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
        current?.disabled || !navigation.includes(event.key)) return
    event.preventDefault()
    send('navigate', event.key)
  })
  box.addEventListener('scroll', () => {
    if (!current) return
    if (aligned(current.listing.offset)) return
    const top = Math.max(0, Math.round(box.scrollTop))
    if (current.disabled) box.scrollTop = current.listing.offset
    else if (top !== current.listing.offset) send('scroll', top)
  })
  function create(item) {
    const option = document.createElement('div')
    const chip = document.createElement('i')
    const label = document.createElement('span')
    const detail = document.createElement('code')
    option.setAttribute('role', 'option')
    chip.setAttribute('aria-hidden', 'true')
    option.append(chip, label, detail)
    const row = {option, chip, label, detail}
    let pressed
    option.addEventListener('pointerdown', () => { pressed = row.item })
    option.addEventListener('pointercancel', () => { pressed = null })
    option.addEventListener('click', event => {
      const hit = event.detail && pressed || row.item
      pressed = null
      if (current.disabled || mounted.get(item.key) !== row || hit.index !== row.item.index) return
      box.focus({preventScroll:true})
      if (event.detail === 2 && current.listing.selected === hit.index) send('navigate', 'Enter')
      else send('pick', hit)
    })
    return row
  }
  return (node, id) => {
    const same = current?.listing === node.listing
    if (current?.disabled !== node.disabled) {
      box.tabIndex = node.disabled ? -1 : 0
      box.setAttribute('aria-disabled', String(node.disabled))
    }
    current = node
    const {items, count, pitch, selected, offset} = node.listing
    if (same) {
      if (!aligned(offset)) box.scrollTop = offset
      return
    }
    track.style.height = count * pitch + 'px'
    const live = new Set(items.map(item => item.key))
    for (const [key, row] of mounted) {
      if (!live.has(key)) {
        mounted.delete(key)
        row.option.remove()
      }
    }
    let active
    for (const [i, item] of items.entries()) {
      let row = mounted.get(item.key)
      if (!row) {
        row = create(item)
        mounted.set(item.key, row)
      }
      const {option, chip, label, detail} = row
      row.item = item
      option.id = id + '-option-' + item.key
      option.setAttribute('aria-posinset', item.index + 1)
      option.setAttribute('aria-setsize', count)
      option.setAttribute('aria-selected', String(item.index === selected))
      if (item.index === selected) active = option.id
      option.style.top = item.index * pitch + 'px'
      option.style.height = pitch + 'px'
      chip.hidden = item.rgb < 0
      if (!chip.hidden) chip.style.backgroundColor = color(item.rgb)
      if (label.textContent !== item.label) label.textContent = item.label
      if (detail.textContent !== item.detail) detail.textContent = item.detail
      detail.hidden = !item.detail
      if (track.children[i] !== option) track.insertBefore(option, track.children[i] ?? null)
    }
    if (active) box.setAttribute('aria-activedescendant', active)
    else box.removeAttribute('aria-activedescendant')
    if (!aligned(offset)) box.scrollTop = offset
  }
}
