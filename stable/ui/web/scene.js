// A layer can have many pieces, including disjoint highlights and reflections.
export function outline(items, key) {
  let box
  for (const r of items) {
    if (r.index !== key) continue
    if (!box) box = {...r}
    else {
      box.left = Math.min(box.left, r.left)
      box.top = Math.min(box.top, r.top)
      box.right = Math.max(box.right, r.right)
      box.bottom = Math.max(box.bottom, r.bottom)
    }
  }
  return box
}

// Corner guides decorate the selected outline only. Keep the center
// visible on tiny rectangles and use a contrasting rim over any paint.
export function corners(box, fill) {
  const size = Math.min(7, Math.floor(Math.min(box.right - box.left, box.bottom - box.top) / 2) - 1)
  if (size < 5) return
  for (const x of [box.left, box.right - size]) for (const y of [box.top, box.bottom - size]) {
    fill(x, y, size, false)
    fill(x+1, y+1, size-2, true)
  }
}

// A gesture gets its own serial, even if a platform reuses its pointer ID.
// The dX frame acknowledges an accepted press by returning that serial.
export function editing(send) {
  let enabled = false, owner, serial = 0
  function pointer(kind, x, y) {
    const id = owner
    if (id === undefined) return
    if (kind === 'cancel' || kind === 'commit') owner = undefined
    send('pointer', {kind, id, x:Math.floor(x), y:Math.floor(y)})
  }
  function cancel() { pointer('cancel', 0, 0) }
  return {
    get enabled() { return enabled },
    get active() { return owner !== undefined },
    sync(node) {
      enabled = !!node?.canvas && !node.disabled
      if (!enabled || node.canvas.owner !== owner) owner = undefined
    },
    begin(x, y) {
      if (!enabled || owner !== undefined) return
      owner = serial = (serial + 1) & 0x7fffffff
      pointer('begin', x, y)
    },
    move(x, y) { pointer('move', x, y) },
    commit(x, y) { pointer('commit', x, y) },
    cancel,
    key(name) {
      if (!enabled) return false
      if (name === 'Escape' && owner !== undefined) {
        cancel()
        return true
      }
      const x = name === 'ArrowLeft' ? -1 : name === 'ArrowRight' ? 1 : 0
      const y = name === 'ArrowUp' ? -1 : name === 'ArrowDown' ? 1 : 0
      if (!x && !y) return false
      if (owner === undefined) send('pointer', {kind:'step', x, y})
      return true
    },
  }
}

export function scene(button, send) {
  button.type = 'button'
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  button.append(canvas)
  const ctx = canvas.getContext('2d')
  const edit = editing(send)
  let pointer, skipClick = false
  function position(event) {
    const r = button.getBoundingClientRect()
    return [Math.floor((event.clientX - r.left) * canvas.width / r.width),
      Math.floor((event.clientY - r.top) * canvas.height / r.height)]
  }
  function release() {
    if (pointer === undefined) return
    const id = pointer
    pointer = undefined
    window.removeEventListener('blur', cancel)
    if (button.hasPointerCapture(id)) button.releasePointerCapture(id)
  }
  function cancel() {
    release()
    edit.cancel()
  }
  button.addEventListener('pointerdown', event => {
    if (!edit.enabled || pointer !== undefined || event.button !== 0 || event.pointerId < 0) return
    const [x,y] = position(event)
    if (!(x >= 0 && y >= 0 && x < canvas.width && y < canvas.height)) return
    event.preventDefault()
    button.focus({preventScroll:true})
    if (event.isTrusted) button.setPointerCapture(event.pointerId)
    pointer = event.pointerId
    skipClick = true
    window.addEventListener('blur', cancel)
    edit.begin(x, y)
  })
  button.addEventListener('pointermove', event => {
    if (event.pointerId === pointer) edit.move(...position(event))
  })
  button.addEventListener('pointerup', event => {
    if (event.pointerId !== pointer) return
    event.preventDefault()
    release()
    edit.commit(...position(event))
  })
  for (const name of ['pointercancel', 'lostpointercapture']) {
    button.addEventListener(name, event => { if (event.pointerId === pointer) cancel() })
  }
  button.addEventListener('blur', cancel)
  button.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || !edit.key(event.key)) return
    event.preventDefault()
    event.stopPropagation()
  })
  button.addEventListener('click', event => {
    if (!event.detail) return send('activate')
    if (skipClick) {
      skipClick = false
      return
    }
    const [x,y] = position(event)
    send('inspect', {x,y})
  })
  function sync(node) {
    const {width, height, scene, checker} = node
    edit.sync(node)
    if (!edit.active) release()
    button.style.touchAction = edit.enabled ? 'none' : ''
    button.style.cursor = !edit.enabled || node.canvas.crosshair ? '' : edit.active ? 'grabbing' : 'grab'
    canvas.classList.toggle('checker', checker)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    ctx.clearRect(0, 0, width, height)
    for (const r of scene.items) {
      const c = r.rgba
      ctx.fillStyle = 'rgba(' + [c&255, (c>>>8)&255, (c>>>16)&255, (c>>>24)/255].join(',') + ')'
      ctx.fillRect(r.left, r.top, r.right-r.left, r.bottom-r.top)
    }
    const b = outline(scene.items, scene.selected)
    if (b) {
      const w = Math.max(1, b.right-b.left-2), h = Math.max(1, b.bottom-b.top-2)
      for (const [stroke, size] of [['#101828',4], ['#ffffff',2]]) {
        ctx.strokeStyle = stroke
        ctx.lineWidth = size
        ctx.strokeRect(b.left+1, b.top+1, w, h)
      }
      if (node.canvas?.crosshair) corners(b, (x, y, size, light) => {
        ctx.fillStyle = light ? '#ffffff' : '#101828'
        ctx.fillRect(x, y, size, size)
      })
    }
  }
  return {sync, dispose() { edit.sync(null); release() }}
}
