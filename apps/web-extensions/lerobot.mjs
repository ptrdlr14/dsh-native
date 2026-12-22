// Independent read-only Web renderer. Coordinates are schematic, never motor targets.
export default {
  id: 'arm.projection',
  title: '立体姿态',
  trait: 'robot.pose.v1',
  kind: 'measurements',
  render(root, { values }) {
    if (values.length !== 6 || !values.every(Number.isFinite)) throw Error('pose')
    const [pan, shoulder, elbow, wrist, roll] = values.map(v => (v * Math.PI) / 180)
    const canvas = document.createElement('canvas')
    canvas.width = 1120
    canvas.height = 632
    canvas.style.cssText = 'width:100%;border-radius:12px;background:#f5f8fd;display:block'
    canvas.setAttribute('aria-label', '模拟机械臂 · 夹爪 ' + values[5] + '%')
    const ctx = canvas.getContext('2d')
    ctx.scale(2, 2)
    const offset = (a, b, length) => a.map((v, i) => v + b[i] * length)
    const axis = angle => [
      Math.cos(pan) * Math.cos(angle),
      Math.sin(pan) * Math.cos(angle),
      Math.sin(angle),
    ]
    const direction = shoulder + elbow + wrist
    const normal = axis(direction + Math.PI / 2)
    const side = [-Math.sin(pan), Math.cos(pan), 0]
    const open = offset(
      normal.map(v => v * Math.cos(roll)),
      side,
      Math.sin(roll),
    )
    const base = [0, 0, 58],
      bend = offset(base, axis(shoulder), 135),
      tip = offset(bend, axis(shoulder + elbow), 125)
    const tool = offset(tip, axis(direction), 66),
      end = offset(tool, axis(direction), 52)
    const project = ([x, y, z]) => [0.82 * x - 0.57 * y, 0.29 * x + 0.41 * y - 0.87 * z]
    const points = [[0, 0, 0], base, bend, tip, tool, end].map(project)
    const range = i => [Math.min(...points.map(p => p[i])), Math.max(...points.map(p => p[i]))]
    const [left, right] = range(0),
      [top, bottom] = range(1)
    const scale = Math.min(1.18, 464 / (right - left || 1), 222 / (bottom - top || 1))
    const to = p => {
      const [x, y] = project(p)
      return [280 + scale * (x - (left + right) / 2), 158 + scale * (y - (top + bottom) / 2)]
    }
    const line = (a, b, w, color) => {
      ctx.beginPath()
      ctx.moveTo(...to(a))
      ctx.lineTo(...to(b))
      ctx.strokeStyle = color
      ctx.lineWidth = w
      ctx.lineCap = 'round'
      ctx.stroke()
    }
    const joint = (p, r, color) => {
      ctx.beginPath()
      ctx.arc(...to(p), r, 0, Math.PI * 2)
      ctx.fillStyle = color
      ctx.fill()
    }
    for (let i = -800; i <= 800; i += 40) {
      line([i, -800, 0], [i, 800, 0], 0.7, '#dce5f5')
      line([-800, i, 0], [800, i, 0], 0.7, '#dce5f5')
    }
    const origin = [0, 0, 0]
    joint(origin, 24, '#243d70')
    for (const [a, b] of [
      [origin, base],
      [base, bend],
      [bend, tip],
      [tip, tool],
    ]) {
      line(a, b, 23, '#254f9b')
      line(a, b, 17, '#5388eb')
      joint(a, 14, '#253856')
      joint(a, 8, '#8198bd')
      joint(a, 4, '#eaf0fa')
    }
    const spread = 5 + values[5] * 0.26
    for (const side of [-1, 1]) {
      const pivot = offset(tool, open, spread * side)
      line(tool, pivot, 9, '#26487a')
      line(pivot, offset(end, open, side * spread), 7, '#263d5c')
    }
    joint(tool, 10, '#4a80e3')
    const label = document.createElement('small')
    label.textContent =
      '模拟姿态   ·   夹爪 ' + values[5] + '%   ·   示意坐标 ' + end.map(Math.round).join(' / ')
    root.append(canvas, label)
  },
}
