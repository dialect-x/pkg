import Gtk from 'gi://Gtk?version=4.0'
import Gdk from 'gi://Gdk?version=4.0'
import Pango from 'gi://Pango'
import {tabKey} from '../web/tabs.js'

// GTK 4.12 has roles and labels. List-valued relations can also be
// expressed from introspected code starting with GTK 4.14.
export function relate(widget, relation, target) {
  if (!Gtk.AccessibleList) return
  if (target) widget.update_relation([relation], [Gtk.AccessibleList.new_from_list([target])])
  else widget.reset_relation(relation)
}

const names = new Map([[Gdk.KEY_Left,'ArrowLeft'], [Gdk.KEY_Right,'ArrowRight'],
  [Gdk.KEY_Home,'Home'], [Gdk.KEY_End,'End']])

export function tabs(send, panel) {
  const widget = new Gtk.Box({accessible_role:Gtk.AccessibleRole.TAB_LIST, spacing:4})
  const buttons = new Map()
  const keys = new Gtk.EventControllerKey({propagation_phase:Gtk.PropagationPhase.CAPTURE})
  keys.connect('key-pressed', (_, key, code, mods) => {
    if (mods & (Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.META_MASK)) return false
    const action = tabKey(names.get(key), widget.get_direction() === Gtk.TextDirection.RTL)
    if (!action) return false
    send('tab', action)
    return true
  })
  widget.add_controller(keys)
  const R = Gtk.AccessibleRelation
  return {
    widget, keys, buttons,
    sync(n) {
      const focused = widget.get_root()?.get_focus()?.is_ancestor(widget)
      const data = n.tabs, visible = new Set(data.items.map(t => t.id))
      for (const [id, b] of buttons) {
        if (visible.has(id)) continue
        buttons.delete(id)
        widget.remove(b)
      }
      let previous = null
      for (const item of data.items) {
        let b = buttons.get(item.id)
        if (!b) {
          b = new Gtk.Button({accessible_role:Gtk.AccessibleRole.TAB, css_classes:['tab']})
          b.child = new Gtk.Label({ellipsize:Pango.EllipsizeMode.END})
          b.connect('clicked', () => {
            if (buttons.get(item.id) === b && b.is_sensitive()) send('tab', item.id)
          })
          buttons.set(item.id,b)
          relate(b, R.CONTROLS, panel)
        }
        const selected = item.id === data.selected
        if (b.child.label !== item.label) {
          b.child.label = item.label
          b.update_property([Gtk.AccessibleProperty.LABEL],[item.label])
        }
        b.sensitive = !item.disabled
        b.focusable = selected
        if (n.width < data.items.length * 84) b.add_css_class('compact')
        else b.remove_css_class('compact')
        if (selected) b.add_css_class('current')
        else b.remove_css_class('current')
        b.update_state([Gtk.AccessibleState.SELECTED],[Number(selected)])
        if (!b.get_parent() || b.get_prev_sibling() !== previous) b.insert_after(widget,previous)
        previous = b
      }
      const active = buttons.get(data.selected)
      if (this.active !== active) relate(panel, R.LABELLED_BY, active)
      if (!Gtk.AccessibleList) panel.update_property([Gtk.AccessibleProperty.LABEL],[active.child.label])
      this.active = active
      if (focused && !n.disabled && !active.has_focus) active.grab_focus()
    },
    dispose() { buttons.clear() },
  }
}
