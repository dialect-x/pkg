// Named pairs keep the browser, GTK widgets and custom painting in agreement.
// The host chooses the column. Applications only describe intent.
const colors = {
  canvas:     ['#ffffff', '#0d1117'],
  inset:      ['#f6f8fa', '#151b23'],
  control:    ['#f6f8fa', '#212830'],
  hover:      ['#eff2f5', '#2a313c'],
  active:     ['#e6eaef', '#343c48'],
  border:     ['#d1d9e0', '#3d444d'],
  divider:    ['#e5e9ee', '#2a313c'],
  input:      ['#818b98', '#768390'],
  text:       ['#1f2328', '#f0f6fc'],
  muted:      ['#59636e', '#a2adba'],
  accent:     ['#0969da', '#58a6ff'],
  accentText: ['#0559bd', '#79b8ff'],
  selected:   ['#ddf4ff', '#112d48'],
  primary:    ['#1a7f37', '#217a3b'],
  primaryHot: ['#166d30', '#1b6e35'],
  onPrimary:  ['#ffffff', '#ffffff'],
  success:    ['#116329', '#56d364'],
  attention:  ['#855200', '#e3b341'],
  danger:     ['#b62324', '#ff7b72'],
  dangerBg:   ['#ffebe9', '#431c23'],
  underline:  ['#d46043', '#f78166'],
  purple:     ['#8250df', '#bc8cff'],
  purpleBg:   ['#f4efff', '#291e43'],
}

export const palettes = Object.fromEntries(['light', 'dark'].map((name, i) =>
  [name, Object.fromEntries(Object.entries(colors).map(([key, pair]) => [key, pair[i]]))]))

// Pick the higher contrast of black and white for a color supplied by the program.
export function sampleInk(rgb) {
  function linear(shift) {
    const x = ((rgb >> shift) & 255) / 255
    return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4
  }
  const light = .2126 * linear(16) + .7152 * linear(8) + .0722 * linear(0)
  return (light + .05) ** 2 > .0525 ? '#000000' : '#ffffff'
}
