# LeRobot.js 模拟插件

[English](README.md) | 中文

准备好 [Native 宿主](../../README.zh.md) 和 [NSH](../../../nsh/README.zh.md) 所需环境后，在 Fork 根目录运行。独立 npm 依赖只需安装一次。

```sh
npm --prefix apps/native/examples/dsh-plugin-lerobot ci --ignore-scripts --workspaces=false
pnpm run robot:lab
```

启动器会打开 NSH 窗口，连接本机临时端口。姿态保存在 `apps/native/.state/robot-lab/profiles/robot-sim/lerobot-simulation.json`。调节关节或选择预设，记录两个以上姿态后即可回放。点击缩略图恢复姿态，点击缩略图上的关闭按钮移除。最多保存 24 个姿态。当前姿态、回放位置和连接引用不持久化。退出启动器后释放会话。如需单独启动带插件的 Web 宿主，运行 `pnpm run robot:sim`，再用新版 NSH 应用连接该端口。两种入口使用不同的 Profile。

要在 Web 和 NSH 同时操作一个模拟器，打开启动器输出的工作台地址，按页面提示配对。选择“机械臂实验室 · 推荐”，可将关节读数、关节控制、示教时间轴和回放控制另存为组合。Web 布局与 NSH 的本地副本独立。运行 `pnpm run robot:lab --read-only` 可在两端只读查看模拟器。关闭实验室窗口会关闭该启动器拥有的临时宿主。如需关闭 NSH 后保持 Web 在线，请单独运行上面的 `robot:sim`。

## 双设备与独立客户端

运行 `pnpm run robot:lab --dual` 在一个宿主中启动两个独立模拟器。追加 `--plain` 可同时省略两个客户端的立体展示器。在“组合面板”里可插入另一设备的面板副本。第二台模拟器拥有独立的控制动作、修订、回放和姿态文件。独占控制权有效期为 30 秒，其他连接可继续观察。断线、主动释放或到期时释放控制权。采样资源保留最近 64 个样本及单调计时，合并 200 毫秒内的更新，旧样本可能被覆盖。

Web 宿主接受可重复的 `--renderer` 参数，指向受信、独立的浏览器模块。[示例展示器](../../../web-extensions/lerobot.mjs)适用于机械臂姿态及读数面板。在 Web 面板上手动选择立体姿态。浏览器按展示位置保存选择。展示器拥有当前页面的权限。

在已配对的工作区选用支持工具调用的模型，输入 `/compose 工作流 先伸展再抓取` 可发起一次 Agent 提案。该模式只向模型展示插件授权给工作流角色的固定预设模板。批准前逐项核对目标、参数和执行顺序。同组不同目标可并行操作。失败或撤权会阻止后续步骤，已经完成的写入保留。重试前先核对当前状态。中断后不会自动恢复执行。

## 接入方式

本机操作者可以用可重复的 `--extension` 参数加载受信模块。模块的 `createExtension` 返回插件、声明对象和各客户端可见的对象集合。宿主按对象身份授权。NSH 和交互工作台可读写，预览只读，规划连接只能发现视图声明。观察 `plugin.lerobot.arm`，使用当前 revision 调用 `plugin.lerobot.control`。可通过 describe 获取动作允许的字段。多份会话可观察同一模拟器。只有发起连接能停止回放。断开该连接、撤回授权或卸载 Fiber 都会取消回放。启动返回操作 ID。快照中的 `operation` 提供进度，`sequence` 标识采样，`revision` 检查写入冲突。重连不重放写操作。

[LeRobot.js Node 包](https://www.npmjs.com/package/@lerobot/node/v/0.3.0) 提供 SO-100 关节映射、直接遥操作控制器和单个寄存器读取。内存总线只接受模拟位置读取和目标位置写入。无需实体设备、串口枚举、摄像头、模型或 Python 环境。读取失败的样本无效，SDK 批量读取可能用中间值替代失败读数。关节范围和尺寸只用于演示，不能用于控制实体设备。保存的关键帧不符合 LeRobot 训练数据集格式。

## 验证

运行 `pnpm run test:robot:dual` 验证嵌套编辑器，运行 `pnpm run test:workflow` 用模拟模型验证 Agent 审批链路。运行 `pnpm run test:robot` 验证内存总线和语义宿主。在 macOS 上运行 `pnpm run test:robot:macos` 验证隔离的 AppKit 控件。将 NSH_EVIDENCE 设为目录路径即可在各检查点保存模拟器截图。
