# 复测记录

[English](README.md) | 中文

本地审查比较 native-ui 分支和同版本上游，版本详见 [upstream.json](upstream.json)。Tavern 使用相邻检出目录中的 paper/main.typ，基础源码树标识见 [baseline.json](baseline.json)。应用源码包含未跟踪文件。复现需要完整工作树、已装依赖的相邻 UI 源码和已构建的 Typert 产物。使用隔离工作区，不需要用户 Profile 或模型。

## 在 Fork 根目录执行

```sh
node docs/semantic/evidence/inventory.mjs
node --import tsx/esm docs/semantic/evidence/probe.mjs
node --import tsx/esm docs/semantic/evidence/interop.mjs
node --import tsx/esm docs/semantic/evidence/roots.mjs
bash ../cordis-survey/cordis-ui-native/audit/semantic/verify.sh "$PWD"
for suite in composer selection nested studio board records semantic workspace native
do
  pnpm run "test:$suite" || exit 1
done
pnpm native --build
pnpm run verify-application-entrypoints
```

第一条命令用 TypeScript 语法树检查直接导入、动态导入表达式、桥接消费方的 source 调用及 HTML 模块脚本。[modules.json](modules.json)保存行号和文件摘要，不解析运行时拼接的路径。第二条命令生成 [observed.json](observed.json) 的观测结果。第三条启动独立客户端。第四条在独立进程临时观察 Context.root 赋值，执行后恢复原型。根 Fiber 的 dispose 触发重启，不能用 uid 为 null 判断根清理，因此检查 effect 清理标记。第五条把详细结果写入临时目录。[upstream.json](upstream.json)保留统计和分包测试数，不含凭据文件与业务正文。

## 负对照

```sh
CORDIS_NATIVE_ROOT="$(mktemp -d)/absent" node --import tsx/esm --input-type=module -e "await import('./apps/native/main.mjs')"
```

当前快照预期报 ERR_MODULE_NOT_FOUND。首次缺失路径是 server/dsh/adapters.ts，并行导入顺序不属于契约。同一工作树的应用入口检查通过。

## 范围限制

上游分三组覆盖 47 个包。28 个跳过项均来自上游 Cordis 目录契约测试。九组 Native 回归及构建通过。Node 26.10.0 低于声明的 Node 26 最低版本。本次审查没有发起真实模型轮次、安装插件、修改用户数据或对外发布。
