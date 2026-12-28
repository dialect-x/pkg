// libmanette delivers Linux input codes. Keep physical state per device
// so a second player's held button cannot turn into a press on takeover.
const buttons = new Map([
  [0x130,'confirm'], [0x131,'back'], [0x134,'first'], [0x133,'last'],
  [0x136,'previous'], [0x137,'next'],
  [0x220,'up'], [0x221,'down'], [0x222,'left'], [0x223,'right'],
])

function listen(device, changed) {
  const held = new Map()
  const axes = [0,0]
  function button(event, pressed) {
    const [ok, code] = event.get_button()
    const name = buttons.get(code)
    if (!ok || !name || pressed === held.has(code)) return
    if (pressed) held.set(code,name)
    else held.delete(code)
    changed()
  }
  const ids = [
    device.connect('button-press-event', (_, event) => button(event,true)),
    device.connect('button-release-event', (_, event) => button(event,false)),
    device.connect('absolute-axis-event', (_, event) => {
      const [ok, code, value] = event.get_absolute()
      if (!ok || (code !== 0 && code !== 1) || axes[code] === value) return
      axes[code] = value
      changed()
    }),
    device.connect('hat-axis-event', (_, event) => {
      const [ok, code, value] = event.get_hat()
      if (!ok || (code !== 0x10 && code !== 0x11)) return
      const [minus, plus] = code === 0x10 ? ['left','right'] : ['up','down']
      if (value) held.set(code,value < 0 ? minus : plus)
      else held.delete(code)
      changed()
    }),
  ]
  return {
    read(input) {
      // Some controllers report the same direction as a hat and a button.
      let key = 'idle'
      for (const name of held.values()) {
        if (key !== 'idle' && key !== name) return input.sample('blocked')
        key = name
      }
      return input.sample(key, axes[0], axes[1])
    },
    dispose() { for (const id of ids) device.disconnect(id) },
  }
}

// No polling when idle. Only a directional hold has a timer. A synchronous
// action can open a different window and reset input before read() returns.
export function nativeGamepad(createMonitor) {
  return input => {
    const monitor = createMonitor()
    const devices = new Map()
    let active, cancel, epoch = 0, closed = false
    function sync() {
      const token = ++epoch
      cancel?.()
      cancel = undefined
      if (closed || !active) return
      const delay = devices.get(active).read(input)
      if (token !== epoch || delay < 0) return
      cancel = input.schedule(delay, () => {
        if (token !== epoch) return
        cancel = undefined
        sync()
      })
    }
    function select() {
      active = devices.keys().next().value
      input.reset()
      sync()
    }
    function attach(_, device) {
      if (closed || devices.has(device)) return
      devices.set(device, listen(device, () => { if (active === device) sync() }))
      if (!active) select()
    }
    function detach(_, device) {
      devices.get(device)?.dispose()
      devices.delete(device)
      if (active === device) select()
    }
    const connected = monitor.connect('device-connected',attach)
    const disconnected = monitor.connect('device-disconnected',detach)
    const iter = monitor.iterate()
    for (;;) {
      const [ok, device] = iter.next()
      if (!ok) break
      attach(monitor,device)
    }
    return {
      sync,
      dispose() {
        closed = true
        sync()
        monitor.disconnect(connected)
        monitor.disconnect(disconnected)
        for (const pad of devices.values()) pad.dispose()
        devices.clear()
      },
    }
  }
}
