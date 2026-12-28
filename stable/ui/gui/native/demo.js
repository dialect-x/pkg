import Gtk from 'gi://Gtk?version=4.0'
import GLib from 'gi://GLib'
import {installStyle} from './controls.js'
import {localDocument} from './document.js'
import {openWindow} from './window.js'
import {nativeGamepad} from './gamepad.js'

Gtk.init()
const style = installStyle()
const [path, title = 'Application', key] = ARGV
const api = new WebAssembly.Instance(new WebAssembly.Module(GLib.file_get_contents(path)[1])).exports
const loop = new GLib.MainLoop(null, false)
let gamepad
if (GLib.getenv('GUI_GAMEPAD') === '1') {
  try {
    const {default:Manette} = await import('gi://Manette?version=0.2')
    gamepad = nativeGamepad(() => new Manette.Monitor())
  } catch (error) {
    printerr('Controller support requires libmanette 0.2. ' + error.message)
  }
}
openWindow(api, title, {
  gamepad,
  document: key ? localDocument(key) : undefined,
  closed: () => loop.quit(),
})
loop.run()
style.dispose()
