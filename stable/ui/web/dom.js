import {Driver, Program} from './program.js'
import {connectGamepad} from './gamepad.js'
import {listbox} from './listbox.js'
import {grid} from './grid.js'
import {slider} from './slider.js'
import {scene} from './scene.js'
import {tabs} from './tabs.js'
import {chooseText, reader} from './upload.js'
import {sampleInk} from './palette.js'
import {available, chord, command, cycle, deferredFocus, isText, restore, takeFocusRequest} from './commands.js'

const apple = /Mac|iPad|iPhone|iPod/.test(navigator.platform)
const tags = {label: 'div', button: 'button', toggle: 'label', field: 'input', meter: 'progress',
  listbox: 'div', grid:'div', sample: 'div', download: 'button', slider: 'input', scene: 'button',
  tabs:'div', separator:'div', upload:'button', editor:'textarea'}
let nextSurface = 0

function download({name, text}) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], {type:'application/octet-stream'}))
  link.download = name
  try { link.click() } finally { setTimeout(() => URL.revokeObjectURL(link.href), 1000) }
}

function attribute(element, name, value) {
  if (value == null) element.removeAttribute(name)
  else if (element.getAttribute(name) !== String(value)) element.setAttribute(name, value)
}

function create(role, tag, send, upload) {
  const box = document.createElement(tag)
  const part = {box, input: box, caption: box, role, composing: false}
  if (role === 'button' || role === 'download') {
    box.type = 'button'
    if (role === 'button') {
      // The button already has a name and a shortcut. Keep hover help on
      // the painted caption so title cannot become a duplicate description.
      part.caption = document.createElement('span')
      box.append(part.caption)
    }
    box.addEventListener('click', () => send(role === 'download' ? 'download' : 'activate'))
  } else if (role === 'upload') {
    box.type = 'button'
    part.reader = reader(upload, send)
    box.addEventListener('click', part.reader.pick)
  } else if (role === 'listbox') {
    part.rows = listbox(box, send)
  } else if (role === 'grid') {
    part.rows = grid(box, send)
  } else if (role === 'slider' || role === 'separator') {
    part.slider = slider(box, send, role === 'separator')
  } else if (role === 'tabs') {
    part.tabs = tabs(box, send)
  } else if (role === 'scene') {
    part.scene = scene(box, send)
  } else if (role === 'sample') {
    box.setAttribute('role', 'img')
  } else if (role === 'toggle') {
    part.input = document.createElement('input')
    part.input.type = 'checkbox'
    part.caption = document.createElement('span')
    box.append(part.input, part.caption)
    part.input.addEventListener('change', () => send('activate'))
  } else if (isText(role)) {
    if (role === 'field') box.type = 'text'
    box.autocomplete = 'off'
    box.addEventListener('compositionstart', () => { part.composing = true })
    const edit = () => {
      if (!part.composing && !part.model.readOnly && part.model.text !== box.value) send('edit', box.value)
    }
    box.addEventListener('compositionend', () => { part.composing = false; edit() })
    box.addEventListener('input', event => { if (!event.isComposing) edit() })
    box.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229 || part.composing) return
      if ((role === 'field' && event.key === 'Enter') || event.key === 'Escape') {
        event.preventDefault()
        send(event.key === 'Enter' ? 'submit' : 'escape')
      }
    })
  } else if (role === 'meter') box.max = 100
  return part
}

function sync(part, node) {
  part.model = node
  const {box, input, caption} = part
  const {x, y, width, height, clip, role, tone, name, text} = node
  const insets = [clip.y - y, x + width - clip.x - clip.width,
                  y + height - clip.y - clip.height, clip.x - x]
  Object.assign(box.style, {
    left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px',
    clipPath: insets.some(n => n !== 0) ? 'inset(' + insets.join('px ') + 'px)' : '',
  })
  attribute(box, 'class', 'control ' + role)
  attribute(box, 'data-key', node.key)
  attribute(box, 'data-tone', tone)
  attribute(box, 'data-feedback', node.feedback)
  const shortcut = node.shortcut?.replace('Mod+', apple ? 'Meta+' : 'Control+')
  if (role === 'button' || role === 'toggle')
    attribute(caption, 'title', shortcut ? name + ' (' + shortcut + ')' :
      role === 'toggle' || name !== text ? name : null)
  attribute(input, 'aria-keyshortcuts', shortcut || null)
  if (role === 'label') {
    const level = tone === 'heading' ? 1 : tone === 'subheading' ? 2 : null
    attribute(box, 'role', level ? 'heading' : tone === 'status' ? 'status' : null)
    attribute(box, 'aria-level', level)
  } else {
    attribute(input, 'aria-label', name)
    if ('disabled' in input && input.disabled !== node.disabled) input.disabled = node.disabled
  }
  if (role === 'button') {
    attribute(caption, 'aria-hidden', name.trim() ? 'true' : null)
    attribute(box, 'aria-pressed', node.selectable ? node.checked : null)
  }
  if (part.rows || role === 'tabs') return
  if (part.slider) return part.slider.sync(node)
  if (role === 'scene') {
    attribute(box, 'aria-description', node.hint || null)
    return part.scene.sync(node)
  }
  if (role === 'sample') {
    box.style.backgroundColor = '#' + node.rgb.toString(16).padStart(6, '0')
    box.style.color = sampleInk(node.rgb)
  }
  if (role === 'toggle') input.checked = node.checked
  if (role === 'meter') {
    if (box.value !== node.percent || !box.hasAttribute('value')) box.value = node.percent
  } else if (isText(role)) {
    if (box.readOnly !== node.readOnly) box.readOnly = node.readOnly
    attribute(box, 'aria-invalid', node.feedback === 'error' ? 'true' : null)
    if (box.placeholder !== node.hint) box.placeholder = node.hint
    if (!part.composing && box.value !== text) {
      box.value = text
      // Start a replacement document on its first line, as in GtkTextView.
      // An echoed edit already matches and keeps its selection and viewport.
      if (role === 'editor') {
        box.setSelectionRange(0, 0)
        box.scrollTop = 0
      }
    }
  } else if (caption.textContent !== text) caption.textContent = text
}

// setSelectionRange can leave the caret offscreen. Textarea contents do not
// expose layout rectangles. Measure the same wrapped line in a hidden sibling
// on explicit requests only, without writing the live value or its undo stack.
function selectEditor(input, {start, end}) {
  input.setSelectionRange(start, end, 'forward')
  if (input.scrollHeight <= input.clientHeight) return
  const style = getComputedStyle(input)
  const line = document.createElement('div')
  line.setAttribute('aria-hidden', 'true')
  const width = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  Object.assign(line.style, {position:'absolute', visibility:'hidden', pointerEvents:'none',
    top:'0', left:'0', width:Math.max(1,width) + 'px'})
  for (const key of ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing',
    'wordSpacing','whiteSpace','overflowWrap','wordBreak','tabSize','direction']) line.style[key] = style[key]
  // Keep the entire last line for word wrapping and a box after a trailing LF.
  const text = input.value
  const next = text.indexOf('\n', end)
  line.textContent = (next < 0 ? text : text.slice(0,next)) + '\u200b'
  input.after(line)
  try {
    const caret = document.createRange()
    caret.setStart(line.firstChild, end)
    caret.collapse(true)
    const rect = caret.getClientRects()[0]
    const y = rect ? rect.top + rect.height/2 - line.getBoundingClientRect().top : line.offsetHeight
    input.scrollTop = y + parseFloat(style.paddingTop) - input.clientHeight/2
  } finally { line.remove() }
}

// Keyed DOM objects retain native focus, IME state and text selection.
function surface(root, route, upload, modal = false) {
  const items = new Map()
  const resume = deferredFocus()
  const prefix = 'dx-' + (++nextSurface) + '-'
  let current = [], active = false
  const focusedKey = () => current.find(n => items.get(n.key).box.contains(document.activeElement))?.key
  const target = part => part.tabs?.active ?? part.input
  function focus(node) {
    if (node) target(items.get(node.key)).focus({preventScroll:true})
  }
  function pointer() {
    root.removeAttribute('data-gamepad')
  }
  function keyboard(event) {
    if (!active || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
    const key = focusedKey()
    const source = items.get(key)
    if (source?.composing) return
    if (modal && event.key === 'Tab' && !event.altKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault()
      focus(cycle(current, key, event.shiftKey))
      return
    }
    const editing = isText(source?.role)
    if (event.target.closest('input[type=text],textarea,[contenteditable]') && event.target !== source?.box) return
    const primary = apple ? event.metaKey : event.ctrlKey
    const extra = event.altKey || (apple ? event.ctrlKey : event.metaKey)
    const target = command(current, chord(event.key, primary, event.shiftKey, extra), editing)
    if (!target) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) route(target.key, 'invoke', target.shortcut)
  }
  root.addEventListener('keydown', keyboard)
  function paint(nodes, enabled = true) {
    active = enabled
    let requested
    const focused = document.activeElement
    const index = current.findIndex(n => items.get(n.key).box.contains(focused))
    const returning = resume(nodes, enabled, current[index]?.key, focused === document.body || !focused)
    const visible = new Map(nodes.map(n => [n.key, n]))
    if (index >= 0 && !available(visible.get(current[index].key))) focused.blur()
    current = nodes
    const labels = new Map()
    for (const n of nodes) {
      if (isText(n.role) && visible.get(n.labelKey)?.role === 'label') labels.set(n.labelKey, n.key)
    }
    for (const [key, part] of items) {
      if (!visible.has(key)) {
        items.delete(key)
        part.reader?.dispose()
        part.scene?.dispose()
        part.slider?.dispose()
        part.tabs?.dispose()
        part.box.remove()
      }
    }
    const offsets = new Map()
    function place(parent, child) {
      const i = offsets.get(parent) ?? 0
      const before = parent.children[i]
      if (before !== child) parent.insertBefore(child, before ?? null)
      offsets.set(parent, i + 1)
    }
    for (const node of nodes) {
      const {key, role} = node
      const tag = labels.has(key) ? 'label' : tags[role]
      let part = items.get(key)
      if (part?.role !== role || part.box.localName !== tag || part.model.readOnly !== node.readOnly) {
        part?.reader?.dispose()
        part?.scene?.dispose()
        part?.slider?.dispose()
        part?.tabs?.dispose()
        part?.box.remove()
        part = create(role, tag, (type, value) => {
          if (active && items.get(key) === part && !part.model.disabled) route(key, type, value)
        }, upload)
        items.set(key, part)
      }
      if (takeFocusRequest(part, node, active)) requested = part
      sync(part, node)
      part.reader?.sync(node, active)
      attribute(part.box, 'id', prefix + key)
      if (role === 'separator')
        attribute(part.box, 'aria-controls', visible.has(node.controls) ? prefix + node.controls : null)
      if (labels.has(key)) attribute(part.box, 'for', prefix + labels.get(key))
      if (isText(role)) {
        const linked = visible.get(node.errorKey)?.role === 'label'
        attribute(part.box, 'aria-describedby', linked ? prefix + node.errorKey : null)
      }
      const parent = items.get(node.panel)?.tabs?.panel ?? root
      place(parent, part.box)
      if (part.tabs) {
        part.tabs.sync(node, prefix + key)
        place(root, part.tabs.panel)
      }
      part.rows?.(node, prefix + key)
    }
    if (!active) return
    if (requested) {
      const {input, model} = requested
      input.focus({preventScroll: true})
      // Enter from a title should resume writing at the editor's caret.
      if (input.tagName !== 'TEXTAREA') input.select?.()
      else if (model.selection && input.value === model.text) selectEditor(input, model.selection)
      return true
    } else if (returning && (!document.activeElement || document.activeElement === document.body)) {
      focus(returning)
    } else if (index >= 0 && document.activeElement !== focused) {
      if (root.contains(document.activeElement)) return
      if (root.contains(focused) && !focused.disabled && focused.tabIndex >= 0) focused.focus({preventScroll: true})
      else {
        const choices = nodes.map(n => target(items.get(n.key)))
        const order = [...choices.slice(index), ...choices.slice(0, index).reverse()]
        order.find(w => w.tabIndex >= 0 && !w.disabled)?.focus({preventScroll: true})
      }
    }
  }
  return {
    paint, focusedKey, focus,
    padTarget(scope) {
      const current = document.activeElement
      if (!active || (current && current !== document.body && !root.contains(current))) return
      const key = focusedKey()
      if (!items.get(key)?.composing) return {panel:this, scope, focus:key ?? -1}
    },
    focusKey(key) { focus(current.find(n => n.key === key && available(n))) },
    indicate() {
      root.setAttribute('data-gamepad', '')
      root.addEventListener('pointerdown', pointer, {capture:true, once:true})
    },
    dispose() {
      active = false
      pointer()
      root.removeEventListener('pointerdown', pointer, true)
      root.removeEventListener('keydown', keyboard)
      for (const part of items.values()) {
        part.reader?.dispose()
        part.scene?.dispose()
        part.slider?.dispose()
        part.tabs?.dispose()
      }
      items.clear()
      root.replaceChildren()
    },
  }
}

export function mount(root, api, options = {}) {
  function route(key, type, value) {
    if (type === 'download') {
      const file = driver.app.download(key)
      if (file) (options.download ?? download)(file)
    } else driver.send(key, type, value)
  }
  const upload = options.upload ?? chooseText
  const page = surface(root, route, upload)
  let overlay, opener
  function close() {
    const {box, panel} = overlay
    overlay = null
    panel.dispose()
    box.close()
    box.remove()
  }
  function paint(nodes, dialog) {
    if (!dialog) {
      const returning = !!overlay
      if (overlay) close()
      const requested = page.paint(nodes)
      if (returning && !requested) page.focus(restore(nodes, opener))
      return
    }
    if (!overlay) opener = page.focusedKey()
    if (overlay && overlay.key !== dialog.key) close()
    page.paint(dialog.background, false)
    if (!overlay) {
      const box = document.createElement('dialog')
      box.className = 'gui-dialog'
      document.body.append(box)
      overlay = {key:dialog.key, box, panel:surface(box, route, upload, true)}
      box.addEventListener('cancel', event => {
        event.preventDefault()
        if (overlay?.box === box) route(overlay.dismiss, 'invoke', 'Escape')
      })
    }
    overlay.dismiss = dialog.dismiss
    const {box, panel} = overlay
    attribute(box, 'aria-label', dialog.title)
    box.style.width = dialog.width + 'px'
    box.style.height = dialog.height + 'px'
    panel.paint(nodes)
    if (!box.open) {
      box.showModal()
      panel.focus(nodes.find(n => n.focus && available(n)) ?? nodes.find(available))
    }
  }

  // The page can scroll. A modal has to fit in the viewport, including
  // the border and margin reserved by .gui-dialog.
  const dimensions = () => {
    const w = root.clientWidth, h = root.clientHeight
    const dw = Math.max(1, document.documentElement.clientWidth - 8)
    const dh = Math.max(1, document.documentElement.clientHeight - 8)
    return [w, h, dw < w ? dw : -1, dh < h ? dh : -1]
  }
  const driver = new Driver(new Program(api, ...dimensions()), {
    clock: () => performance.now(),
    animate(callback) {
      const id = requestAnimationFrame(callback)
      return () => cancelAnimationFrame(id)
    },
    schedule(ms, callback) {
      const id = setTimeout(callback, ms)
      return () => clearTimeout(id)
    },
    ...options,
    paint,
  })
  const fit = () => driver.resize(...dimensions())
  const resize = new ResizeObserver(fit)
  driver.start()
  const gamepad = connectGamepad(driver, options.gamepad,
    () => (overlay?.panel ?? page).padTarget(overlay?.key ?? -1))
  resize.observe(root)
  window.addEventListener('resize', fit)
  return {
    driver,
    dispose() {
      gamepad?.dispose()
      resize.disconnect()
      window.removeEventListener('resize', fit)
      driver.dispose()
      if (overlay) close()
      page.dispose()
    },
  }
}
