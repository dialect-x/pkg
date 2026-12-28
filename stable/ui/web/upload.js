// One read belongs to one mounted button. A modal change, removal or
// disable retires its result even if the same key is immediately reused.
export function reader(choose, send) {
  let suffix, current
  function dispose() {
    const retired = current
    current = suffix = undefined
    retired?.cancel?.()
  }
  async function pick() {
    if (!suffix || current) return
    const task = {}
    current = task
    let value
    try { value = await choose(suffix, task) }
    catch { value = null }
    if (task !== current) return
    current = undefined
    if (value !== undefined) send('upload', value)
  }
  return {
    pick, dispose,
    sync(n, active) {
      const next = active && !n.disabled ? n.accept : undefined
      if (suffix !== next) dispose()
      suffix = next
    },
  }
}

export async function readText(file) {
  if (file.size > 1048576) throw new Error('File too large')
  const text = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer())
  if (text.length > 262144) throw new Error('File too large')
  return text
}

// A retired button can revoke a pending selection immediately. The native
// chooser owns its own lifetime. Check again before opening a queued result.
export async function selection(task, choose, read) {
  let active = true
  const retired = new Promise(resolve => {
    task.cancel = () => {
      active = false
      resolve()
    }
  })
  const file = await Promise.race([choose(), retired])
  if (active && file) return read(file)
}

export function chooseText(suffix, task) {
  return selection(task, () => new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.' + suffix
    input.addEventListener('cancel', () => resolve(), {once:true})
    input.addEventListener('change', () => resolve(input.files?.[0]), {once:true})
    input.click()
  }), readText)
}
