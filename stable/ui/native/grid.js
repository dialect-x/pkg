import Gtk from 'gi://Gtk?version=4.0'
import Gdk from 'gi://Gdk?version=4.0'
import GObject from 'gi://GObject'
import Gsk from 'gi://Gsk?version=4.0'
import Graphene from 'gi://Graphene'
import Pango from 'gi://Pango'
import {gridMove} from '../web/program.js'
import {FocusBox} from './focus.js'

const A = Gtk.AccessibleRole, R = Gtk.AccessibleRelation, P = Gtk.AccessibleProperty
const byCode = new Map([
  [Gdk.KEY_Up, 'ArrowUp'], [Gdk.KEY_Down, 'ArrowDown'],
  [Gdk.KEY_Left, 'ArrowLeft'], [Gdk.KEY_Right, 'ArrowRight'],
  [Gdk.KEY_Page_Up, 'PageUp'], [Gdk.KEY_Page_Down, 'PageDown'],
  [Gdk.KEY_Home, 'Home'], [Gdk.KEY_End, 'End'],
  [Gdk.KEY_Return, 'Enter'], [Gdk.KEY_KP_Enter, 'Enter'],
])

// Only the selected cell is a keyboard target. Free scrolling can unmount it.
const GridBox = GObject.registerClass(class GridBox extends FocusBox {
  vfunc_grab_focus() {
    return this.activeCell?.grab_focus() ?? super.vfunc_grab_focus()
  }
})

// The body clips partial rows below the header. Each row clips partial
// columns after its label. No allocation spans the underlying file.
const GridPane = GObject.registerClass(class GridPane extends Gtk.Widget {
  vfunc_measure() { return [0, 0, -1, -1] }

  vfunc_size_allocate() {
    for (let child = this.get_first_child(); child; child = child.get_next_sibling()) {
      if (!child.visible) continue
      const {x,y,width,height} = child.position
      child.allocate(width,height,-1,new Gsk.Transform().translate(new Graphene.Point({x,y})))
    }
  }
})

function pane(role = A.GENERIC) {
  return new GridPane({accessible_role:role, overflow:Gtk.Overflow.HIDDEN})
}

function place(child, x, y, width, height) {
  const old = child.position
  if (old && old.x===x && old.y===y && old.width===width && old.height===height) return
  child.position = {x,y,width,height}
  child.get_parent().queue_allocate()
}

function release(widget) {
  if (widget instanceof GridPane)
    while (widget.get_first_child()) release(widget.get_first_child())
  widget.unparent()
}

// Reorder by source identity. Keep the old focused widget parented until
// its successor has taken focus, even for a jump to a disjoint window.
function reconcile(parent, mounted, items, create, update, retired) {
  const live = new Set(items.map(item=>item.key))
  for (const [key,record] of mounted) {
    if (!live.has(key)) {
      retired.push(record.box)
      mounted.delete(key)
    }
  }
  let previous = null
  for (const [i,item] of items.entries()) {
    let record = mounted.get(item.key)
    if (!record) {
      record = create()
      mounted.set(item.key,record)
    }
    const w = record.box
    if (!w.get_parent() || w.get_prev_sibling()!==previous) w.insert_after(parent,previous)
    previous = w
    update(record,item,i)
  }
}

function cell(role) {
  const box = new Gtk.Box({accessible_role:role, overflow:Gtk.Overflow.HIDDEN,
    css_classes:[role===A.GRID_CELL ? 'grid-cell' : 'grid-heading']})
  const label = new Gtk.Label({hexpand:true, xalign:0, accessible_role:A.PRESENTATION,
    single_line_mode:true, ellipsize:Pango.EllipsizeMode.END})
  box.append(label)
  return {box,label}
}

function write(part, value, name, row, column) {
  if (part.label.label!==value) part.label.label = value
  if (part.name!==name) {
    part.name = name
    part.box.update_property([P.LABEL],[name])
  }
  if (part.r!==row || part.c!==column) {
    part.r = row
    part.c = column
    part.box.update_relation([R.ROW_INDEX,R.COL_INDEX],[row,column])
  }
}

function line(header = false) {
  const box = pane(A.ROW), content = pane()
  const label = cell(header ? A.COLUMN_HEADER : A.ROW_HEADER)
  label.label.xalign = 1
  label.box.add_css_class('grid-gutter')
  label.box.set_parent(box)
  content.set_parent(box)
  return {box,label,content,cells:new Map()}
}

function scrollbar(parent, orientation, changed) {
  const adjustment = new Gtk.Adjustment()
  const bar = new Gtk.Scrollbar({orientation,adjustment})
  bar.set_parent(parent)
  adjustment.connect('value-changed',changed)
  return {bar,adjustment,sync(axis) {
    const {count,pitch,offset,extent} = axis, total = count*pitch
    bar.visible = total>extent && extent>0
    adjustment.configure(offset,0,Math.max(total,extent),pitch,Math.max(pitch,extent-pitch),extent)
  }}
}

export function grid(send) {
  const box = new GridBox({accessible_role:A.GRID, focusable:true})
  box.update_property([P.READ_ONLY],[true])
  const plane = pane(), body = pane(), header = line(true), mounted = new Map()
  plane.hexpand = true
  box.append(plane)
  header.box.set_parent(plane)
  body.set_parent(plane)
  const scroll = () => send('grid-scroll',{x:Math.round(horizontal.adjustment.value),y:Math.round(vertical.adjustment.value)})
  const horizontal = scrollbar(plane,Gtk.Orientation.HORIZONTAL,scroll)
  const vertical = scrollbar(plane,Gtk.Orientation.VERTICAL,scroll)
  const keys = new Gtk.EventControllerKey()
  keys.connect('key-pressed', (_,code,_hardware,state) => {
    const M = Gdk.ModifierType
    if (state & (M.SHIFT_MASK | M.ALT_MASK)) return false
    const action = gridMove(byCode.get(code),state & (M.CONTROL_MASK | M.META_MASK))
    if (!action) return false
    send('grid-move',action)
    return true
  })
  box.add_controller(keys)
  const wheel = new Gtk.EventControllerScroll({flags:Gtk.EventControllerScrollFlags.BOTH_AXES})
  wheel.connect('scroll', (_,dx,dy) => {
    if (!dx && (wheel.get_current_event_state() & Gdk.ModifierType.SHIFT_MASK)) [dx,dy] = [dy,0]
    const pixel = wheel.get_unit()===Gdk.ScrollUnit.SURFACE
    const x = horizontal.adjustment, y = vertical.adjustment
    const left = x.value, top = y.value
    if (dx) x.value += dx*(pixel ? 1 : x.step_increment)
    if (dy) y.value += dy*(pixel ? 1 : y.step_increment)
    return left!==x.value || top!==y.value
  })
  plane.add_controller(wheel)

  function create() {
    const part = cell(A.GRID_CELL)
    const click = part.click = new Gtk.GestureClick({button:1})
    click.connect('pressed', () => { part.pressed = part.hit })
    click.connect('cancel', () => { part.pressed = null })
    click.connect('stopped', () => { part.pressed = null })
    click.connect('released', (_,count,x,y) => {
      const hit = part.pressed
      part.pressed = null
      if (!hit || mounted.get(hit.row.key)?.cells.get(hit.column.key)!==part ||
          hit.row.index!==part.hit.row.index || hit.column.index!==part.hit.column.index ||
          !part.box.contains(x,y)) return
      box.grab_focus()
      if (count===2 && part.selected) send('grid-move','Enter')
      else send('grid-pick',hit)
    })
    part.box.add_controller(click)
    return part
  }

  function sync(node) {
    const {rows,columns,cells,gutter,heading,sorted,descending} = node.grid
    const width = gutter+columns.extent, pitch = rows.pitch, height = pitch+rows.extent
    const focus = box.get_root()?.get_focus()
    const owned = focus===box || focus?.is_ancestor(plane)
    const retired = []
    box.activeCell = null
    if (box.rows!==rows.count || box.columns!==columns.count) {
      box.rows = rows.count
      box.columns = columns.count
      box.update_relation([R.ROW_COUNT,R.COL_COUNT],[rows.count+1,columns.count+1])
    }
    horizontal.sync(columns)
    vertical.sync(rows)
    place(horizontal.bar,0,height,width,16)
    place(vertical.bar,width,0,16,height)
    place(body,0,pitch,width,rows.extent)
    function layout(row,top) {
      place(row.box,0,top,width,pitch)
      place(row.label.box,0,0,gutter,pitch)
      place(row.content,gutter,0,columns.extent,pitch)
    }
    function position(part,column) {
      place(part.box,column.index*columns.pitch-columns.offset,0,columns.pitch,pitch)
    }
    layout(header,0)
    write(header.label,heading,heading,1,1)
    reconcile(header.content,header.cells,columns.items,()=>cell(A.COLUMN_HEADER),(part,column)=>{
      position(part,column)
      const sort = column.key===sorted ? (descending ? Gtk.AccessibleSort.DESCENDING : Gtk.AccessibleSort.ASCENDING)
        : Gtk.AccessibleSort.NONE
      if (part.sort!==sort) {
        part.sort = sort
        part.box.update_property([P.SORT],[sort])
        if (sort) part.box.add_css_class('sorted')
        else part.box.remove_css_class('sorted')
      }
      const arrow = sort ? (descending ? ' ↓' : ' ↑') : ''
      write(part,column.label+arrow,column.label,1,column.index+2)
    },retired)
    reconcile(body,mounted,rows.items,line,(record,row,r)=>{
      layout(record,row.index*rows.pitch-rows.offset)
      const rowName = (heading+' '+row.label).trim()
      write(record.label,row.label,rowName,row.index+2,1)
      reconcile(record.content,record.cells,columns.items,create,(part,column,c)=>{
        const value = cells[r][c]
        position(part,column)
        // GTK exposes cell roles over AT-SPI without the table navigation
        // interface. Lead with the value for short braille displays.
        const name = (value || 'Empty')+', '+rowName+', '+column.label+', column '+(column.index+1)
        write(part,value,name,row.index+2,column.index+2)
        part.hit = {row,column}
        const active = row.index===rows.selected && column.index===columns.selected
        if (part.selected!==active) {
          part.selected = active
          part.box.focusable = active
          part.box.update_state([Gtk.AccessibleState.SELECTED],[Number(active)])
          if (active) part.box.add_css_class('selected')
          else part.box.remove_css_class('selected')
        }
        if (active) box.activeCell = part.box
      },retired)
    },retired)
    if (owned && focus!==(box.activeCell ?? box)) box.grab_focus()
    for (const w of retired) release(w)
  }
  function dispose() {
    box.activeCell = null
    while (plane.get_first_child()) release(plane.get_first_child())
    mounted.clear()
    header.cells.clear()
  }
  return {box,keys,wheel,header,mounted,horizontal,vertical,sync,dispose}
}
