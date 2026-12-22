# 独立 Native 插件

[English](README.md) | 中文

## 在仓库外创建项目

准备好 [Native 宿主](../README.zh.md) 后，在 Fork 根目录执行以下命令。请选择尚不存在的项目目录。生成的计数器不依赖 Fork 源码路径。信任它之前，先检查生成的文件。

```sh
pnpm run native:kit init /tmp/dsh-kit-count
pnpm run native:kit check /tmp/dsh-kit-count
pnpm run native:kit pack /tmp/dsh-kit-count
pnpm run native:kit inspect /tmp/dsh-kit-count/dsh-kit-count-1.0.0.tgz
pnpm run native:kit install /tmp/dsh-kit-count/dsh-kit-count-1.0.0.tgz --trust-local --profile workshop
pnpm run native:kit enable dsh-kit-count --grant studio.read,studio.write,nsh.read,nsh.write,web --profile workshop
NATIVE_PORT=5180 pnpm native --profile workshop --manage
```

打开 `http://localhost:5180/semantic/studio/` 并根据页面提示配对。找到工作计数器，可手动选择大号读数。将 NSH 连接到同一端口。两端根据标量参数自动生成增加计数的表单。在一端操作，另一端会收到新读数。

仅由可信的本机操作者使用 `--manage`。宿主会生成独立的本机包管理凭据。浏览器、桌面、工作区和 Agent 凭据均无权安装包。若 Profile 已停止，把 `--port 5180` 换为 `--profile workshop`，可选用 `--home DIR` 指定目录。Profile 操作会启动应用并运行已经启用的代码。inspect 只读取归档，不启动应用。

```sh
pnpm run native:kit list --port 5180
pnpm run native:kit grant dsh-kit-count --grant studio.read,nsh.read --port 5180
pnpm run native:kit disable dsh-kit-count --port 5180
pnpm run native:kit enable dsh-kit-count --port 5180
```

修改插件代码，将项目版本升至 1.1.0 后重新打包。升级默认保留原授权，操作者也可以明确替换授权清单。回退只保留两个版本均已获准的权限，仅保留一个前版。先停用依赖该包的插件。卸载会移除受管包文件，业务数据需单独备份。

```sh
pnpm run native:kit pack /tmp/dsh-kit-count
pnpm run native:kit upgrade /tmp/dsh-kit-count/dsh-kit-count-1.1.0.tgz --trust-local --port 5180
pnpm run native:kit rollback dsh-kit-count --port 5180
pnpm run native:kit remove dsh-kit-count --port 5180
```

## 包契约

归档包含 package.json、自动生成的 cordis.patch.yml、Loader 入口 entry.mjs 和声明的模块。指定以 `dsh-kit-` 开头的包名、语义版本、简介、ESM 类型、兼容的 `engines.dsh` 范围，并将 `dsh.native.api` 设为 1。按需声明各入口。发布前把依赖打入独立模块。本机安装器不接受依赖脚本或远程注册表地址。压缩文件与解压后的 tar 都不得超过 16 MiB。

| dsh.native 下的字段 | 含义 |
| --- | --- |
| host | `host.mjs` 导出 createExtension。函数接收 publishSemantic、ControlLease、OperationSlot、SampleSeries，返回 Cordis 插件、确切的声明对象及客户端清单。参见[生成器](scaffold.mjs)。 |
| web | `web.mjs` 默认导出具有 id、title、trait、kind 和 render 的展示器。Web 用户按位置选择兼容实现。 |
| nsh | `renderer.nshpkg` 是已签名的 [NSH 展示扩展](../../nsh/README.zh.md)。 |
| workspace | 标题和最多十二个互异的第一版仪表面板，每项含 source 和 view 标识。两端可各自复制这份推荐组合。 |
| requires | 将依赖包名映射到兼容版本范围。先启用符合要求的提供者。 |
| permissions | 可申请的权限上限。本机操作者指定子集。用 `--grant none` 全部撤回。 |

分别授予 studio.read、studio.write、nsh.read 和 nsh.write。写入需同时授予对应的读取权限。只读预览和规划元数据分别需要 preview 和 planner。工作流模板需要 workflow 及用户逐次批准。Web 展示器需要 web。桌面打包需要 nsh.renderer 和另外提供的受信根公钥。客户端扩展共享客户端权限，宿主插件拥有进程权限。只安装审查过的代码。接收别人提供的包时，优先使用通过可信渠道获得的 `--sha256 DIGEST`。仅凭本机计算的摘要无法确认包的提供者。

## 打包模拟器和桌面应用

准备好 [LeRobot.js](../examples/dsh-plugin-lerobot/README.zh.md) 后，执行 `pnpm run robot:pack NEW_DIRECTORY` 生成模拟业务、Web 展示器和观察台组合三个包。可追加已签名的展示包路径，同时生成 NSH 扩展包。模拟业务包不包含串口传输实现。安装并启用所需包后，使用 Cargo 和 NSH 0.10.1 执行 `pnpm run native:kit build-nsh --profile workshop --root ROOT.pub --out NEW_DIRECTORY`。构建时检查签名和宿主兼容性。重启并使用新客户端才能生效。构建选择不会修改已经安装的应用，也不会清空更新器已有的本机包。

## 生命周期与限制

DSH Profile 在 `package.json` 的 `dsh.profile.bundles` 保存启用选择。官方 Loader 装入生成的条目，Cordis 接管激活、清理和包间依赖。Native 宿主提供 nativeKits 服务，缺少该服务的上游宿主无法激活这些条目。使用本机命令安装时默认停用。通过官方管理器直接安装的包初始没有客户端授权，用 grant 单独授权。即使没有客户端授权，已经启用的宿主代码仍然拥有宿主进程权限。

运行 `pnpm native:kit bundles --port 5180` 查看官方管理器的清单，运行 `pnpm native:kit search counter --port 5180` 搜索第一个已配置的市场索引。搜索可能访问该来源。命令使用专用 Semantic 会话，普通客户端无法发现管理动作。兼容命令 list 显示 Native 授权和已激活的贡献。在线管理使用 DSH HMR，启动脚本已提供所需的 Node 参数 `--expose-internals`。

第二版 native-kits.json 保存归档摘要、授权和一个历史版本。Native 仍负责协调离线归档的替换和失败恢复。操作中断后，在宿主停止时运行 `pnpm native:kit list --profile workshop` 恢复。激活失败时尝试还原原版本，无法撤销任意插件副作用、业务迁移和内存状态丢失。旧 Profile 请参考[升级指南](../../../docs/upgrade-guide/v0.3.0-rc.4/native-standard-bundles/guide.zh.md)。

运行 `pnpm run test:kits` 验证生命周期与隔离。本轮支持可信本机包，尚未提供公共分发、自动获取依赖、沙箱及远程桌面更新。
