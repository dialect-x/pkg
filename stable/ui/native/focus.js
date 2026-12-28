import Gtk from 'gi://Gtk?version=4.0'
import GObject from 'gi://GObject'

// One Tab stop for the whole control, including a focused list option.
export const FocusBox = GObject.registerClass(class FocusBox extends Gtk.Box {
  vfunc_focus() {
    const focus = this.get_root()?.get_focus()
    if (!this.is_sensitive() || focus === this || focus?.is_ancestor(this)) return false
    return this.grab_focus()
  }
})
