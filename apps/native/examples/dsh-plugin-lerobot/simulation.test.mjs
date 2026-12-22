import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openSimulation, poses, SimulatedBus, sample, validPose, joints } from './simulation.mjs'

test('real LeRobot.js direct teleoperator only sees the in-memory six-axis bus', async () => {
  const sim = await openSimulation()
  try {
    for (const values of [...Object.values(poses), joints.map(j => j.min), joints.map(j => j.max)])
      assert.deepEqual(await sim.prepare(values), values)
    for (const invalid of [
      [],
      null,
      [...poses.home, 0],
      [NaN, ...poses.home.slice(1)],
      [900, ...poses.home.slice(1)],
    ])
      assert.equal(validPose(invalid), false)
  } finally {
    await sim.close()
  }
  await assert.rejects(sim.prepare(poses.home))
})
test('parallel prepares serialize samples and shutdown drains accepted work', async () => {
  const sim = await openSimulation()
  const sequence = [poses.reach, poses.grip, poses.lift, poses.home]
  const moves = sequence.map(values => sim.prepare(values))
  const closing = sim.close()
  await assert.rejects(sim.prepare(poses.home))
  assert.deepEqual(await Promise.all(moves), sequence)
  await closing
})

test('missing positions remain unknown instead of moving to a fabricated midpoint', async () => {
  const bus = new SimulatedBus()
  bus.failed.add(2)
  const values = await sample(bus)
  assert.equal(values[1], null)
  assert.equal(values[0], 0)
  assert.equal(validPose(values), false)
  await assert.rejects(bus.write(Uint8Array.of(1, 2, 3)))
  await bus.close()
})
