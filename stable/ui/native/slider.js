import Gtk from 'gi://Gtk?version=4.0'
import Gdk from 'gi://Gdk?version=4.0'
import GObject from 'gi://GObject'
import {FocusBox} from './focus.js'
import {adjustment, position, splitAdjustment} from '../web/slider.js'

const names = new Map([
  [Gdk.KEY_Left,'ArrowLeft'], [Gdk.KEY_Right,'ArrowRight'], [Gdk.KEY_Down,'ArrowDown'],
  [Gdk.KEY_Up,'ArrowUp'], [Gdk.KEY_Home,'Home'], [Gdk.KEY_End,'End'],
  [Gdk.KEY_Page_Down,'PageDown'], [Gdk.KEY_Page_Up,'PageUp'],
])

function rangeKeys(widget, cancel, change, send, captured) {
  const focus = new Gtk.EventControllerFocus()
  focus.connect('leave', cancel)
  widget.add_controller(focus)
  const keys = new Gtk.EventControllerKey({propagation_phase:Gtk.PropagationPhase.CAPTURE})
  keys.connect('key-pressed', (_, key, code, mods) => {
    if (key === Gdk.KEY_Escape && captured()) {
      cancel()
      return true
    }
    if (mods & (Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.META_MASK)) return false
    const kind = change(names.get(key))
    if (!kind) return false
    if (!captured()) send('slide', {kind})
    return true
  })
  widget.add_controller(keys)
  return keys
}

// Keep a real range for keyboard focus and accessible value actions. Claim
// pointer sequences before GtkRange applies its own independent adjustment.
export function slider(send) {
  const widget = new Gtk.Scale({orientation:Gtk.Orientation.HORIZONTAL, draw_value:false,
    focusable:true, digits:0, accessible_role:Gtk.AccessibleRole.SLIDER,
    adjustment:new Gtk.Adjustment({lower:0, upper:1, step_increment:1})})
  const reverse = () => widget.get_direction() === Gtk.TextDirection.RTL
  let scale, owner, start, serial = 0, syncing = false
  function slide(kind, x) {
    const id = owner
    if (kind === 'commit' || kind === 'cancel') owner = undefined
    send('slide', {kind, id, amount:x === undefined ? 0 : position(scale, x, widget.get_width(), reverse())})
  }
  function cancel() {
    if (owner !== undefined) slide('cancel')
  }
  const drag = new Gtk.GestureDrag({button:1, propagation_phase:Gtk.PropagationPhase.CAPTURE})
  drag.connect('drag-begin', (_, x) => {
    if (!widget.is_sensitive() || owner !== undefined) return
    if (drag.is_active()) drag.set_state(Gtk.EventSequenceState.CLAIMED)
    widget.grab_focus()
    start = x
    serial = (serial + 1) & 0x7fffffff
    owner = serial
    slide('begin', x)
  })
  drag.connect('drag-update', (_, dx) => { if (owner !== undefined) slide('move', start + dx) })
  drag.connect('drag-end', (_, dx) => { if (owner !== undefined) slide('commit', start + dx) })
  drag.connect('cancel', cancel)
  widget.add_controller(drag)
  const keys = rangeKeys(widget, cancel, key => adjustment(key, reverse()), send, () => owner !== undefined)
  widget.connect('value-changed', () => {
    if (syncing || !scale) return
    if (owner === undefined) send('slide', {kind:'value', amount:Math.round(widget.get_value())})
    if (widget.get_value() !== scale.value) widget.set_value(scale.value)
  })
  return {
    widget, keys, drag, cancel,
    sync(node) {
      const old = scale
      scale = node.scale
      if (node.disabled || scale.owner !== owner) owner = undefined
      syncing = true
      try {
        if (old?.low !== scale.low || old?.high !== scale.high) widget.set_range(scale.low, scale.high)
        if (old?.step !== scale.step) widget.set_increments(scale.step, 10 * scale.step)
        if (widget.get_value() !== scale.value) widget.set_value(scale.value)
      } finally { syncing = false }
    },
    dispose() { owner = scale = undefined },
  }
}

// GTK expects G_TYPE_DOUBLE even for integer-valued range properties.
function number(value) {
  const boxed = new GObject.Value()
  boxed.init(GObject.TYPE_DOUBLE)
  boxed.set_double(value)
  return boxed
}

const Divider = GObject.registerClass({Implements:[Gtk.AccessibleRange]}, class Divider extends FocusBox {
  vfunc_set_current_value(value) {
    return this.adjust?.(value) ?? false
  }
})

export function separator(send, root) {
  const widget = new Divider({focusable:true, accessible_role:Gtk.AccessibleRole.SEPARATOR})
  const grip = new Gtk.Box({css_classes:['grip'], halign:Gtk.Align.CENTER, valign:Gtk.Align.CENTER,
    hexpand:true, vexpand:true, can_target:false, accessible_role:Gtk.AccessibleRole.PRESENTATION})
  widget.append(grip)
  let node, owner, base, serial = 0
  widget.adjust = value => {
    if (!node || !widget.is_sensitive() || owner !== undefined || !Number.isFinite(value) ||
        value < node.scale.low || value > node.scale.high) return false
    const amount = Math.round(value)
    if (node.scale.value !== amount) send('slide', {kind:'value', amount})
    return node.scale.value === amount
  }
  function slide(kind, dx = 0, dy = 0) {
    if (owner === undefined) return
    const id = owner
    if (kind === 'commit' || kind === 'cancel') owner = undefined
    const {low, high} = node.scale
    const delta = Math.round(node.horizontal ? dy : dx)
    send('slide', {kind, id, amount:Math.max(low,Math.min(high,base + delta))})
  }
  const cancel = () => slide('cancel')
  const keys = rangeKeys(widget, cancel, key => splitAdjustment(key, node.horizontal), send, () => owner !== undefined)
  // The bar itself moves during the gesture. Use the stationary root for
  // both the initial hit test and all subsequent drag offsets.
  const drag = new Gtk.GestureDrag({button:1, propagation_phase:Gtk.PropagationPhase.CAPTURE})
  drag.connect('drag-begin', (_, x, y) => {
    const c = node.clip
    if (!widget.is_sensitive() || owner !== undefined || x < c.x || x >= c.x+c.width || y < c.y || y >= c.y+c.height) {
      if (drag.is_active()) drag.set_state(Gtk.EventSequenceState.DENIED)
      return
    }
    if (drag.is_active()) drag.set_state(Gtk.EventSequenceState.CLAIMED)
    widget.grab_focus()
    base = node.scale.value
    serial = (serial + 1) & 0x7fffffff
    owner = serial
    slide('begin')
  })
  drag.connect('drag-update', (_, dx, dy) => slide('move', dx, dy))
  drag.connect('drag-end', (_, dx, dy) => slide('commit', dx, dy))
  drag.connect('cancel', cancel)
  root.add_controller(drag)
  const a = Gtk.AccessibleProperty
  return {
    widget, keys, drag, cancel,
    sync(n) {
      if (n.disabled || n.scale.owner !== owner) owner = undefined
      if (node?.horizontal !== n.horizontal) {
        const h = n.horizontal
        grip.set_size_request(h ? 32 : 4, h ? 4 : 32)
        widget.set_cursor_from_name(h ? 'ns-resize' : 'ew-resize')
        widget.update_property([a.ORIENTATION],[h ? Gtk.Orientation.HORIZONTAL : Gtk.Orientation.VERTICAL])
      }
      node = n
      const {low, high, value} = node.scale
      widget.update_property([a.VALUE_MIN, a.VALUE_MAX, a.VALUE_NOW],[low, high, value].map(number))
    },
    dispose() { owner = undefined; widget.adjust = null; root.remove_controller(drag) },
  }
}
