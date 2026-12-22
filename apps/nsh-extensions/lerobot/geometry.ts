import { token, type CanvasRenderingContext2D, type CanvasSize } from 'nsh'

export type Joint = { id: number; name: string; label: string; min: number; max: number; unit: string }
export type Simulation = {
  device: string
  simulation: true
  revision: number
  joints: Joint[]
  values: number[]
  frames: number[][]
  capacity: number
  playing: boolean
  leased: boolean
  frame: number | null
  error: string | null
}
type Point = [number, number, number]
type XY = [number, number]
type Face = { points: Point[]; color: string }
const rad = Math.PI / 180
const origin: Point = [0, 0, 0]
const offset = (a: Point, b: Point, n: number): Point => [
  a[0] + b[0] * n,
  a[1] + b[1] * n,
  a[2] + b[2] * n,
]
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const norm = (a: Point) => Math.hypot(...a)
const unit = (a: Point) => offset(origin, a, 1 / norm(a))
const z: Point = [0, 0, 1]

// Schematic lengths in lab units. The elbow and wrist are relative to their parent link.
export function forward(values: number[]) {
  const [pan, shoulder, elbow, wrist, roll, gap] = values.map(v => v * rad)
  const heading: Point = [Math.cos(pan), Math.sin(pan), 0]
  const side = cross(z, heading)
  const direction = (angle: number) =>
    offset(offset(origin, heading, Math.cos(angle)), z, Math.sin(angle))
  const base: Point = [0, 0, 58]
  const bend = offset(base, direction(shoulder), 135)
  const tip = offset(bend, direction(shoulder + elbow), 125)
  const axis = direction(shoulder + elbow + wrist)
  const tool = offset(tip, axis, 66)
  const normal = cross(axis, side)
  const open = offset(offset(origin, normal, Math.cos(roll)), side, Math.sin(roll))
  return {
    base,
    bend,
    tip,
    tool,
    axis,
    side,
    open,
    spread: 4 + (gap / rad) * 0.26,
    end: offset(tool, axis, 52),
  }
}
export function drawArm(
  ctx: CanvasRenderingContext2D,
  size: CanvasSize,
  values: number[],
  view: string,
) {
  const { width, height } = size
  if (width < 5 || height < 5) return
  const arm = forward(values)
  const theta = (view === 'side' ? 0 : view === 'top' ? 0 : 33) * rad
  const angle = (view === 'side' ? 0 : view === 'top' ? 90 : 22) * rad
  const cos = Math.cos(theta),
    sin = Math.sin(theta),
    ca = Math.cos(angle),
    sa = Math.sin(angle)
  const project = ([x, y, h]: Point): XY => [x * cos - y * sin, (x * sin + y * cos) * sa - h * ca]
  const points = [arm.base, arm.bend, arm.tip, arm.tool, arm.end, origin]
  const xs = points.map(p => project(p)[0]),
    ys = points.map(p => project(p)[1])
  const minX = Math.min(...xs, -54),
    maxX = Math.max(...xs, 230)
  const minY = Math.min(...ys, -(view === 'top' ? 100 : 238)),
    maxY = Math.max(...ys, 52)
  const thumbnail = width < 150
  const pad = thumbnail ? 2 : 18
  const scale = Math.max(
    0.05,
    Math.min((width - pad) / (maxX - minX + 116), (height - pad) / (maxY - minY + 102)),
  )
  const xy = (point: Point): XY => {
    const [x, y] = project(point)
    return [
      width * 0.5 + (x - (minX + maxX) * 0.5) * scale,
      height * 0.5 + (y - (minY + maxY) * 0.5) * scale,
    ]
  }
  const line = (a: Point, b: Point, color: string, lineWidth: number) => {
    ctx.beginPath()
    ctx.moveTo(...xy(a))
    ctx.lineTo(...xy(b))
    ctx.strokeStyle = color
    ctx.lineWidth = lineWidth
    ctx.stroke()
  }
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const grid = token('grid')
  if (!thumbnail)
    for (let k = -24; k <= 24; k++) {
      line([k * 40, -1000, 0], [k * 40, 1000, 0], grid, 0.7)
      line([-1000, k * 40, 0], [1000, k * 40, 0], grid, 0.7)
    }
  const blue = [token('arm'), token('armlight'), token('armshade')]
  const black = [token('motor'), token('steel'), token('motor')]
  const silver = [token('steel'), token('bolt'), token('motor')]
  const faces: Face[] = []
  const face = (vertices: Point[], color: string) => {
    faces.push({ points: vertices, color })
  }
  function solid(
    a: Point,
    b: Point,
    up: Point,
    halfWidth: number,
    halfHeight: number,
    colors: string[],
    count = 4,
  ) {
    const right = unit(cross(unit(offset(b, a, -1)), up))
    const vertical = unit(cross(right, unit(offset(b, a, -1))))
    const ring = (center: Point) =>
      Array.from({ length: count }, (_, i) => {
        const t = ((i + (count === 4 ? 0.5 : 0)) * 2 * Math.PI) / count
        const extra = count === 4 ? Math.SQRT2 : 1
        return offset(
          offset(center, right, Math.cos(t) * halfWidth * extra),
          vertical,
          Math.sin(t) * halfHeight * extra,
        )
      })
    const r = ring(a),
      q = ring(b)
    face(r, colors[0])
    face(q, colors[0])
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count
      const poly = [r[i], r[j], q[j], q[i]]
      const n = unit(cross(offset(poly[1], poly[0], -1), offset(poly[3], poly[0], -1)))
      const light = n[2] - n[0] * 0.35 - n[1] * 0.25
      face(poly, light > 0.45 ? colors[1] : light < -0.12 ? colors[2] : colors[0])
    }
  }
  function drum(center: Point, axis: Point, radius: number, length: number, colors: string[]) {
    solid(
      offset(center, axis, -length * 0.5),
      offset(center, axis, length * 0.5),
      Math.abs(axis[2]) > 0.9 ? [1, 0, 0] : z,
      radius,
      radius,
      colors,
      16,
    )
  }
  const flush = () => {
    function depth(f: Face) {
      return (
        f.points.reduce((total, [x, y, h]) => total + (x * sin + y * cos) * ca + h * sa, 0) /
        f.points.length
      )
    }
    faces.sort((a, b) => depth(a) - depth(b))
    for (const f of faces) {
      ctx.beginPath()
      ctx.moveTo(...xy(f.points[0]))
      for (const point of f.points.slice(1)) ctx.lineTo(...xy(point))
      ctx.closePath()
      ctx.fillStyle = f.color
      ctx.fill()
      ctx.lineWidth = 0.6
      ctx.strokeStyle = f.color
      ctx.stroke()
    }
    faces.length = 0
  }
  const flat = (p: Point): Point => [p[0], p[1], 0]
  ctx.globalAlpha = 0.065
  if (view !== 'side')
    for (let i = 1; i < 5; i++) line(flat(points[i - 1]), flat(points[i]), token('motor'), 24 * scale)
  ctx.globalAlpha = 1
  const base = arm.base
  drum([0, 0, 5], z, 55, 10, black)
  drum([0, 0, 15], z, 48, 12, blue)
  drum([0, 0, 26], z, 34, 12, black)
  solid([0, 0, 31], base, arm.side, 24, 24, blue)
  flush()
  function link(a: Point, b: Point, thick: number) {
    const along = unit(offset(b, a, -1))
    solid(a, b, arm.side, thick * 0.72, thick * 0.72, black)
    for (const sign of [-1, 1]) {
      const d = sign * thick
      solid(offset(a, arm.side, d), offset(b, arm.side, d), arm.side, thick, 3.8, blue)
      const stripe = sign * (thick + 4)
      solid(
        offset(offset(a, along, 25), arm.side, stripe),
        offset(offset(b, along, -25), arm.side, stripe),
        arm.side,
        2,
        0.8,
        silver,
      )
    }
    flush()
  }
  link(base, arm.bend, 18)
  link(arm.bend, arm.tip, 15)
  for (const [i, p] of [base, arm.bend, arm.tip].entries()) {
    const radius = 22 - 2 * i
    drum(p, arm.side, radius, 48 - i * 3, blue)
    flush()
    for (const sign of [-1, 1]) {
      if (sign * (cos * arm.side[1] + sin * arm.side[0]) < 0) continue
      drum(offset(p, arm.side, sign * (25 - i * 1.5)), arm.side, radius * 0.74, 4, black)
      drum(offset(p, arm.side, sign * (28 - i * 1.5)), arm.side, radius * 0.38, 3, silver)
      drum(offset(p, arm.side, sign * (30 - i * 1.5)), arm.side, 3, 1, black)
    }
    flush()
  }
  const { axis, tool, open, spread } = arm
  solid(offset(arm.tip, axis, 10), offset(tool, axis, -9), open, 14, 15, black)
  drum(offset(tool, axis, -18), axis, 19, 13, blue)
  solid(offset(tool, axis, -8), offset(tool, axis, 7), open, 15, 22, blue)
  flush()
  for (const sign of [-1, 1]) {
    const hinge = offset(tool, open, sign * 13)
    const knuckle = offset(offset(tool, axis, 20), open, sign * spread)
    const end = offset(knuckle, axis, 30)
    const normal = cross(open, axis)
    solid(hinge, knuckle, normal, 5, 8, silver)
    solid(knuckle, end, normal, 4, 8, blue)
    solid(offset(knuckle, open, -sign * 4), offset(end, open, -sign * 4), normal, 2, 6, black)
  }
  flush()
}
