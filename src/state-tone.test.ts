// The shared state-to-tone map (src/state-tone.ts) the list, counts, inspector and graph all use.
import { assert, test } from 'orca/testing'
import { STATE_TONE, stateTone } from './state-tone.ts'

test('each Dispatch state has the tone the list and the graph both draw', () => {
  assert.equal(stateTone('ready'), 'accent')
  assert.equal(stateTone('doing'), 'accent')
  assert.equal(stateTone('blocked'), 'warning')
  assert.equal(stateTone('review'), 'warning')
  assert.equal(stateTone('done'), 'success')
  assert.equal(stateTone('proposed'), 'neutral')
  assert.equal(stateTone('paused'), 'neutral')
})

test('an unknown state, or an Object prototype name, is neutral', () => {
  assert.equal(stateTone('future-state'), 'neutral')
  assert.equal(stateTone(''), 'neutral')
  assert.equal(stateTone('constructor'), 'neutral')
  assert.equal(stateTone('toString'), 'neutral')
})

test('the map is frozen, so no view can recolour a state for the others', () => {
  assert.ok(Object.isFrozen(STATE_TONE))
})
