import Gtk from 'gi://Gtk?version=4.0'
import {mount} from './controls.js'

function confirmDiscard(win) {
  const alert = new Gtk.AlertDialog({
    message: 'Discard unsaved changes?',
    detail: 'Edits that have not been saved will be lost when this window closes.',
    buttons: ['Keep editing', 'Discard'], cancel_button: 0, default_button: 0, modal: true,
  })
  return new Promise(resolve => {
    alert.choose(win, null, (dialog, result) => {
      try { resolve(dialog.choose_finish(result) === 1) }
      catch { resolve(false) }
    })
  })
}

// Disable input while an outstanding write drains. Its completion may schedule
// another revision or expose a conflict needing an explicit user decision.
export function openWindow(api, title, {document, gamepad, closed, confirm = confirmDiscard}) {
  const view = mount(api, {document, gamepad})
  const win = new Gtk.Window({
    child: view.root, title: title + ' · dX GUI', default_width: 720, default_height: 580,
    css_classes: ['gui'],
  })
  view.root.margin_top = view.root.margin_bottom = 18
  view.root.margin_start = view.root.margin_end = 24
  let closing = false
  async function close() {
    closing = true
    view.root.sensitive = false
    await view.driver.settled()
    if (view.driver.app.unsaved && !await confirm(win)) {
      closing = false
      view.root.sensitive = true
      return
    }
    view.dispose()
    win.destroy()
    closed()
  }
  win.connect('close-request', () => {
    if (!closing) close()
    return true
  })
  win.present()
  return {win, view}
}
