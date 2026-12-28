import Gtk from 'gi://Gtk?version=4.0'
import Gdk from 'gi://Gdk?version=4.0'
import GLib from 'gi://GLib'
import Gsk from 'gi://Gsk?version=4.0'
import Graphene from 'gi://Graphene'
import GObject from 'gi://GObject'
import Pango from 'gi://Pango'
import {Driver, Program} from '../web/program.js'
import {connectGamepad} from '../web/gamepad.js'
import {sampleInk} from '../web/palette.js'
import {available, chord, command, cycle, deferredFocus, isText, restore, takeFocusRequest} from '../web/commands.js'
import {editor} from './editor.js'
import {listbox, swatch} from './listbox.js'
import {grid} from './grid.js'
import {slider, separator} from './slider.js'
import {tabs, relate} from './tabs.js'
import {scene} from './scene.js'
import {download, chooseText} from './download.js'
import {reader} from '../web/upload.js'

export {installStyle} from './style.js'

const translation = (x, y) => new Gsk.Transform().translate(new Graphene.Point({x, y}))

// A clip is also the native pointer region. The child gets its original
// allocation even when only a strip of it is inside the viewport.
const Slot = GObject.registerClass(class Slot extends Gtk.Widget {
  vfunc_measure() { return [0, 0, -1, -1] }

  vfunc_size_allocate() {
    const n = this.node
    const child = this.editor?.scroll ?? this.widget
    child.allocate(n.width, n.height, -1, translation(n.x - n.clip.x, n.y - n.clip.y))
  }
})

const Surface = GObject.registerClass(class Surface extends Gtk.Widget {
  vfunc_focus(direction) {
    const d = Gtk.DirectionType
    if (this.onTab && (direction === d.TAB_FORWARD || direction === d.TAB_BACKWARD))
      return this.onTab(direction === d.TAB_BACKWARD)
    return super.vfunc_focus(direction)
  }

  vfunc_measure(orientation) {
    if (this.node) return [0, 0, -1, -1]
    if (this.panel) {
      const size = orientation === Gtk.Orientation.HORIZONTAL ? this.panel.width : this.panel.height
      return [size, size, -1, -1]
    }
    return orientation === Gtk.Orientation.HORIZONTAL ? [280, 680, -1, -1] : [420, 520, -1, -1]
  }

  vfunc_size_allocate(width, height) {
    this.onSize?.(width, height)
    const origin = this.node?.clip ?? {x:0, y:0}
    for (let slot = this.get_first_child(); slot; slot = slot.get_next_sibling()) {
      const c = slot.node.clip
      slot.allocate(c.width, c.height, -1, translation(c.x - origin.x, c.y - origin.y))
    }
  }
})

function labelRole(node) {
  if (node.tone === 'heading' || node.tone === 'subheading') return Gtk.AccessibleRole.HEADING
  return node.tone === 'status' ? Gtk.AccessibleRole.STATUS : Gtk.AccessibleRole.LABEL
}

function create(node, send, root, upload, refresh) {
  // GTK's AT-SPI bridge skips the entire subtree of a presentation widget.
  const slot = new Slot({overflow: Gtk.Overflow.HIDDEN, accessible_role: Gtk.AccessibleRole.GENERIC})
  let w
  switch (node.role) {
    case 'label': {
      w = new Gtk.Label({accessible_role: labelRole(node), ellipsize: Pango.EllipsizeMode.END})
      break
    }
    case 'button':
      w = node.selectable ? new Gtk.ToggleButton() : new Gtk.Button()
      w.connect('clicked', () => send('activate'))
      break
    case 'download':
      w = new Gtk.Button()
      w.connect('clicked', () => send('download'))
      break
    case 'upload':
      w = new Gtk.Button()
      slot.reader = reader(upload ?? ((suffix, task) => chooseText(root.get_root(), suffix, task)), send)
      w.connect('clicked', () => { slot.reader.pick() })
      break
    case 'sample':
      w = new Gtk.Overlay({accessible_role:Gtk.AccessibleRole.IMG, overflow:Gtk.Overflow.HIDDEN})
      slot.color = swatch()
      slot.sample = new Gtk.Label({css_classes:['sample']})
      w.set_child(slot.color)
      w.add_overlay(slot.sample)
      break
    case 'listbox':
      slot.list = listbox(send)
      w = slot.list.box
      break
    case 'grid':
      slot.grid = grid(send)
      w = slot.grid.box
      break
    case 'tabs':
      slot.group = new Surface({accessible_role:Gtk.AccessibleRole.TAB_PANEL})
      slot.group.node = {clip:{x:0,y:0,width:0,height:0}}
      slot.tabs = tabs(send, slot.group)
      w = slot.tabs.widget
      break
    case 'slider': case 'separator':
      slot.slider = node.role === 'slider' ? slider(send) : separator(send, root)
      w = slot.slider.widget
      break
    case 'scene':
      slot.scene = scene(slot, send)
      w = slot.scene.widget
      break
    case 'toggle':
      w = new Gtk.CheckButton()
      w.connect('toggled', () => send('activate'))
      break
    case 'editor': case 'field': {
      const preedit = active => {
        slot.composing = active
        refresh?.()
      }
      if (node.role === 'editor') {
        slot.editor = editor(send, preedit, node.readOnly)
        w = slot.editor.widget
      } else {
        w = new Gtk.Entry()
        w.get_delegate().connect('preedit-changed', (_, text) => preedit(!!text))
        // Paste can notify during deletion and emit one changed at the end.
        // set_text can emit two changes but notify only once. Publish the
        // value both signals have seen, regardless of which comes first.
        let changed, notified
        function publish() {
          if (changed !== notified) return
          const value = changed
          changed = notified = undefined
          if (value !== slot.node?.text) send('edit', value)
        }
        w.connect('changed', () => { changed = w.get_text(); publish() })
        w.connect('notify::text', () => { notified = w.get_text(); publish() })
        w.connect('activate', () => send('submit'))
      }
      const keys = new Gtk.EventControllerKey()
      keys.connect('key-pressed', (_, key) => {
        if (key !== Gdk.KEY_Escape || slot.composing) return false
        send('escape')
        return true
      })
      w.add_controller(keys)
      slot.keys = keys
      break
    }
    case 'meter':
      w = new Gtk.ProgressBar()
      break
    default: throw new Error('Unsupported control ' + node.role)
  }
  if (node.role === 'button' || node.role === 'toggle') {
    // tooltip_text would also become a description, repeating LABEL and
    // KEY_SHORTCUTS when assistive technology announces this control.
    w.connect('query-tooltip', (_, x, y, keyboard, tooltip) => {
      if (!slot.tip) return false
      tooltip.set_text(slot.tip)
      return true
    })
  }
  slot.widget = w
  const child = slot.editor?.scroll ?? w
  child.set_parent(slot)
  return slot
}

function sync(slot, n, request) {
  const old = slot.node
  slot.node = n
  const w = slot.widget
  if (old?.tone !== n.tone || old?.feedback !== n.feedback) {
    w.css_classes = ['control', 'role-' + n.role, n.tone, 'feedback-' + n.feedback]
    if (isText(n.role)) w.update_state([Gtk.AccessibleState.INVALID],
      [n.feedback === 'error' ? Gtk.AccessibleInvalidState.TRUE : Gtk.AccessibleInvalidState.FALSE])
    if (n.tone === 'heading' || n.tone === 'subheading')
      w.update_property([Gtk.AccessibleProperty.LEVEL], [n.tone === 'heading' ? 1 : 2])
  }
  if (old?.name !== n.name)
    w.update_property([Gtk.AccessibleProperty.LABEL], [n.name])
  if ((n.role === 'toggle' || n.role === 'button') &&
      (old?.name !== n.name || old?.shortcut !== n.shortcut || old?.text !== n.text)) {
    const shortcut = n.shortcut.replace('Mod+', 'Control+')
    slot.tip = shortcut ? n.name + ' (' + shortcut + ')' : n.role === 'toggle' || n.name !== n.text ? n.name : null
    w.has_tooltip = !!slot.tip
    if (shortcut) w.update_property([Gtk.AccessibleProperty.KEY_SHORTCUTS], [shortcut])
    else if (old?.shortcut) w.reset_property(Gtk.AccessibleProperty.KEY_SHORTCUTS)
  }
  if (w.sensitive === n.disabled) w.sensitive = !n.disabled
  if (n.role === 'meter') w.fraction = n.percent / 100
  else if (n.role === 'listbox') {
    if (old?.listing !== n.listing || old?.tone !== n.tone || slot.list.scroll.value !== n.listing.offset) slot.list.sync(n)
  }
  else if (slot.grid) slot.grid.sync(n)
  else if (slot.slider) slot.slider.sync(n)
  else if (slot.tabs) slot.tabs.sync(n)
  else if (n.role === 'scene') {
    if (old?.hint !== n.hint) {
      if (n.hint) w.update_property([Gtk.AccessibleProperty.DESCRIPTION], [n.hint])
      else if (old?.hint) w.reset_property(Gtk.AccessibleProperty.DESCRIPTION)
    }
    slot.scene.sync(n)
  }
  else if (n.role === 'sample') {
    if (slot.color.rgb !== n.rgb) {
      slot.color.rgb = n.rgb
      slot.color.queue_draw()
      slot.sample.css_classes = ['sample', sampleInk(n.rgb) === '#ffffff' ? 'light' : 'dark']
    }
    if (slot.sample.label !== n.text) slot.sample.label = n.text
  } else if (slot.editor) {
    slot.editor.sync(n.text, request ? n.selection : undefined)
  } else if (n.role === 'field') {
    if (w.placeholder_text !== n.hint) w.placeholder_text = n.hint
    if (w.get_text() !== n.text) w.set_text(n.text)
  } else {
    if (w.label !== n.text) w.label = n.text
    // GtkButton links its caption as LABELLED_BY. That relation wins over
    // LABEL even when the app supplies a more specific accessible name.
    if (n.role === 'button' && n.name !== n.text && (old?.name !== n.name || old?.text !== n.text))
      w.reset_relation(Gtk.AccessibleRelation.LABELLED_BY)
    if (n.selectable || n.role === 'toggle') w.active = n.checked
    if (n.role === 'label') {
      w.xalign = ['readout', 'subheading', 'caption'].includes(n.tone) ? 0.5 : n.tone === 'muted' ? 1 : 0
      if (n.tone === 'readout') {
        const attrs = new Pango.AttrList()
        const size = Math.floor(Math.min(n.width * 0.29, n.height * 0.65, 144))
        attrs.insert(Pango.attr_size_new_absolute(size * Pango.SCALE))
        w.attributes = attrs
      } else if (old?.tone === 'readout') w.attributes = null
    }
  }
  slot.queue_allocate()
}

function release(slot) {
  slot.reader?.dispose()
  slot.list?.dispose()
  slot.grid?.dispose()
  slot.slider?.dispose()
  slot.scene?.dispose()
  slot.tabs?.dispose()
  slot.group?.unparent()
  if (slot.editor) slot.editor.dispose()
  else slot.widget.unparent()
  slot.unparent()
}

// Keep a real accessible parent around the active page. Its allocation is
// the union of the visible children, in the same coordinates as the frame.
function fitPanel(group) {
  let x = Infinity, y = Infinity, right = 0, bottom = 0
  for (let slot = group.get_first_child(); slot; slot = slot.get_next_sibling()) {
    const c = slot.node.clip
    x = Math.min(x, c.x)
    y = Math.min(y, c.y)
    right = Math.max(right, c.x + c.width)
    bottom = Math.max(bottom, c.y + c.height)
  }
  group.node.clip = x === Infinity ? {x:0, y:0, width:0, height:0}
    : {x, y, width:right-x, height:bottom-y}
  group.queue_allocate()
}

function surface(route, upload, refresh, modal = false) {
  const root = new Surface({css_classes: ['gui'], overflow: Gtk.Overflow.HIDDEN})
  const items = new Map()
  const resume = deferredFocus()
  let syncing = false, enabled = false, current = []
  let disconnect
  if (refresh) {
    root.connect('map', () => {
      const win = root.get_root()
      const id = win.connect('notify::is-active', refresh)
      disconnect = () => win.disconnect(id)
      refresh()
    })
    root.connect('unmap', () => {
      disconnect?.()
      disconnect = undefined
      refresh()
    })
    root.connect('notify::sensitive', refresh)
  }
  function focusedKey() {
    const widget = root.get_root()?.get_focus()
    if (widget) return current.find(n => widget.is_ancestor(items.get(n.key)))?.key
  }
  function focus(node) {
    if (node) {
      const slot = items.get(node.key)
      const target = slot.tabs?.active ?? slot.widget
      return target.grab_focus()
    }
    return false
  }
  // Follow the same control order as the DOM. Spatial sorting interleaves
  // fields from adjacent panes. At the ends, let the parent move focus out.
  root.onTab = backward => {
    if (!enabled || syncing || !root.is_sensitive()) return false
    const key = focusedKey()
    const step = backward ? -1 : 1
    let i = current.findIndex(n => n.key === key)
    if (i < 0 && backward) i = current.length
    for (i += step; i >= 0 && i < current.length; i += step) {
      if (available(current[i]) && focus(current[i])) return true
    }
    return false
  }
  const keys = new Gtk.EventControllerKey({propagation_phase:Gtk.PropagationPhase.CAPTURE})
  const held = new Set()
  const focusEvents = new Gtk.EventControllerFocus()
  focusEvents.connect('leave', () => held.clear())
  root.add_controller(focusEvents)
  keys.connect('key-released', (_, key, code) => held.delete(code))
  keys.connect('key-pressed', (_, key, code, mods) => {
    if (!enabled || syncing) return false
    const mask = Gdk.ModifierType
    const primary = !!(mods & mask.CONTROL_MASK)
    const shift = !!(mods & mask.SHIFT_MASK)
    const extra = mods & (mask.ALT_MASK | mask.META_MASK | mask.SUPER_MASK)
    const from = focusedKey()
    if (modal && !primary && !extra && (key === Gdk.KEY_Tab || key === Gdk.KEY_ISO_Left_Tab)) {
      focus(cycle(current, from, shift || key === Gdk.KEY_ISO_Left_Tab))
      return true
    }
    const slot = items.get(from)
    if (slot?.composing || slot?.node?.scale?.owner >= 0) return false
    const target = command(current, chord(Gdk.keyval_name(key), primary, shift, extra), isText(slot?.node?.role))
    if (!target) return false
    if (code && held.has(code)) return true
    if (code) held.add(code)
    route(root, target.key, 'invoke', target.shortcut)
    return true
  })
  root.add_controller(keys)
  function paint(nodes, activeScope = true) {
    enabled = activeScope
    syncing = true
    try {
      let requested
      const win = root.get_root()
      const before = win?.get_focus()
      const focused = before ? current.findIndex(n => before.is_ancestor(items.get(n.key))) : -1
      const previousFocus = current[focused]
      const returning = resume(nodes, enabled, previousFocus?.key, !before)
      const active = new Map(nodes.map(n => [n.key, n]))
      if (previousFocus) {
        const next = active.get(previousFocus.key)
        // GtkText needs its focus-out event while still parented and sensitive.
        if (!available(next) || previousFocus.role !== next.role || previousFocus.panel !== next.panel ||
            previousFocus.selectable !== next.selectable) win.set_focus(null)
      }
      current = nodes
      for (const [key, slot] of items) {
        if (!active.has(key)) {
          items.delete(key)
          release(slot)
        }
      }
      const previous = new Map()
      function place(parent, child) {
        const after = previous.get(parent) ?? null
        if (child.get_parent() && child.get_parent() !== parent) child.unparent()
        if (!child.get_parent() || child.get_prev_sibling() !== after) child.insert_after(parent, after)
        previous.set(parent, child)
      }
      for (const n of nodes) {
        let slot = items.get(n.key)
        if (!slot || slot.node.role !== n.role || slot.node.selectable !== n.selectable ||
            slot.node.readOnly !== n.readOnly ||
            (n.role === 'label' && labelRole(n) !== labelRole(slot.node))) {
          if (slot) release(slot)
          slot = create(n, (type, value) => {
            if (enabled && !syncing && items.get(n.key) === slot && !slot.node.disabled)
              route(root, n.key, type, value)
          }, root, upload, refresh)
          items.set(n.key, slot)
        }
        const request = takeFocusRequest(slot, n, enabled)
        if (request) requested = n
        sync(slot, n, request)
        slot.reader?.sync(n,enabled)
        place(items.get(n.panel)?.group ?? root, slot)
        if (slot.group) place(root, slot.group)
      }
      // Resolve relations within this mount, after both earlier and later labels exist.
      const labels = new Map()
      for (const n of nodes) {
        if (n.role === 'tabs') fitPanel(items.get(n.key).group)
        if (n.role === 'separator') {
          const slot = items.get(n.key), target = items.get(n.controls)?.widget
          if (slot.controls !== target) {
            relate(slot.widget, Gtk.AccessibleRelation.CONTROLS, target)
            slot.controls = target
          }
        }
        if (!isText(n.role)) continue
        const field = items.get(n.key)
        if (n.labelKey >= 0) labels.set(n.labelKey, field.widget)
        const message = items.get(n.errorKey)?.node
        const description = message?.role === 'label' ? message.text : undefined
        if (field.description !== description) {
          field.description = description
          if (description) field.widget.update_property([Gtk.AccessibleProperty.DESCRIPTION], [description])
          else field.widget.reset_property(Gtk.AccessibleProperty.DESCRIPTION)
        }
      }
      for (const n of nodes) {
        if (n.role !== 'label') continue
        const w = items.get(n.key).widget
        const target = labels.get(n.key) ?? null
        if (w.mnemonic_widget !== target) w.mnemonic_widget = target
      }
      root.queue_allocate()
      if (!enabled) return
      if (requested) {
        focus(requested)
        const slot = items.get(requested.key)
        if (requested.role === 'field') slot.widget.select_region(0, -1)
        else if (requested.selection) slot.editor.select(requested.text, requested.selection)
        return true
      } else if (returning && !win?.get_focus()) {
        focus(returning)
      } else if (focused >= 0 && (!before.is_ancestor(root) || !before.is_sensitive() || !win.get_focus())) {
        const choices = [...nodes.slice(focused), ...nodes.slice(0, focused).reverse()]
        focus(choices.find(available))
      }
    } finally { syncing = false }
  }

  return {
    root, items, keys, paint, focus, focusedKey,
    padTarget(scope) {
      if (!enabled || syncing || !root.get_mapped() || !root.is_sensitive() || !root.get_root()?.is_active) return
      const key = focusedKey()
      if (!items.get(key)?.composing) return {panel:this, scope, focus:key ?? -1}
    },
    focusKey(key) { focus(current.find(n => n.key === key && available(n))) },
    indicate() { root.get_root()?.set_focus_visible(true) },
    dispose() {
      enabled = false
      disconnect?.()
      disconnect = undefined
      root.onSize = null
      root.onTab = null
      const win = root.get_root()
      if (win?.get_focus()?.is_ancestor(root)) win.set_focus(null)
      for (const slot of items.values()) release(slot)
      items.clear()
      current = []
    },
  }
}

export function mount(api, options = {}) {
  function route(from, key, type, value) {
    if (type === 'download') {
      const file = driver.app.download(key)
      if (file) {
        if (options.download) options.download(file)
        else download(from.get_root(), file)
      }
    } else driver.send(key, type, value)
  }
  let gamepad
  const refresh = options.gamepad ? () => gamepad?.refresh() : undefined
  const page = surface(route,options.upload,refresh)
  const {root, items, keys} = page
  let overlay, opener
  function close() {
    const {panel, win} = overlay
    overlay = null
    panel.dispose()
    win.destroy()
  }
  function show() {
    if (!overlay || !root.get_mapped()) return
    const {panel, win, nodes} = overlay
    win.transient_for = root.get_root()
    win.present()
    panel.focus(nodes.find(n => n.focus && available(n)) ?? nodes.find(available))
  }
  root.connect('map', show)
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
      const panel = surface(route,options.upload,refresh,true)
      const win = new Gtk.Window({child:panel.root, modal:true, resizable:false,
        accessible_role:Gtk.AccessibleRole.DIALOG, css_classes:['gui']})
      overlay = {key:dialog.key, win, panel}
      win.connect('close-request', () => {
        if (overlay?.win === win) route(panel.root, overlay.dismiss, 'invoke', 'Escape')
        return true
      })
    }
    overlay.dismiss = dialog.dismiss
    overlay.nodes = nodes
    const {win, panel} = overlay
    win.title = dialog.title
    panel.root.panel = {width:dialog.width, height:dialog.height}
    win.set_default_size(dialog.width, dialog.height)
    panel.root.queue_resize()
    panel.paint(nodes)
    if (!win.visible) show()
  }

  const driver = new Driver(new Program(api, 680, 520), {
    clock: () => GLib.get_monotonic_time() / 1000,
    animate(callback) {
      const id = root.add_tick_callback(() => {
        callback()
        return GLib.SOURCE_REMOVE
      })
      return () => root.remove_tick_callback(id)
    },
    schedule(ms, callback) {
      const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        callback()
        return GLib.SOURCE_REMOVE
      })
      return () => GLib.Source.remove(id)
    },
    ...options,
    paint,
  })
  let width = 680, height = 520
  root.onSize = (w, h) => {
    if (w !== width || h !== height) {
      width = w
      height = h
      driver.resize(w, h)
    }
  }
  driver.start()
  gamepad = connectGamepad(driver,options.gamepad,
    () => (overlay?.panel ?? page).padTarget(overlay?.key ?? -1))
  return {
    root, items, keys, driver, get dialog() { return overlay },
    dispose() {
      gamepad?.dispose()
      driver.dispose()
      if (overlay) close()
      page.dispose()
    },
  }
}
