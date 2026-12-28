// The order matches pad-step in tools/entry.dx. Hosts supply named buttons
// and normalized left-stick axes. Multiple buttons require a fresh release.
const keys = ['idle','up','down','left','right','previous','next','first','last','confirm','back']
const axis = n => Number.isFinite(n) && Math.abs(n) <= 1 ? Math.round(n * 1000) : 1001

export function connectGamepad(driver, connect, target) {
  if (!connect) return
  const {api, handle} = driver.app
  let cursor, previous, epoch = 0, closed = false
  function reset() {
    epoch++
    cursor = undefined
    previous = undefined
  }

  function sample(button, x = 0, y = 0) {
    if (closed || driver.closed) return -1
    const here = target()
    if (!here) {
      reset()
      return -1
    }
    const now = Math.floor(driver.clock())
    const elapsed = previous === undefined ? 0 : now - previous
    previous = now
    cursor = api['pad-step'](cursor ?? api['pad-start'](), keys.indexOf(button), axis(x), axis(y),
      here.focus, here.scope, Number.isSafeInteger(elapsed) ? Math.min(2147483647, Math.max(-1, elapsed)) : -1)
    if (api['pad-event'](cursor)) {
      const action = cursor, token = epoch
      driver.enqueue(() => {
        if (closed || token !== epoch) return false
        const live = target()
        if (!live || live.panel !== here.panel || live.focus !== here.focus || live.scope !== here.scope)
          return false
        const result = api['pad-send'](handle, action, live.focus)
        if (result !== -1) live.panel.indicate()
        if (result >= 0) live.panel.focusKey(result)
        return result === -2
      })
    }
    return cursor ? api['pad-delay'](cursor) : -1
  }

  const source = connect({sample, reset, clock:driver.clock, schedule:driver.schedule})
  return {
    refresh() {
      if (closed) return
      reset()
      source.sync?.()
    },
    dispose() {
      if (closed) return
      closed = true
      reset()
      source.dispose()
    },
  }
}

// Standard Gamepad mapping. Use positions instead of printed glyphs.
const buttons = new Map([
  [0,'confirm'], [1,'back'], [2,'first'], [3,'last'], [4,'previous'], [5,'next'],
  [12,'up'], [13,'down'], [14,'left'], [15,'right'],
])

function buttonFor(pad) {
  let key = 'idle'
  for (const [index, name] of buttons) {
    if (!pad.buttons[index]?.pressed) continue
    if (key !== 'idle') return 'blocked'
    key = name
  }
  return key
}

// Browsers provide connection events but no per-button events. Poll only
// while an eligible controller is connected to the active, visible page.
export function browserGamepad(host) {
  return input => {
    const doc = host.document
    let frame, device, last, due, epoch = 0, closed = false
    function pause() {
      epoch++
      if (frame !== undefined) host.cancelAnimationFrame(frame)
      frame = device = last = undefined
      input.reset()
    }
    function scan() {
      if (closed || frame !== undefined) return
      if (doc.hidden || !doc.hasFocus()) {
        pause()
        return
      }
      let list
      try { list = host.navigator.getGamepads() }
      catch { pause(); return }
      const usable = pad => pad?.connected && pad.mapping === 'standard'
      const pad = usable(list[device]) ? list[device] : Array.from(list).find(usable)
      if (!pad) {
        pause()
        return
      }
      if (device !== pad.index) {
        pause()
        device = pad.index
      }
      const key = buttonFor(pad)
      const x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0
      const now = Math.floor(input.clock())
      const token = epoch
      if (!last || key !== last.key || x !== last.x || y !== last.y || now >= due) {
        last = {key, x, y}
        const delay = input.sample(key, x, y)
        due = delay < 0 ? Infinity : now + delay
      }
      if (closed || token !== epoch) return
      frame = host.requestAnimationFrame(() => {
        if (token !== epoch) return
        frame = undefined
        scan()
      })
    }
    function disconnected(event) {
      if (event.gamepad.index === device) {
        pause()
        scan()
      }
    }
    function visibility() {
      if (doc.hidden) pause()
      else scan()
    }
    // Sample neutral again when the target becomes available. Otherwise the
    // idle frame seen during preedit can suppress the user's next button.
    function resample() { last = undefined }
    function preedit() {
      input.reset()
      resample()
    }
    const listeners = [
      [host, 'gamepadconnected', scan], [host, 'gamepaddisconnected', disconnected],
      [host, 'blur', pause], [host, 'focus', scan], [host, 'pagehide', pause],
      [host, 'pageshow', scan], [doc, 'visibilitychange', visibility],
      [doc, 'focusin', resample], [doc, 'focusout', resample],
      [doc, 'compositionstart', preedit], [doc, 'compositionend', preedit],
    ]
    for (const [target, name, fn] of listeners) target.addEventListener(name, fn)
    scan()
    return {
      dispose() {
        closed = true
        for (const [target, name, fn] of listeners) target.removeEventListener(name, fn)
        pause()
      },
    }
  }
}
