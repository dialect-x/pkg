import Gtk from 'gi://Gtk?version=4.0'
import GLib from 'gi://GLib'

// GTK iter offsets count Unicode scalars. Count both ends in a single pass
// over the requested prefix, avoiding copies of the document.
function offsets(text, {start, end}) {
  let at = 0, first = 0, last = 0
  while (at < end) {
    if (at < start) first++
    last++
    at += text.codePointAt(at) > 0xffff ? 2 : 1
  }
  return [first, last]
}

// The text view owns its selection and undo stack. Only replace its buffer
// when the application supplies a different document or restores a value.
export function editor(send, preedit, readOnly = false) {
  const widget = new Gtk.TextView({
    wrap_mode:Gtk.WrapMode.WORD_CHAR, accepts_tab:false, editable:!readOnly,
    left_margin:10, right_margin:10, top_margin:9, bottom_margin:9,
    pixels_below_lines:3, pixels_inside_wrap:3,
  })
  const scroll = new Gtk.ScrolledWindow({
    child:widget, hscrollbar_policy:Gtk.PolicyType.NEVER, focusable:false,
  })
  const buffer = widget.buffer
  buffer.enable_undo = !readOnly
  let composing = false, grouped = false, dirty = false, syncing = false, disposed = false
  let reveal = 0
  function cancelReveal() {
    if (reveal) GLib.Source.remove(reveal)
    reveal = 0
  }
  buffer.connect('mark-set', (_, iter, mark) => {
    if (reveal && (mark === buffer.get_insert() || mark === buffer.get_selection_bound())) cancelReveal()
  })
  function publish() {
    if (!dirty || grouped || composing || disposed) return
    dirty = false
    send('edit', buffer.text)
  }
  // Replacing a selection first deletes it. A user action has one final value.
  buffer.connect('begin-user-action', () => { grouped = true })
  buffer.connect('end-user-action', () => { grouped = false; publish() })
  buffer.connect('changed', () => {
    cancelReveal()
    if (syncing || disposed || readOnly) return
    dirty = true
    // An ungrouped set_text can emit an empty deletion before insertion.
    // Defer only that possible intermediate value. Grouped user edits and
    // undoable deletions still publish synchronously.
    if (!grouped && !buffer.get_char_count() && !buffer.can_undo && !buffer.can_redo)
      Promise.resolve().then(publish)
    else publish()
  })
  widget.connect('preedit-changed', (_, value) => {
    composing = !!value
    if (composing) cancelReveal()
    preedit(composing)
    publish()
  })
  function selectRange(value, span, base = 0) {
    const [start, end] = offsets(value, span)
    buffer.select_range(buffer.get_iter_at_offset(base + end), buffer.get_iter_at_offset(base + start))
  }
  // On X11 clearing the old selection and immediately claiming PRIMARY
  // again can deliver a late clear for the new selection. Move both marks
  // into the new text before removing the old text. As with set_text, a
  // document replacement starts a fresh native undo history.
  function replaceSelected(value, span) {
    const old = buffer.get_char_count()
    buffer.begin_irreversible_action()
    try {
      buffer.insert(buffer.get_end_iter(), value, -1)
      selectRange(value, span, old)
      buffer.delete(buffer.get_start_iter(), buffer.get_iter_at_offset(old))
    } finally { buffer.end_irreversible_action() }
  }
  return {
    widget, scroll,
    select(value, span) {
      if (composing || grouped || dirty || disposed || value !== buffer.text) return
      cancelReveal()
      selectRange(value, span)
      const height = scroll.vadjustment.upper
      widget.scroll_to_mark(buffer.get_insert(), 0, true, 0, 0.5)
      // GTK can animate toward an estimated height while it lays out a
      // new document. Correct the destination once those lines are ready.
      reveal = GLib.idle_add(GLib.PRIORITY_LOW, () => {
        reveal = 0
        if (height !== scroll.vadjustment.upper)
          widget.scroll_to_mark(buffer.get_insert(), 0, true, 0, 0.5)
        return GLib.SOURCE_REMOVE
      })
    },
    sync(value, span) {
      if (!composing && !grouped && !dirty && value !== buffer.text) {
        syncing = true
        try {
          if (span && span.end > span.start && buffer.has_selection) replaceSelected(value, span)
          else {
            buffer.set_text(value, -1)
            buffer.place_cursor(buffer.get_start_iter())
          }
        } finally { syncing = false }
        scroll.vadjustment.value = 0
      }
    },
    dispose() {
      disposed = true
      cancelReveal()
      scroll.child = null
      scroll.unparent()
    },
  }
}
