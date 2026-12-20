# 海斗深度统计插件化架构与本地离线存档说明

本文档说明 `lol-stats` 中新增的两套独立能力：**本地永久战绩存档 / 离线模式** 与 **插件化深度统计引擎**。

## 1. 本地永久存档 & 离线查看（无需启动英雄联盟客户端）

- **突破 SGP 1000 局滚动窗口**：`MAX_DEPTH` 已提升至 `10,000`。在线同步按国服 SGP 最大 1000 局窗口增量合并进 SQLite（`%LOCALAPPDATA%\lol-stats\lol-stats.sqlite3`），历史老对局不会因新对局顶掉而丢失。
- **纯离线浏览**：新增三张增量表（不清空旧库、继续遵守 1 GiB 容量上限）：
  - `local_profiles`：记录本机及已查询角色信息，离线时直接读取。
  - `offline_static_cache`：缓存英雄列表与装备/海克斯静态元数据，离线自动回退。
  - `offline_asset_cache`：缓存 LCU 图标 Data URL，离线仍可显示英雄、装备和海克斯图标。
- **离线直开原生十人详情页**：`load_match_detail` 优先读取本地 `match_cache`，离线点击任意战绩横条或统计项均可直接打开 `lol-stats` 原生 `MatchOverviewPanel`。
- **一键导入海斗年度报告缓存**：在左下角 **设置 -> 本地战绩存档库** 中，自动扫描 `%LOCALAPPDATA%\AramHexAnnual\cache\sgp-cache-*.json` 并支持一键导入。

## 2. 插件化统计引擎（不牵一发而动全身）

所有深度统计均集中在 `src/statsPlugins/`，与 `App.vue`、`RecordView.vue`、`StatsPanel.vue` 解耦：

- `src/statsPlugins/types.ts`：统一插件协议（`StatsPluginDefinition` / `StatsPluginContext` / 声明式卡片块 `PluginBlock`）。
- `src/statsPlugins/shared/`：可复用规则（`hexMeta.ts`、`baseline.ts`、`matchUtils.ts`）。
- `src/statsPlugins/plugins/*.plugin.ts`：15 个完全独立的统计插件文件（1 个文件 = 1 项统计）。
- `src/statsPlugins/registry.ts`：唯一总注册表 + 本地开关/排序持久化。
- `src/statsPlugins/components/`：统一 `lol-stats` 风格渲染器，点击单局直达原生 `MatchOverviewPanel`，点击聚合项弹出内置原生 `GameRecordList` 抽屉。

### 如何修改或新增一个统计模块

1. **修改某项统计**（如改门槛、改文案、改排序）：直接打开对应的 `src/statsPlugins/plugins/<name>.plugin.ts` 修改即可，完全不影响其它模块。
2. **新增一个统计模块**：在 `src/statsPlugins/plugins/` 新建 `xxx.plugin.ts` 导出 `StatsPluginDefinition`，在 `src/statsPlugins/registry.ts` 的 `STATS_PLUGINS` 数组中加 1 行即可自动出现在界面和插件管理器中。
3. **隐藏或调整模块顺序**：无需改代码，在界面「深度统计 -> 插件管理」里直接勾选或上下移动。

## 3. 构建与测试环境要求

当前本机尚未安装 Node.js、Rust 及 Windows C++ 构建工具。安装后在 `lol-stats` 目录执行：

```pwsh
npm install
npm run verify      # 前端 vue-tsc + vite build + Rust cargo check & cargo test
npm run tauri dev   # 免打包热更新运行测试
npm run tauri build # 打包正式版 exe / NSIS 安装包
```
