import Gtk from 'gi://Gtk?version=4.0'
import Gdk from 'gi://Gdk?version=4.0'
import GLib from 'gi://GLib'
import {palettes} from '../web/palette.js'

// Support GTK 4.12 installations as well as desktops advertising their preference
// through the newer interface settings. Never change the desktop's settings.
function scheme(settings) {
  if (Gtk.InterfaceColorScheme) {
    const value = settings.gtk_interface_color_scheme
    if (value === Gtk.InterfaceColorScheme.DARK) return 'dark'
    if (value === Gtk.InterfaceColorScheme.LIGHT) return 'light'
  } else if (settings.gtk_application_prefer_dark_theme) return 'dark'
  return /dark/i.test(GLib.getenv('GTK_THEME') || settings.gtk_theme_name) ? 'dark' : 'light'
}

function rules(c) {
  return `
    .gui { background-color: ${c.canvas}; color: ${c.text}; }
    .gui .control { font-size: 14px; }
    .gui label.control.normal, .gui button { font-weight: 600; }
    .gui label.heading { font-size: 24px; font-weight: 600; }
    .gui .role-sample { border-radius: 6px; outline: 1px solid #80808050; outline-offset: -1px; }
    .gui label.sample { font: bold 22px monospace; }
    .gui label.sample.light { color: white; }
    .gui label.sample.dark { color: black; }
    .gui .role-listbox { outline: 1px solid ${c.border}; outline-offset: -1px; border-radius: 6px; }
    .gui .role-listbox:focus-within { outline: 2px solid ${c.accent}; outline-offset: -2px; }
    .gui .list-item { padding: 0 10px; border-bottom: 1px solid ${c.divider}; }
    .gui .list-item:hover { background: ${c.inset}; }
    .gui .list-item.selected { background: ${c.selected}; font-weight: 600; box-shadow: inset 3px 0 ${c.accent}; }
    .gui .list-item .detail { color: ${c.muted}; font: 13px monospace; }
    .gui .stacked .list-item { font-weight: 600; }
    .gui .stacked .list-item .detail { font: 13px sans-serif; }
    .gui .list-item.selected .detail { color: ${c.accentText}; }
    .gui .role-grid { outline: 1px solid ${c.border}; outline-offset: -1px; border-radius: 6px; font-feature-settings: "tnum"; }
    .gui .role-grid:focus-within { outline: 2px solid ${c.accent}; outline-offset: -2px; }
    .gui .grid-cell, .gui .grid-heading {
      padding: 0 12px; border-right: 1px solid ${c.divider}; border-bottom: 1px solid ${c.divider}; }
    .gui .grid-heading { background: ${c.inset}; font-weight: 600; }
    .gui .grid-heading.sorted { color: ${c.accentText}; }
    .gui .grid-gutter { color: ${c.muted}; font-size: 13px; }
    .gui .grid-cell:hover { background: ${c.inset}; }
    .gui .grid-cell.selected { background: ${c.selected}; color: ${c.accentText}; font-weight: 600;
      outline: 2px solid ${c.accent}; outline-offset: -2px; }
    .gui label.subheading { font-size: 20px; font-weight: 600; }
    .gui label.muted, .gui label.caption, .gui label.status { color: ${c.muted}; font-size: 13px; }
    .gui label.readout { background-color: ${c.inset}; color: ${c.text};
      border: 1px solid ${c.border}; border-radius: 6px; font-weight: 600; font-feature-settings: "tnum"; }
    .gui label.feedback-success { color: ${c.success}; }
    .gui label.feedback-attention { color: ${c.attention}; }
    .gui label.control.feedback-error { color: ${c.danger}; font-size: 13px; font-weight: normal; }
    .gui button, .gui entry {
      background: ${c.control}; color: ${c.text}; border: 1px solid ${c.border};
      border-radius: 6px; box-shadow: none; text-shadow: none; }
    .gui button.control { padding: 0 4px; min-height: 0; min-width: 0; }
    .gui button.quiet, .gui button.danger { background: transparent; border-color: transparent; }
    .gui button:hover { background-color: ${c.hover}; }
    .gui button:active { background-color: ${c.active}; }
    .gui button.selected, .gui button:checked { background: ${c.selected}; color: ${c.accentText};
      border: 1px solid ${c.accent}; box-shadow: inset 0 0 0 1px ${c.accent}; }
    .gui button.accent { background: ${c.primary}; border-color: transparent; color: ${c.onPrimary}; }
    .gui button.accent:hover { background: ${c.primaryHot}; }
    .gui button.danger { color: ${c.danger}; }
    .gui button.danger:hover { background: ${c.dangerBg}; }
    .gui entry { background: ${c.canvas}; border-color: ${c.input}; padding: 0 10px; }
    .gui entry placeholder { color: ${c.muted}; opacity: 1; }
    .gui entry:focus-within { outline: 2px solid ${c.accent}; outline-offset: -2px; }
    .gui entry.feedback-error { border: 2px solid ${c.danger}; outline-offset: -5px; }
    .gui textview.role-editor {
      color: ${c.text}; background: ${c.canvas}; border: 1px solid ${c.input}; border-radius: 6px; }
    .gui textview.role-editor text { background: transparent; color: ${c.text}; caret-color: ${c.text}; }
    .gui textview.role-editor text selection { background: ${c.accent}; color: ${c.canvas}; }
    .gui textview.role-editor:focus-within { outline: 2px solid ${c.accent}; outline-offset: -2px; }
    .gui textview.role-editor.feedback-error { border: 2px solid ${c.danger}; outline-offset: -5px; }
    .gui textview.role-editor:disabled { background: ${c.inset}; opacity: .7; }
    .gui scale { padding: 0 8px; }
    .gui scale trough { min-height: 5px; background: ${c.inset}; border: 1px solid ${c.input}; }
    .gui scale highlight { background: ${c.accent}; }
    .gui scale slider { min-width: 16px; min-height: 16px; background: ${c.accent};
      border: none; box-shadow: none; margin: -6px; }
    .gui scale:focus-visible { outline: 2px solid ${c.accent}; outline-offset: -2px; }
    .gui scale:disabled { opacity: .6; }
    .gui .role-separator .grip { background: ${c.input}; border-radius: 2px; }
    .gui .role-separator:focus-visible, .gui .role-separator:hover { background: ${c.selected}; border-radius: 4px; }
    .gui .role-separator:focus-visible .grip, .gui .role-separator:hover .grip { background: ${c.accent}; }
    .gui .role-separator:focus-visible { outline: 2px solid ${c.accent}; outline-offset: -2px; }
    .gui .role-tabs { box-shadow: inset 0 -1px ${c.border}; }
    .gui button.tab { background: transparent; padding: 0 12px; min-height: 0; min-width: 0;
      color: ${c.muted}; border: 0; border-radius: 6px 6px 0 0; }
    .gui button.tab.compact { padding: 0 4px; }
    .gui button.tab:hover { background: ${c.hover}; color: ${c.text}; }
    .gui button.tab.current { color: ${c.text}; box-shadow: inset 0 -2px ${c.underline}; }
    .gui button.role-scene, .gui button.role-scene:hover, .gui button.role-scene:disabled {
      padding: 0; border: 0; background: transparent; opacity: 1; }
    .gui button.role-scene:focus-visible { outline: 2px solid ${c.accent}; outline-offset: -3px; }
    .gui checkbutton { color: ${c.text}; padding: 0 6px; border-radius: 6px; }
    .gui checkbutton:hover { background: ${c.inset}; }
    .gui checkbutton check { background: ${c.canvas}; border: 1px solid ${c.input}; box-shadow: none; }
    .gui checkbutton:checked check { background: ${c.accent}; border-color: ${c.accent}; color: ${c.canvas}; }
    .gui checkbutton.completed label { color: ${c.muted}; text-decoration-line: line-through; }
    .gui button:disabled, .gui entry:disabled { opacity: .7; color: ${c.muted}; background: ${c.inset}; }
    .gui button.quiet:disabled, .gui button.danger:disabled { background: transparent; }
    .gui checkbutton:focus-visible, .gui button:focus-visible { outline: 2px solid ${c.accent}; outline-offset: -4px; }
    .gui button.accent:focus-visible { outline-color: ${c.onPrimary}; }
    .gui progressbar trough, .gui progressbar progress { min-height: 8px; border-radius: 6px; border: 0; background: ${c.divider}; }
    .gui progressbar progress { background: ${c.accent}; }
    .gui paned > separator { background: ${c.border}; }
    .gui notebook { background: ${c.canvas}; border: 1px solid ${c.border}; }
    .gui notebook header { background: ${c.inset}; color: ${c.text}; border-color: ${c.border}; }
    .gui notebook tab { padding: 4px 12px; color: ${c.muted}; box-shadow: none; }
    .gui notebook tab:hover { background: ${c.hover}; color: ${c.text}; }
    .gui notebook tab:checked { color: ${c.text}; font-weight: 600; box-shadow: inset 0 -2px ${c.underline}; }
  `
}

export function installStyle(mode = GLib.getenv('GUI_THEME'), onChange) {
  const display = Gdk.Display.get_default()
  const settings = Gtk.Settings.get_for_display(display)
  const provider = new Gtk.CssProvider()
  let colors
  function refresh() {
    const selected = mode === 'dark' || mode === 'light' ? mode : scheme(settings)
    const high = /highcontrast/i.test(GLib.getenv('GTK_THEME') || settings.gtk_theme_name) ||
      (Gtk.InterfaceContrast && settings.gtk_interface_contrast === Gtk.InterfaceContrast.MORE)
    const base = palettes[selected]
    colors = high ? {...base, muted: base.text, input: base.text, border: base.text} : base
    provider.load_from_string(rules(colors))
    onChange?.(colors)
  }
  refresh()
  Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
  const properties = ['gtk-theme-name',
    Gtk.InterfaceColorScheme ? 'gtk-interface-color-scheme' : 'gtk-application-prefer-dark-theme']
  if (Gtk.InterfaceContrast) properties.push('gtk-interface-contrast')
  const ids = properties.map(name => settings.connect('notify::' + name, refresh))
  return {
    get colors() { return colors },
    setMode(next) { mode = next; refresh() },
    dispose() {
      for (const id of ids) settings.disconnect(id)
      Gtk.StyleContext.remove_provider_for_display(display, provider)
    },
  }
}
