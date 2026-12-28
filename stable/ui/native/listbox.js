import Gtk from 'gi://Gtk?version=4.0'
import Gdk from 'gi://Gdk?version=4.0'
import Gsk from 'gi://Gsk?version=4.0'
import GObject from 'gi://GObject'
import Graphene from 'gi://Graphene'
import Pango from 'gi://Pango'
import {navigation} from '../web/program.js'
import {FocusBox} from './focus.js'

const A = Gtk.AccessibleRole, R = Gtk.AccessibleRelation
const keysByCode = new Map([
  [Gdk.KEY_Up, 'ArrowUp'], [Gdk.KEY_Down, 'ArrowDown'],
  [Gdk.KEY_Page_Up, 'PageUp'], [Gdk.KEY_Page_Down, 'PageDown'],
  [Gdk.KEY_Home, 'Home'], [Gdk.KEY_End, 'End'],
  [Gdk.KEY_Return, 'Enter'], [Gdk.KEY_KP_Enter, 'Enter'],
])

export function swatch() {
  const area = new Gtk.DrawingArea({accessible_role:A.PRESENTATION})
  area.set_draw_func((_, cr) => {
    const value = area.rgb
    cr.setSourceRGB((value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255)
    cr.paint()
  })
  return area
}

// A small clipped viewport avoids a widget or backing surface as tall as the data.
const Rows = GObject.registerClass(class Rows extends Gtk.Widget {
  vfunc_measure() { return [0, 0, -1, -1] }

  vfunc_size_allocate(width) {
    for (let row = this.get_first_child(); row; row = row.get_next_sibling()) {
      const position = new Graphene.Point({x:0, y:row.top})
      row.allocate(width, row.pitch, -1, new Gsk.Transform().translate(position))
    }
  }
})

// AT-SPI clients need an actual focus event for each newly selected option.
// Keep a keyboard target on the list if free scrolling takes it out of view.
const ListBox = GObject.registerClass(class ListBox extends FocusBox {
  vfunc_grab_focus() {
    return this.activeOption?.grab_focus() ?? super.vfunc_grab_focus()
  }
})

export function listbox(send) {
  // Match Gtk.ListBox's LIST and LIST_ITEM roles. A virtualized collection
  // has many more items than the accessible children in its current window.
  const box = new ListBox({accessible_role:A.LIST, focusable:true})
  box.update_property([Gtk.AccessibleProperty.ORIENTATION], [Gtk.Orientation.VERTICAL])
  const area = new Rows({hexpand:true, overflow:Gtk.Overflow.HIDDEN, accessible_role:A.GENERIC})
  const scroll = new Gtk.Adjustment()
  const scrollbar = new Gtk.Scrollbar({orientation:Gtk.Orientation.VERTICAL, adjustment:scroll})
  box.append(area)
  box.append(scrollbar)
  const mounted = new Map()
  // A partial row can enter or leave at either end of the viewport.
  let spare
  const keys = new Gtk.EventControllerKey()
  keys.connect('key-pressed', (_, code, _hardware, state) => {
    if (state & (Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.META_MASK)) return false
    const key = keysByCode.get(code)
    if (!navigation.includes(key)) return false
    send('navigate', key)
    return true
  })
  box.add_controller(keys)
  scroll.connect('value-changed', () => send('scroll', Math.round(scroll.value)))
  const wheel = new Gtk.EventControllerScroll({flags:Gtk.EventControllerScrollFlags.VERTICAL})
  wheel.connect('scroll', (_, _dx, dy) => {
    const before = scroll.value
    scroll.value += dy * (wheel.get_unit() === Gdk.ScrollUnit.SURFACE ? 1 : scroll.step_increment)
    return scroll.value !== before
  })
  box.add_controller(wheel)

  function create() {
    // GTK maps OPTION to AT-SPI's dialog-like "option pane".
    const option = new Gtk.Box({accessible_role:A.LIST_ITEM, spacing:10, css_classes:['list-item']})
    const chip = swatch()
    chip.set_size_request(24, 24)
    chip.valign = Gtk.Align.CENTER
    // The accessible name already contains both visible strings.
    const text = {accessible_role:A.PRESENTATION, ellipsize:Pango.EllipsizeMode.END}
    const label = new Gtk.Label({...text, hexpand:true, xalign:0})
    const detail = new Gtk.Label({...text, xalign:0, css_classes:['detail']})
    for (const w of [chip, label, detail]) option.append(w)
    const click = new Gtk.GestureClick({button:1})
    const row = {box:option, chip, label, detail, click}
    click.connect('pressed', () => { row.pressed = row.item })
    click.connect('stopped', () => { row.pressed = null })
    click.connect('cancel', () => { row.pressed = null })
    click.connect('released', (_, count, x, y) => {
      const hit = row.pressed
      row.pressed = null
      if (!hit || mounted.get(hit.key) !== row || hit.index !== row.item.index ||
          x < 0 || y < 0 || x >= option.get_width() || y >= option.get_height()) return
      const twice = count === 2 && row.clicked && row.selected
      row.clicked = true
      box.grab_focus()
      // The first pick selected this row. The second release is one open.
      if (twice) send('navigate', 'Enter')
      else send('pick', hit)
    })
    option.add_controller(click)
    return row
  }

  // Keep the option, labels and focus when switching the detail layout.
  function stack(row, vertical) {
    if (!!row.lines === vertical) return
    const parent = row.lines ?? row.box
    parent.remove(row.label)
    parent.remove(row.detail)
    if (vertical) {
      row.lines = new Gtk.Box({accessible_role:A.PRESENTATION, orientation:Gtk.Orientation.VERTICAL,
        hexpand:true, valign:Gtk.Align.CENTER, spacing:2})
      row.box.append(row.lines)
    } else {
      row.box.remove(row.lines)
      row.lines = null
    }
    const target = row.lines ?? row.box
    target.append(row.label)
    target.append(row.detail)
  }

  function sync(node) {
    const {items, count, pitch, selected, offset} = node.listing
    if (box.itemCount !== count) {
      box.update_relation([R.SET_SIZE], [count])
      box.itemCount = count
    }
    // GTK requires the range to include a full page, even with no overflow.
    const extent = count * pitch
    scroll.configure(offset, 0, Math.max(extent, node.height), pitch, Math.max(pitch, node.height - pitch), node.height)
    scrollbar.visible = extent > node.height
    const live = new Set(items.map(item => item.key))
    const retired = []
    const focus = box.get_root()?.get_focus()
    const owned = focus === box || focus?.is_ancestor(area)
    let outgoing
    box.activeOption = null
    // On free scroll release the old focus before filling the new window.
    // All retired rows can then be recycled, including the former selection.
    if (owned && focus !== box && !items.some(item => item.index === selected)) box.grab_focus()
    for (const [key, row] of mounted) {
      if (!live.has(key)) {
        mounted.delete(key)
        row.pressed = null
        row.clicked = false
        // Never rebind the focused accessible to an unrelated item. Otherwise
        // a jump can change its name silently and leave focus on a stale row.
        if (row.box.has_focus) outgoing = row
        else retired.push(row)
      }
    }
    if (spare) retired.push(spare)
    spare = undefined
    let used = 0
    let previous = null
    for (const item of items) {
      let row = mounted.get(item.key)
      if (!row) {
        row = used < retired.length ? retired[used++] : create()
        mounted.set(item.key, row)
      } else if (row.item.index !== item.index) {
        row.pressed = null
        row.clicked = false
      }
      const {box:option, label, detail, chip} = row
      stack(row, node.tone === 'stacked')
      if (!option.get_parent() || option.get_prev_sibling() !== previous) option.insert_after(area, previous)
      previous = option
      option.top = item.index * pitch - offset
      option.pitch = pitch
      if (label.label !== item.label) label.label = item.label
      if (detail.label !== item.detail) detail.label = item.detail
      detail.visible = !!item.detail
      chip.visible = item.rgb >= 0
      if (chip.rgb !== item.rgb) {
        chip.rgb = item.rgb
        chip.queue_draw()
      }
      if (row.item?.label !== item.label || row.item?.detail !== item.detail)
        option.update_property([Gtk.AccessibleProperty.LABEL], [[item.label, item.detail].filter(Boolean).join(' ')])
      if (row.item?.index !== item.index || row.count !== count)
        option.update_relation([R.POS_IN_SET, R.SET_SIZE], [item.index + 1, count])
      const active = selected === item.index
      if (row.selected !== active) {
        option.focusable = active
        option.update_state([Gtk.AccessibleState.SELECTED], [Number(active)])
        if (active) option.add_css_class('selected')
        else option.remove_css_class('selected')
      }
      if (active) box.activeOption = option
      Object.assign(row, {item, count, selected:active})
    }
    if (owned) box.grab_focus()
    if (outgoing) retired.push(outgoing)
    // Keep at most one detached option. Retire excess widgets on shrink.
    for (let i=used; i<retired.length; i++) {
      const row = retired[i]
      if (row.box.get_parent()) row.box.unparent()
      if (items.length && !spare) {
        row.label.label = row.detail.label = ''
        row.box.reset_property(Gtk.AccessibleProperty.LABEL)
        row.item = null
        spare = row
      }
    }
    area.queue_allocate()
  }
  function dispose() {
    box.activeOption = null
    for (const row of mounted.values()) row.box.unparent()
    mounted.clear()
    spare = undefined
  }
  return {box, mounted, scroll, keys, wheel, sync, dispose}
}
