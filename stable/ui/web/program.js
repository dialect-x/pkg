// The order matches navigate in tools/entry.dx.
export const navigation = Object.freeze(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Enter'])
const gridKeys = [...navigation, 'ArrowLeft', 'ArrowRight', 'First', 'Last']
export function gridMove(key, control) {
  if (control) return key === 'Home' ? 'First' : key === 'End' ? 'Last' : undefined
  if (key !== 'First' && key !== 'Last' && gridKeys.includes(key)) return key
}
const coordinate = n => Number.isInteger(n) && n >= 0 && n <= 2147483647
const signed = n => Number.isInteger(n) && n >= -2147483648 && n <= 2147483647
const pointerActions = ['begin','move','commit','cancel','step']
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1
const sliderActions = ['begin','move','commit','cancel','value','back','forward','page-down','page-up','home','end']

// The same bridge runs under GJS and the browser. Every handle owns a separate
// runtime inside dX, including the current event bindings and timer queue.
export class Program {
  constructor(api, width, height, dialogWidth = -1, dialogHeight = -1) {
    if (api['bridge-version']?.() !== 8)
      throw new Error('GUI bridge version mismatch. Rebuild the module and host files together.')
    this.api = api
    this.page = new DataView(api.textPage.buffer)
    if (littleEndian) this.words = new Uint16Array(api.textPage.buffer)
    this.capacity = this.page.byteLength / 2
    this.decoded = new WeakMap()
    this.front = {}
    this.back = {}
    this.handle = api.init(width, height)
    if (dialogWidth > 0 || dialogHeight > 0) this.resize(width, height, dialogWidth, dialogHeight)
  }

  unitsAt(at, length) {
    let result = ''
    // Avoid a temporary view for small strings. Bound argument counts for long
    // text and preserve raw code units including a split surrogate and BOM.
    if (this.words && length >= 64) {
      const end = at/2 + length
      for (let i=at/2; i<end; i+=4096)
        result += String.fromCharCode.apply(null, this.words.subarray(i, Math.min(end, i+4096)))
      return result
    }
    for (let i=0; i<length; i++) result += String.fromCharCode(this.page.getUint16(at+2*i, true))
    return result
  }

  // Use little-endian code units. A surrogate pair may straddle two pages.
  string(value) {
    let text = ''
    let count
    do {
      count = this.api.extract(value, text.length)
      text += this.unitsAt(0, count)
    } while (count === this.capacity)
    return text
  }

  // Only immutable guest text may be shared by a frame and a later frame,
  // or by a write and the next baseline. Never key by a widget or job ID.
  retained(value) {
    const previous = this.decoded.get(value)
    if (previous !== undefined) return previous
    const text = this.string(value)
    if (text.length >= 4096) this.decoded.set(value, text)
    return text
  }

  units(value) {
    const data = this.api.buffer(value.length)
    for (let start = 0; start < value.length; start += this.capacity) {
      const count = Math.min(this.capacity, value.length - start)
      for (let i = 0; i < count; i++) this.page.setUint16(2*i, value.charCodeAt(start+i), true)
      this.api.ingest(data, start, count)
    }
    return data
  }

  // Read a single record written by tools/entry.dx before making a nested
  // request. The first oversized string and all later fields use extract.
  number() {
    const at = this.at
    this.at += 4
    return this.page.getInt32(at, true)
  }

  rect() {
    return {x:this.number(), y:this.number(), width:this.number(), height:this.number()}
  }

  field(record, accessor, r, c) {
    const length = this.at + 4 <= this.page.byteLength ? this.number() : -1
    if (length < 0) {
      this.at = this.page.byteLength
      return this.retained(this.api[accessor](record, r, c))
    }
    const at = this.at
    this.at += length * 2
    return this.unitsAt(at, length)
  }

  listing(list) {
    const length = this.api['list-window'](list)
    this.at = 0
    const count = this.number(), pitch = this.number(), selected = this.number()
    const offset = this.number(), first = this.number(), extent = this.number()
    const items = Array.from({length}, (_, i) => {
      const row = this.api.item(list, i)
      this.at = 0
      return Object.freeze({key:this.number(), index:first+i, rgb:this.number(),
        label:this.field(row, 'item-label'), detail:this.field(row, 'item-detail')})
    })
    return Object.freeze({count, pitch, selected, offset, first, extent, items:Object.freeze(items)})
  }

  grid(frame) {
    const a = this.api
    const rows = this.listing(a['grid-rows'](frame)), columns = this.listing(a['grid-columns'](frame))
    a['grid-cells'](frame)
    this.at = 0
    const cells = rows.items.map((_, r) => columns.items.map((_, c) => this.field(frame, 'grid-value', r, c)))
    return {rows, columns, cells, gutter:a['grid-gutter'](frame), heading:this.string(a['grid-heading'](frame)),
      sorted:a['grid-sorted'](frame), descending:!!a['grid-descending'](frame)}
  }

  tabs(data) {
    const a = this.api
    return {selected:a['tab-selected'](data), items:Array.from({length:a['tab-count'](data)}, (_, i) => {
      const tab = a.tab(data, i)
      return {id:a['tab-id'](tab), label:this.string(a['tab-label'](tab)), disabled:!!a['tab-disabled'](tab)}
    })}
  }

  scene(frame) {
    const items = []
    const page = this.page
    let count
    do {
      count = this.api.shapes(frame, items.length)
      for (let i=0; i<count; i++) {
        const p = i*24, left = page.getInt32(p+4, true), top = page.getInt32(p+8, true)
        items.push({index:page.getInt32(p, true), left, top,
          right:left + page.getInt32(p+12, true), bottom:top + page.getInt32(p+16, true),
          rgba:page.getUint32(p+20, true)})
      }
    } while (count === 2048)
    return {selected:this.api.layer(frame), items}
  }

  dialog() {
    const a = this.api
    const w = a.dialog(this.handle)
    if (!w) {
      this.back.lists = undefined
      return null
    }
    return {key:a['dialog-key'](w), title:this.string(a.title(w)), width:a['dialog-width'](w),
      height:a['dialog-height'](w), dismiss:a.dismiss(w), background:this.readNodes(a.background(w), this.back)}
  }

  nodes() {
    const problem = this.string(this.api.error(this.handle))
    if (problem) throw new Error(problem)
    return this.readNodes(this.api.nodes(this.handle), this.front)
  }

  readNodes(nodes, scope) {
    const {api} = this
    let lists
    const result = Array.from({length:api.count(nodes)}, (_, index) => {
      const n = api.node(nodes, index)
      this.at = 0
      const key = this.number(), bounds = this.rect(), clip = this.rect()
      const panel = this.number(), controls = this.number(), rgb = this.number()
      const labelKey = this.number(), errorKey = this.number(), percent = this.number()
      const disabled = !!this.number(), focusId = this.number(), selectable = !!this.number()
      const checked = !!this.number(), horizontal = !!this.number(), checker = !!this.number()
      const scale = this.number() ? {low:this.number(), high:this.number(), step:this.number(),
        value:this.number(), owner:this.number()} : undefined
      const canvas = this.number() ? {owner:this.number(), crosshair:!!this.number()} : undefined
      const role = this.field()
      const readOnly = role === 'editor' && !!this.number()
      const start = role === 'editor' ? this.number() : -1
      const selection = start < 0 ? undefined : {start, end:this.number()}
      const tone = this.field(), feedback = this.field(), accept = this.field()
      const shortcut = this.field(n, 'shortcut'), name = this.field(n, 'name')
      const text = this.field(n, 'value'), hint = this.field(n, 'hint')
      let listing
      if (role === 'listbox') {
        const view = api.listing(n)
        const old = scope.lists?.get(key)
        listing = old && api.unchanged(old.view, view) ? old.listing : this.listing(view)
        lists ??= new Map()
        lists.set(key, {view, listing})
      }
      return {
        key, role, tone, shortcut:role === 'button' ? shortcut : '', accept:role === 'upload' ? accept : '',
        listing, rgb, scale, panel, tabs:role === 'tabs' ? this.tabs(api.tabs(n)) : undefined,
        grid:role === 'grid' ? this.grid(api.grid(n)) : undefined,
        horizontal, controls, scene:role === 'scene' ? this.scene(api.scene(n)) : undefined,
        canvas, checker, labelKey, errorKey, feedback, ...bounds, clip, name, text, hint,
        disabled, focus:!!focusId, focusId, selection, readOnly, selectable, checked, percent,
      }
    })
    // Keep only the visible rows from the last read of this surface.
    scope.lists = lists
    return result
  }

  send(key, type, value) {
    if (!coordinate(key)) return false
    if (type === 'upload') {
      if (value !== null && typeof value !== 'string') return false
      const ok = value !== null && value.length <= 262144
      return !!this.api.upload(this.handle, key, ok, this.units(ok ? value : ''))
    }
    if (type === 'tab') {
      const code = coordinate(value) ? 0 : ['first','last','previous','next'].indexOf(value) + 1
      return (code > 0 || coordinate(value)) && !!this.api['select-tab'](this.handle, key, code, code ? 0 : value)
    }
    if (type === 'inspect') return coordinate(value?.x) && coordinate(value?.y)
      && !!this.api.inspect(this.handle, key, value.x, value.y)
    if (type === 'pointer') {
      const code = pointerActions.indexOf(value?.kind)
      const id = code === 4 ? 0 : value?.id
      const x = code === 3 ? 0 : value?.x, y = code === 3 ? 0 : value?.y
      return code >= 0 && coordinate(id) && signed(x) && signed(y)
        && !!this.api.pointer(this.handle, key, code, id, x, y)
    }
    if (type === 'invoke') return typeof value === 'string' && value.length > 0 && value.length <= 11 &&
      !!this.api.invoke(this.handle, key, this.units(value))
    if (type === 'slide') {
      const code = sliderActions.indexOf(value?.kind)
      const id = code < 4 ? value?.id : 0
      const n = code <= 4 && code !== 3 ? value?.amount : 0
      return code >= 0 && coordinate(id) && signed(n)
        && !!this.api.slide(this.handle, key, code, id, n)
    }
    if (type === 'scroll') return coordinate(value) && !!this.api.scroll(this.handle, key, value)
    if (type === 'grid-scroll') return coordinate(value?.x) && coordinate(value?.y)
      && !!this.api['grid-scroll'](this.handle, key, value.x, value.y)
    if (type === 'grid-pick') {
      const {row, column} = value ?? {}
      return coordinate(row?.index) && coordinate(row?.key) && coordinate(column?.index) && coordinate(column?.key)
        && !!this.api['grid-pick'](this.handle, key, row.index, column.index, row.key, column.key)
    }
    if (type === 'grid-move') {
      const code = gridKeys.indexOf(value)
      return code >= 0 && !!this.api['grid-move'](this.handle, key, code)
    }
    if (type === 'pick') return coordinate(value?.index) && coordinate(value?.key)
      && !!this.api.pick(this.handle, key, value.index, value.key)
    if (type === 'navigate') {
      const code = navigation.indexOf(value)
      return code >= 0 && !!this.api.navigate(this.handle, key, code)
    }
    if (type === 'edit') return !!this.api.edit(this.handle, key, this.units(value))
    if (!['activate', 'submit', 'escape'].includes(type)) return false
    return !!this.api[type](this.handle, key)
  }

  download(key) {
    const file = coordinate(key) && this.api.download(this.handle, key)
    if (!file) return null
    const suffix = this.string(this.api.format(file))
    const name = {css: 'palette.css', csv: 'data.csv', txt: 'export.txt', json: 'project.json', svg: 'scene.svg'}[suffix]
    return typeof name === 'string' ? {name, text: this.string(this.api.payload(file))} : null
  }

  take() {
    const {api, handle} = this
    const job = api.take(handle)
    if (!job) return null
    const token = api.token(job)
    const key = api['job-key'](job)
    if (!api.writing(job)) return {key, token, type: 'read'}
    const expected = api.expected(job)
    return {key, token, type: 'write',
      expected: expected === null ? null : this.retained(expected), value: this.retained(api.contents(job))}
  }

  complete(token, reply) {
    if (reply?.type === 'found' && typeof reply.value === 'string') {
      return !!this.api.found(this.handle, token, this.units(reply.value))
    }
    const result = ['missing', 'stored', 'conflict', 'denied'].includes(reply?.type) ? reply.type : 'failed'
    return !!this.api[result](this.handle, token)
  }

  resize(w, h, dw = -1, dh = -1) { return !!this.api.resize(this.handle, w, h, dw, dh) }
  advance(ms) { return !!this.api.advance(this.handle, BigInt(Math.floor(ms))) }
  get animating() { return !!this.api.animating(this.handle) }
  pulse(ms) { return coordinate(ms) && ms > 0 && !!this.api.pulse(this.handle, ms) }
  get unsaved() { return !!this.api.unsaved(this.handle) }
  get deadline() {
    const time = this.api.deadline(this.handle)
    return time < 0n ? null : Number(time)
  }
}

// schedule(delay, callback) must return a cancellation function. An event waits
// behind all the ticks due at its arrival, including across bounded catch-up.
export class Driver {
  constructor(app, {clock, schedule, animate, paint, document}) {
    this.app = app
    this.clock = clock
    this.schedule = schedule
    this.animate = animate
    this.paint = paint
    this.document = document
    this.writing = 0
    this.inFlight = 0
    this.waiters = []
    this.pending = []
    this.origin = clock()
    this.generation = 0
  }

  elapsed() { return Math.floor(this.clock() - this.origin) }

  start() { this.enqueue(() => true) }
  send(key, type, value) { this.enqueue(() => this.app.send(key, type, value)) }
  resize(w, h, dw, dh) { this.enqueue(() => this.app.resize(w, h, dw, dh)) }

  enqueue(apply) {
    if (this.closed) return
    this.pending.push({at: this.elapsed(), apply})
    if (!this.busy) this.flush()
  }

  flush() {
    this.busy = true
    this.cancel?.()
    this.cancel = null
    const generation = ++this.generation
    let dirty = false
    try {
      while (this.pending.length) {
        const {at, apply} = this.pending[0]
        if (this.app.advance(at)) dirty = true
        const next = this.app.deadline
        if (next !== null && next <= at) break
        this.pending.shift()
        if (apply()) dirty = true
      }
      if (dirty) this.paint(this.app.nodes(), this.app.dialog?.())
      let job
      while (!this.closed && (job = this.app.take())) this.run(job)
    } finally {
      this.busy = false
    }
    if (!this.pending.length && !this.inFlight) this.notify()
    this.requestFrame()
    const next = this.pending.length ? 0 : this.app.deadline
    if (!this.closed && next !== null) {
      this.cancel = this.schedule(Math.max(0, next - this.elapsed()), () => {
        if (generation !== this.generation || this.closed) return
        this.cancel = null
        if (this.pending.length) this.flush()
        else this.enqueue(() => false)
      })
    }
  }

  // Keep one display callback, even while the clock is draining older timers.
  // One late sample accounts for the whole gap. A paused app retains no work.
  requestFrame() {
    if (!this.animate || this.closed) return
    if (!this.app.animating) {
      this.frame?.cancel?.()
      this.frame = null
      this.sampledAt = undefined
      return
    }
    if (this.frame) return
    this.sampledAt ??= this.elapsed()
    const token = this.frame = {}
    token.cancel = this.animate(() => {
      if (this.closed || token !== this.frame) return
      token.cancel = null
      const now = this.elapsed()
      this.enqueue(() => {
        if (token !== this.frame) return false
        this.frame = null
        const delta = Math.min(now - this.sampledAt, 2147483647)
        this.sampledAt = now
        return delta > 0 && this.app.pulse(delta)
      })
    })
  }

  // Include any follow-up writes started by the last receipt. Future timer
  // deadlines are independent of this barrier.
  settled() {
    if (this.closed || (!this.inFlight && !this.pending.length && !this.busy)) return Promise.resolve()
    return new Promise(resolve => this.waiters.push(resolve))
  }

  notify() {
    for (const resolve of this.waiters.splice(0)) resolve()
  }

  async run(job) {
    this.inFlight++
    // Always deliver later, even for an unavailable grant or a synchronous fake.
    if (job.type === 'write') this.writing++
    let reply
    try {
      reply = await (this.document?.(job) ?? {type: 'denied'})
    } catch {
      reply = await Promise.resolve({type: 'failed'})
    } finally {
      this.inFlight--
      if (job.type === 'write') this.writing--
    }
    this.enqueue(() => this.app.complete(job.token, reply))
  }

  dispose() {
    this.closed = true
    this.frame?.cancel?.()
    this.frame = null
    this.cancel?.()
    this.cancel = null
    this.pending.length = 0
    this.notify()
  }
}
