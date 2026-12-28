// The dX command spelling is independent of the host's modifier names.
export function chord(key, primary, shift, extra) {
  if (extra) return
  if (primary) {
    if (/^[A-Za-z]$/.test(key)) return (shift ? 'Mod+Shift+' : 'Mod+') + key.toUpperCase()
  } else if (!shift && /^(Escape|Delete|F[1-9]|F1[012])$/.test(key)) return key
}

// Text surfaces may opt into Find by binding these three chords.
// Leave undo, clipboard, selection and other editing keys to the toolkit.
const search = new Set(['Mod+F','Mod+G','Mod+Shift+G'])
export function command(nodes, shortcut, editing = false) {
  if (editing && !search.has(shortcut)) return
  if (shortcut) return nodes.find(n => n.shortcut === shortcut && !n.disabled)
}

export const isText = role => role === 'field' || role === 'editor'
const interactive = new Set(['field','editor','button','toggle','listbox','download','upload','slider','scene','tabs','separator'])
export const available = node => !!node && !node.disabled && interactive.has(node.role)

// Only a new request moves focus. A save receipt or resize can repeat a frame.
export function requestsFocus(node, old) {
  const span = node.selection
  return node.focus && !node.disabled && (!old?.focus || old.disabled || node.focusId !== old.focusId ||
    (!!span && (span.start !== old.selection?.start || span.end !== old.selection?.end)))
}

// Only a modal scope wraps. Use native tab behavior everywhere else.
export function cycle(nodes, current, backward) {
  const choices = nodes.filter(available)
  const i = choices.findIndex(n => n.key === current)
  if (i < 0) return backward ? choices.at(-1) : choices[0]
  return choices[(i + (backward ? -1 : 1) + choices.length) % choices.length]
}

export function restore(nodes, key) {
  const previous = nodes.find(n => n.key === key)
  return available(previous) ? previous : nodes.find(available)
}

// A load can temporarily disable the entire surface. Keep at most one key
// until a control returns. An overlay or focus elsewhere abandons the request.
export function deferredFocus() {
  let waiting
  return (nodes, enabled, key, vacant) => {
    if (!enabled || (key === undefined && !vacant)) waiting = undefined
    else if (key !== undefined) waiting = nodes.some(available) ? undefined : key
    else if (waiting !== undefined) {
      const target = restore(nodes, waiting)
      if (target) waiting = undefined
      return target
    }
  }
}
