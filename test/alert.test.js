import {test} from 'node:test'
import assert from 'node:assert/strict'
import {NEARLY, PASSED, TURN, WAITING, isNews, stageOf} from '../src/alert.js'

test('a guest is nearly up with two or fewer ahead, then it is their turn', () => {
  const stages = [0,1,2,3,4,5,6].map(called => stageOf(5, called))
  assert.deepEqual(stages, [WAITING, WAITING, NEARLY, NEARLY, NEARLY, TURN, PASSED])
})

test('each guest is alerted once per stage, never on first sight, and not twice for the same news', () => {
  const alerts = calls => {
    let before = null, heard = []
    for (const called of calls) {
      const now = stageOf(5, called)
      if (isNews(before, now)) heard.push(now)
      before = now
    }
    return heard
  }
  assert.deepEqual(alerts([0,1,2,2,3,4,5,6]), [NEARLY, TURN, PASSED])
  assert.deepEqual(alerts([3,4,5]), [TURN])
  assert.deepEqual(alerts([0,7]), [PASSED])
})
