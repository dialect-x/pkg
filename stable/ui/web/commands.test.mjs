import assert from 'node:assert/strict'
import test from 'node:test'
import {takeFocusRequest} from './commands.js'

const reader = {role:'editor', readOnly:true, focus:true, focusId:1, selection:{start:2, end:4}}

test('a reader mounted behind a dialog receives its selection once on dismissal', () => {
  const control = {}
  assert.equal(takeFocusRequest(control, reader, false), false)
  assert.equal(takeFocusRequest(control, reader, false), false)
  assert.equal(takeFocusRequest(control, reader, true), true)
  assert.equal(takeFocusRequest(control, {...reader, selection:{start:2, end:4}}, true), false)
})

test('returning from a dialog preserves a manual selection until the page requests a change', () => {
  const control = {}
  const changed = {...reader, selection:{start:4, end:6}}
  assert.equal(takeFocusRequest(control, reader, true), true)
  assert.equal(takeFocusRequest(control, reader, false), false)
  assert.equal(takeFocusRequest(control, reader, true), false)
  assert.equal(takeFocusRequest(control, changed, false), false)
  assert.equal(takeFocusRequest(control, changed, true), true)
  assert.equal(takeFocusRequest(control, {...changed, focusId:2}, true), true)
})

test('leaving or disabling a request lets the same retained control request focus again', () => {
  const control = {}
  for (const idle of [{focus:false}, {disabled:true}]) {
    assert.equal(takeFocusRequest(control, reader, true), true)
    assert.equal(takeFocusRequest(control, {...reader, ...idle}, true), false)
  }
  control.composing = true
  assert.equal(takeFocusRequest(control, reader, true), false)
  control.composing = false
  assert.equal(takeFocusRequest(control, reader, true), false)
  assert.equal(takeFocusRequest({}, reader, true), true)
})
