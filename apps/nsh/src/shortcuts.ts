// Optional local launch hints. A hint never grants access or invokes a command.
export const shortcuts = [
  {
    intent: 'robot',
    title: '机械臂实验室',
    resource: 'plugin.lerobot.arm',
    hint: '当前宿主未启用机械臂模拟器。请在仓库根目录运行 pnpm run robot:lab。',
  },
]
