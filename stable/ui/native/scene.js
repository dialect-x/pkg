import Gtk from 'gi://Gtk?version=4.0'
import Gdk from 'gi://Gdk?version=4.0'
import {editing} from '../web/scene.js'
import {paintScene} from './frame.js'

const names = new Map([
  [Gdk.KEY_Left,'ArrowLeft'], [Gdk.KEY_Right,'ArrowRight'], [Gdk.KEY_Down,'ArrowDown'],
  [Gdk.KEY_Up,'ArrowUp'], [Gdk.KEY_Escape,'Escape'],
])

export function scene(slot, send) {
  const area = new Gtk.DrawingArea({accessible_role:Gtk.AccessibleRole.PRESENTATION, hexpand:true, vexpand:true})
  // Keep the focusable button for keyboard and assistive activation. Pointer
  // gestures belong to the slot so release cannot activate the button too.
  const widget = new Gtk.Button({child:area, can_target:false})
  const click = new Gtk.GestureClick({button:1, propagation_phase:Gtk.PropagationPhase.CAPTURE})
  const edit = editing(send)
  let data, checker, guides, pressed = false, x0, y0, insetX, insetY
  area.set_draw_func((_, cr, width, height) => {
    if (checker) {
      cr.setSourceRGBA(.5,.5,.5,.19)
      for (let y=0; y<height; y+=12) {
        for (let x=y%24; x<width; x+=24) cr.rectangle(x,y,12,12)
        cr.fill()
      }
    }
    if (data) paintScene(cr, data.items, data.selected, guides)
  })
  click.connect('pressed', () => {
    if (!data || !widget.is_sensitive()) return
    if (click.is_active()) click.set_state(Gtk.EventSequenceState.CLAIMED)
    pressed = true
    widget.grab_focus()
  })
  click.connect('cancel', () => { pressed = false })
  click.connect('released', (_, count, x, y) => {
    if (!pressed) return
    pressed = false
    send('inspect', {x:Math.floor(x + insetX), y:Math.floor(y + insetY)})
  })
  slot.add_controller(click)
  const drag = new Gtk.GestureDrag({button:1, propagation_phase:Gtk.PropagationPhase.NONE})
  drag.connect('drag-begin', (_, x, y) => {
    if (!edit.enabled || edit.active || !widget.is_sensitive()) return
    if (drag.is_active()) drag.set_state(Gtk.EventSequenceState.CLAIMED)
    widget.grab_focus()
    x0 = x + insetX
    y0 = y + insetY
    edit.begin(x0, y0)
  })
  drag.connect('drag-update', (_, dx, dy) => edit.move(x0 + dx, y0 + dy))
  drag.connect('drag-end', (_, dx, dy) => edit.commit(x0 + dx, y0 + dy))
  drag.connect('cancel', edit.cancel)
  slot.add_controller(drag)
  const focus = new Gtk.EventControllerFocus()
  focus.connect('leave', edit.cancel)
  widget.add_controller(focus)
  const keys = new Gtk.EventControllerKey({propagation_phase:Gtk.PropagationPhase.CAPTURE})
  keys.connect('key-pressed', (_, key, code, mods) => {
    if (mods & (Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.META_MASK)) return false
    return edit.key(names.get(key))
  })
  widget.add_controller(keys)
  widget.connect('clicked', () => send('activate'))
  return {
    widget, area, click, drag, keys,
    sync(n) {
      const before = edit.enabled
      edit.sync(n)
      if (n.disabled || edit.enabled) pressed = false
      if (before !== edit.enabled) {
        click.set_propagation_phase(edit.enabled ? Gtk.PropagationPhase.NONE : Gtk.PropagationPhase.CAPTURE)
        drag.set_propagation_phase(edit.enabled ? Gtk.PropagationPhase.CAPTURE : Gtk.PropagationPhase.NONE)
      }
      slot.set_cursor_from_name(!edit.enabled ? null : n.canvas.crosshair ? 'crosshair' : edit.active ? 'grabbing' : 'grab')
      insetX = n.clip.x - n.x
      insetY = n.clip.y - n.y
      data = n.scene
      checker = n.checker
      guides = n.canvas?.crosshair
      area.queue_draw()
    },
    dispose() {
      edit.sync(null)
      pressed = false
      data = null
      area.set_draw_func(null)
    },
  }
}
