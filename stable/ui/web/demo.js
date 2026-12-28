import {mount} from './dom.js'
import {localDocument} from './database.js'
import {browserGamepad} from './gamepad.js'

async function open() {
  const root = document.querySelector('#app')
  const response = await fetch(root.dataset.module)
  if (!response.ok) throw new Error('Cannot load application (' + response.status + ')')
  const {instance} = await WebAssembly.instantiate(await response.arrayBuffer())
  const key = root.dataset.document
  const gamepad = new URLSearchParams(location.search).get('gamepad') === '1'
    ? browserGamepad(window) : undefined
  const view = mount(root, instance.exports, {gamepad, document: key ? localDocument(key) : undefined})
  const warn = event => {
    if (view.driver.writing || view.driver.app.unsaved) {
      event.preventDefault()
      event.returnValue = true
    }
  }
  window.addEventListener('beforeunload', warn)
  return {...view, dispose() {
    window.removeEventListener('beforeunload', warn)
    view.dispose()
  }}
}

export const ready = open()
ready.catch(error => { document.querySelector('#error').textContent = error.message })
