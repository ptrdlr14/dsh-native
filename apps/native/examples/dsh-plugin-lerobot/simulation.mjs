import { EventEmitter } from 'node:events'
import { createSO100Config, readMotorPosition, teleoperate } from '@lerobot/node'

// Lab coordinates only. These ranges and poses are not hardware calibration data.
const config = createSO100Config('so100_follower')
const maximum = config.protocol.resolution - 1
const bounds = [
  [-120, 120],
  [10, 135],
  [-145, 0],
  [-100, 100],
  [-180, 180],
  [0, 100],
]
const labels = ['底座旋转', '肩部抬升', '肘部弯曲', '腕部俯仰', '腕部旋转', '夹爪开度']
export const joints = config.motorNames.map((name, i) => ({
  id: config.motorIds[i],
  name,
  label: labels[i],
  min: bounds[i][0],
  max: bounds[i][1],
  unit: i === 5 ? '%' : '°',
}))
export const poses = {
  home: [0, 105, -87, -32, 0, 70],
  reach: [18, 64, -57, -25, 32, 95],
  grip: [-22, 67, -95, -18, 0, 10],
  lift: [25, 108, -65, -42, 60, 12],
}
const encode = (value, i) =>
  Math.round((maximum * (value - joints[i].min)) / (joints[i].max - joints[i].min))
const decode = (raw, i) => Math.round(joints[i].min + (raw / maximum) * (joints[i].max - joints[i].min))
const checksum = data => ~data.reduce((a, b) => a + b, 0) & 255
export const validPose = values =>
  Array.isArray(values) &&
  values.length === joints.length &&
  joints.every(({ min, max }, i) => Number.isInteger(values[i]) && values[i] >= min && values[i] <= max)

// A closed in-memory STS3215 bus. There is deliberately no path, serial device or backend option.
export class SimulatedBus {
  underlyingPort = new EventEmitter()
  closed = false
  failed = new Set()
  registers = poses.home.map(encode)
  async write(packet) {
    const [a, b, id, length, op, address, lo, hi] = packet
    if (
      this.closed ||
      a !== 255 ||
      b !== 255 ||
      !config.motorIds.includes(id) ||
      packet.length !== length + 4 ||
      checksum(packet.slice(2, -1)) !== packet.at(-1)
    )
      throw Error('invalid-packet')
    if (op === 2 && length === 4 && address === config.protocol.presentPositionAddress && lo === 2) {
      const raw = this.registers[id - 1]
      const data = [id, 4, this.failed.has(id) ? 1 : 0, raw & 255, raw >> 8]
      setImmediate(() => {
        if (!this.closed)
          this.underlyingPort.emit('data', Uint8Array.of(255, 255, ...data, checksum(data)))
      })
    } else if (op === 3 && length === 5 && address === 42 && (lo | (hi << 8)) <= maximum) {
      this.registers[id - 1] = lo | (hi << 8)
    } else throw Error('unsupported-register')
  }
  async close() {
    this.closed = true
    this.underlyingPort.removeAllListeners()
  }
}

export async function sample(bus) {
  const result = []
  // The bulk helper substitutes 2047 for missing measurements. Preserve null instead.
  for (const [i, id] of config.motorIds.entries()) {
    if (bus.closed) throw Error('closed')
    const raw = await readMotorPosition(bus, id)
    result.push(raw === null ? null : decode(raw, i))
  }
  return result
}
export async function openSimulation() {
  const bus = new SimulatedBus()
  const driver = await teleoperate({
    robot: { robotType: 'so100_follower', port: bus, isConnected: true },
    teleop: { type: 'direct' },
    calibrationData: Object.fromEntries(joints.map(j => [j.name, { range_min: 0, range_max: maximum }])),
  })
  driver.start()
  // LeRobot.js listens on one shared data event. Drain a cancelled sample before the next read.
  let tail = Promise.resolve()
  let closing = false
  async function transact(values) {
    if (bus.closed) throw Error('closed')
    const result = await driver.teleoperator.moveMotors(
      Object.fromEntries(joints.map((j, i) => [j.name, encode(values[i], i)])),
    )
    if (joints.some(j => !result[j.name])) throw Error('write')
    const measured = await sample(bus)
    if (measured.some((v, i) => v === null || v !== values[i])) throw Error('missing-reading')
    return measured
  }
  return {
    async prepare(values) {
      if (closing || !validPose(values)) throw Error('invalid')
      const request = values.slice()
      const next = tail.then(() => transact(request))
      tail = next.then(
        () => {},
        () => {},
      )
      return next
    },
    async close() {
      closing = true
      await tail
      await driver.disconnect()
    },
  }
}
