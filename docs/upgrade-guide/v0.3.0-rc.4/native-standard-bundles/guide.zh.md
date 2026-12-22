---
kind: upgrade-guide
description: "Native 插件的启用状态从 native-kits.json 迁入 DSH Profile 的组合包列表。"
---

# 将 Native 插件迁入 DSH Profile

[English](guide.md) | 中文

## 变更

旧版 Native 包携带空补丁，依靠 native-kits.json 的 enabled 字段启用。新版包包含真实 Cordis 条目，启用状态由 DSH Profile 的 package.json 管理。旧 Profile 可继续运行已保存的插件，修改包前需要迁移。

## 迁移

1. 停止旧宿主，备份含 native-kits.json 和 native-kits 的整个 Profile 目录。
2. 在 Fork 根目录运行 `pnpm native:kit migrate OLD --profile NEW`，将 OLD 替换为旧名称，NEW 替换为全新名称。两个 Profile 使用相同的 DSH_NATIVE_HOME。迁移只复制当前插件及授权，不复制模型设置、用户布局、业务数据和历史版本。
3. 检查 `pnpm native:kit list --profile NEW` 和新 package.json 中的 `dsh.profile.bundles`。运行 `pnpm native --profile NEW --manage` 进行在线管理。使用项目启动脚本启用 HMR。
4. 如需回退，停止新宿主，重新选择 OLD。旧版独立归档需从源码重新打包，才能安装到新 Profile。
