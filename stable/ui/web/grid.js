import {gridMove} from './program.js'

// Browser scroll surfaces have a finite size. Keep ordinary files pixel exact
// and map a larger logical range onto a track both engines can represent.
function axis(view) {
  const end = Math.max(0, view.count * view.pitch - view.extent)
  const travel = Math.min(end, 8000000)
  const scale = travel ? end / travel : 1
  const position = view.offset / scale
  return {travel, position, read(value) {
    if (Math.abs(value - position) <= .5) return view.offset
    return Math.max(0, Math.min(end, Math.round(value * scale)))
  }}
}

function div(parent, role) {
  const el = document.createElement('div')
  el.setAttribute('role', role)
  parent.append(el)
  return el
}

function write(el, value) {
  if (el.textContent !== value) el.textContent = value
}

function aria(el, name, value) {
  const attr = 'aria-' + name
  if (value == null) el.removeAttribute(attr)
  else if (el.getAttribute(attr) !== String(value)) el.setAttribute(attr, value)
}

// Keep each surviving accessible in document order across scrolling and sorting.
function reconcile(parent, items, mounted, create, update) {
  const live = new Set(items.map(item => item.key))
  for (const [key, record] of mounted) {
    if (!live.has(key)) {
      record.box.remove()
      mounted.delete(key)
    }
  }
  for (const [at, item] of items.entries()) {
    let record = mounted.get(item.key)
    if (!record) {
      record = create(parent)
      mounted.set(item.key, record)
    }
    const before = parent.children[at]
    if (before !== record.box) parent.insertBefore(record.box, before ?? null)
    update(record, item, at)
  }
}

function line(parent, heading = false) {
  const box = div(parent, 'row')
  const label = div(box, heading ? 'columnheader' : 'rowheader')
  label.setAttribute('aria-colindex', '1')
  return {box, label, content:div(box, 'presentation'), cells:new Map()}
}

// The sticky plane contains only the visible rows. Its body and each line
// clip partial cells independently so the headers never move with the data.
export function grid(box, send) {
  box.setAttribute('role', 'grid')
  box.setAttribute('aria-readonly', 'true')
  const track = div(box, 'presentation'), plane = div(track, 'presentation')
  const header = line(plane, true), body = div(plane, 'presentation')
  plane.className = 'grid-plane'
  body.className = 'grid-body'
  header.box.setAttribute('aria-rowindex', '1')
  let current, x, y
  const mounted = new Map()
  box.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.shiftKey || current?.disabled) return
    const action = gridMove(event.key, event.ctrlKey || event.metaKey)
    if (action) {
      event.preventDefault()
      send('grid-move', action)
    }
  })
  function align() {
    if (x.read(box.scrollLeft) !== current.grid.columns.offset) box.scrollLeft = x.position
    if (y.read(box.scrollTop) !== current.grid.rows.offset) box.scrollTop = y.position
  }
  box.addEventListener('scroll', () => {
    if (!current) return
    if (current.disabled) return align()
    const left = x.read(box.scrollLeft), top = y.read(box.scrollTop)
    if (left !== current.grid.columns.offset || top !== current.grid.rows.offset)
      send('grid-scroll', {x:left, y:top})
  })
  function cell(parent) {
    const element = div(parent, 'gridcell')
    const record = {box:element}
    let pressed
    element.addEventListener('pointerdown', () => { pressed = record.hit })
    element.addEventListener('pointercancel', () => { pressed = null })
    element.addEventListener('click', event => {
      const hit = event.detail ? pressed : record.hit
      pressed = null
      if (current.disabled || !hit || !box.contains(element) ||
          hit.row.index !== record.hit.row.index || hit.column.index !== record.hit.column.index) return
      box.focus({preventScroll:true})
      if (event.detail === 2 && record.selected) send('grid-move', 'Enter')
      else send('grid-pick', hit)
    })
    return record
  }
  return (node, id) => {
    current = node
    const {rows, columns, cells, gutter, heading, sorted, descending} = node.grid
    if (box.tabIndex !== (node.disabled ? -1 : 0)) box.tabIndex = node.disabled ? -1 : 0
    aria(box, 'disabled', node.disabled)
    aria(box, 'rowcount', rows.count + 1)
    aria(box, 'colcount', columns.count + 1)
    x = axis(columns)
    y = axis(rows)
    // Percentages use the native scrollport including overlay scrollbar policy.
    track.style.width = 'calc(100% + ' + x.travel + 'px)'
    track.style.height = 'calc(100% + ' + y.travel + 'px)'
    plane.style.width = (gutter + columns.extent) + 'px'
    plane.style.height = (rows.pitch + rows.extent) + 'px'
    plane.style.setProperty('--row', rows.pitch + 'px')
    plane.style.setProperty('--gutter', gutter + 'px')
    plane.style.setProperty('--column', columns.pitch + 'px')
    function place(el, column) {
      el.style.left = (column.index * columns.pitch - columns.offset) + 'px'
      aria(el, 'colindex', column.index + 2)
    }
    write(header.label, heading)
    reconcile(header.content, columns.items, header.cells, parent => ({box:div(parent, 'columnheader')}),
      ({box:el}, column) => {
        place(el, column)
        write(el, column.label)
        aria(el, 'sort', column.key === sorted ? (descending ? 'descending' : 'ascending') : null)
      })
    let active
    reconcile(body, rows.items, mounted, line, (record, row, r) => {
      record.box.style.top = (row.index * rows.pitch - rows.offset) + 'px'
      aria(record.box, 'rowindex', row.index + 2)
      write(record.label, row.label)
      aria(record.label, 'label', (heading + ' ' + row.label).trim())
      reconcile(record.content, columns.items, record.cells, cell, (part, column, c) => {
        const el = part.box
        part.hit = {row, column}
        part.selected = row.index === rows.selected && column.index === columns.selected
        place(el, column)
        const key = id + '-cell-' + row.key + '-' + column.key
        if (el.id !== key) el.id = key
        aria(el, 'selected', part.selected)
        if (part.selected) active = el.id
        const value = cells[r][c]
        write(el, value)
        aria(el, 'label', value ? null : 'Empty')
      })
    })
    aria(box, 'activedescendant', active)
    align()
  }
}
