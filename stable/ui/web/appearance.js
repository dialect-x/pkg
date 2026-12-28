import {palettes} from './palette.js'

const root = document.documentElement
const system = matchMedia('(prefers-color-scheme: dark)')
const picker = document.querySelector('#appearance')
const key = 'dx-gui.appearance'
let preference = 'system'

function apply(mode) {
  preference = mode === 'light' || mode === 'dark' ? mode : 'system'
  const scheme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference
  if (picker) picker.value = preference
  if (root.dataset.scheme === scheme) return
  root.dataset.scheme = scheme
  root.style.colorScheme = scheme
  for (const [name, color] of Object.entries(palettes[scheme]))
    root.style.setProperty('--' + name, color)
}

function restore() {
  // A standalone program follows the system without requesting web storage.
  if (picker) {
    try { return apply(localStorage.getItem(key)) } catch {}
  }
  apply('system')
}

restore()
system.addEventListener('change', () => apply(preference))
if (picker) {
  picker.addEventListener('change', () => {
    apply(picker.value)
    try {
      if (preference === 'system') localStorage.removeItem(key)
      else localStorage.setItem(key, preference)
    } catch {} // Keep the current window usable with storage blocked.
  })
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) restore()
  })
  window.addEventListener('pageshow', event => { if (event.persisted) restore() })
}
