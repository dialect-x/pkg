import Gtk from 'gi://Gtk?version=4.0'
import Gio from 'gi://Gio'
import {openSnapshot, saveSnapshot} from './document.js'
import {selection} from '../web/upload.js'

Gio._promisify(Gtk.FileDialog.prototype, 'save', 'save_finish')
Gio._promisify(Gtk.FileDialog.prototype, 'open', 'open_finish')

function cancelled(e) {
  return e.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED) ||
    e.matches?.(Gtk.DialogError, Gtk.DialogError.CANCELLED) ||
    e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)
}

export async function chooseText(parent, suffix, task) {
  const filter = new Gtk.FileFilter({name:suffix.toUpperCase()})
  filter.add_suffix(suffix)
  const filters = new Gio.ListStore({item_type:Gtk.FileFilter})
  filters.append(filter)
  const dialog = new Gtk.FileDialog({title:'Open', filters, modal:true})
  try {
    // A portal may still be opening the picker when a view disappears.
    // Retire the read without racing its initial D-Bus reply.
    return await selection(task, () => dialog.open(parent, null), openSnapshot)
  } catch (e) {
    if (cancelled(e)) return
    throw e
  }
}

export async function download(parent, {name, text}) {
  const dialog = new Gtk.FileDialog({title:'Export', initial_name:name, modal:true})
  try {
    const file = await dialog.save(parent, null)
    if (file) await saveSnapshot(file, text)
  } catch (e) {
    if (cancelled(e)) return
    new Gtk.AlertDialog({message:'Could not export the file', detail:e.message}).show(parent)
  }
}
