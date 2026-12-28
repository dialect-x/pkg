// Both hosts reserve half a thumb at the ends. Project directly onto the grid
// to avoid rounding twice for a coarse step or a very small track.
export function position(scale, x, width, reverse = false) {
  const edge = Math.min(8, width / 4)
  const fraction = Math.max(0, Math.min(1, (x - edge) / Math.max(1, width - 2*edge)))
  const ticks = (scale.high - scale.low) / scale.step
  return scale.low + Math.round((reverse ? 1 - fraction : fraction) * ticks) * scale.step
}

export function adjustment(key, reverse = false) {
  switch (key) {
    case 'ArrowLeft': return reverse ? 'forward' : 'back'
    case 'ArrowRight': return reverse ? 'back' : 'forward'
    case 'ArrowDown': return 'back'
    case 'ArrowUp': return 'forward'
    case 'PageDown': return 'page-down'
    case 'PageUp': return 'page-up'
    case 'Home': return 'home'
    case 'End': return 'end'
  }
}

// A divider moves on the physical axis perpendicular to the bar.
export function splitAdjustment(key, horizontal) {
  if (key === 'ArrowUp' || key === 'ArrowDown')
    return horizontal ? (key === 'ArrowUp' ? 'back' : 'forward') : undefined
  if (horizontal && (key === 'ArrowLeft' || key === 'ArrowRight')) return
  return adjustment(key)
}

// Native range semantics and assistive actions, explicit pointer ownership.
export function slider(input, send, separator = false) {
  if (separator) input.setAttribute('role','separator')
  else input.type = 'range'
  let scale, owner, horizontal, origin, base, disabled
  const reverse = () => getComputedStyle(input).direction === 'rtl'
  function amount(event) {
    if (separator) {
      const delta = Math.round((horizontal ? event.clientY : event.clientX) - origin)
      return Math.max(scale.low, Math.min(scale.high, base + delta))
    }
    const rect = input.getBoundingClientRect()
    return position(scale, event.clientX - rect.left, rect.width, reverse())
  }
  function release() {
    const id = owner
    owner = undefined
    if (id !== undefined && input.hasPointerCapture(id)) input.releasePointerCapture(id)
    window.removeEventListener('blur', cancel)
    return id
  }
  function cancel() {
    if (owner !== undefined) send('slide', {kind:'cancel', id:release()})
  }
  input.addEventListener('pointerdown', event => {
    if (event.button !== 0 || owner !== undefined || disabled || event.pointerId < 0) return
    event.preventDefault()
    input.focus({preventScroll:true})
    if (event.isTrusted) input.setPointerCapture(event.pointerId)
    owner = event.pointerId
    origin = horizontal ? event.clientY : event.clientX
    base = scale.value
    window.addEventListener('blur', cancel)
    send('slide', {kind:'begin', id:owner, amount:amount(event)})
  })
  input.addEventListener('pointermove', event => {
    if (event.pointerId === owner) send('slide', {kind:'move', id:owner, amount:amount(event)})
  })
  input.addEventListener('pointerup', event => {
    if (event.pointerId !== owner) return
    event.preventDefault()
    send('slide', {kind:'commit', id:release(), amount:amount(event)})
  })
  for (const name of ['pointercancel', 'lostpointercapture']) {
    input.addEventListener(name, event => { if (event.pointerId === owner) cancel() })
  }
  input.addEventListener('blur', cancel)
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && owner !== undefined) {
      event.preventDefault()
      event.stopPropagation()
      cancel()
      return
    }
    const kind = separator ? splitAdjustment(event.key, horizontal) : adjustment(event.key, reverse())
    if (!kind || event.metaKey || event.altKey || event.ctrlKey) return
    event.preventDefault()
    if (owner === undefined) send('slide', {kind})
  })
  input.addEventListener('input', () => {
    if (separator) return
    if (owner === undefined) send('slide', {kind:'value', amount:input.valueAsNumber})
    if (input.valueAsNumber !== scale.value) input.valueAsNumber = scale.value
  })
  return {
    sync(node) {
      scale = node.scale
      disabled = node.disabled
      if (node.disabled || scale.owner !== owner) release()
      if (separator) {
        horizontal = node.horizontal
        input.tabIndex = disabled ? -1 : 0
        input.setAttribute('aria-disabled',String(disabled))
        input.setAttribute('aria-orientation',horizontal ? 'horizontal' : 'vertical')
        input.setAttribute('aria-valuemin',scale.low)
        input.setAttribute('aria-valuemax',scale.high)
        input.setAttribute('aria-valuenow',scale.value)
        return
      }
      if (input.min !== String(scale.low)) input.min = String(scale.low)
      if (input.max !== String(scale.high)) input.max = String(scale.high)
      if (input.step !== String(scale.step)) input.step = String(scale.step)
      if (input.valueAsNumber !== scale.value) input.valueAsNumber = scale.value
    },
    cancel, dispose:release,
  }
}
