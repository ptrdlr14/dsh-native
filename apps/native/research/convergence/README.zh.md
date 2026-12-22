# 组合收敛试验

[English](README.md) | 中文

在已构建的 Fork 根目录运行。使用现有示例的离线打包流程和临时 Profile。每个宿主独占自己的 Cordis 根，前一个宿主关闭后再启动后一个。无需模型凭据或设备。

```sh
node --expose-internals --import tsx/esm apps/native/research/convergence/audit.mjs
```

可追加一个不存在的文件路径以保存 JSON。查看[迁移前的观测](observed.json)及[架构审查](../../../../docs/semantic/audit/09-composition-convergence.zh.md)。

运行 `pnpm run test:convergence` 可同时执行[契约检查](contracts.mjs)和当前回归断言。[首轮迁移后的观测](after-u7.json)中，`identity` 仍检查旧版方案，`consistency.during` 保留无共同版本时的对照，`guardedRejected` 是启用版本检查后的结果。客户端行为见[迁移说明](../../../../docs/semantic/migration/unified.zh.md)。

[驱动](audit.mjs)比较已安装的配送组合与受控的同方案分步读取，获取两件商品、两种速度和两种保价选项共八组实测输入输出。该比较只在只读样例中重复查询。[转换实验](projection.mjs)把选择、详情、字段投影、手填项、四个方法、三项换算和显示合成一张图。回放把每个方法当作已录制的输入输出对，参数必须完全一致。枚举四个方法的 24 种声明顺序及正反两种边顺序，检查结果、详情、每步输入和无选择时的阻塞。回放不会调用服务。

其余探针用可变记录和抛错的求值器测试隔离，用可控返回数据测试跨版本与取整边界，用屏障扣留响应观察取消及突发请求。混合保存测试分别在提供者在线、缺席和重装时检查同一布局。数值、计数及失败表现是本次测量，脚本不会把已知缺陷固定成必须保留的产品行为。未验证任意异步调度或真实业务一致性。
