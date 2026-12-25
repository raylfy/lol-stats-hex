import type { PluginUserConfigItem, StatsPluginDefinition } from "./types"
import { versionOverviewPlugin } from "./plugins/versionOverview.plugin"
import { monthlyTopHeroesPlugin } from "./plugins/monthlyTopHeroes.plugin"
import { aceHeroesPlugin } from "./plugins/aceHeroes.plugin"
import { unluckyHeroesPlugin } from "./plugins/unluckyHeroes.plugin"
import { roleBuildsPlugin } from "./plugins/roleBuilds.plugin"
import { carryAndLeechPlugin } from "./plugins/carryAndLeech.plugin"
import { offMetaPlugin } from "./plugins/offMeta.plugin"
import { habitsAndPenPlugin } from "./plugins/habitsAndPen.plugin"
import { augmentPacePlugin } from "./plugins/augmentPace.plugin"
import { augmentVsBaselinePlugin } from "./plugins/augmentVsBaseline.plugin"
import { retiredAugmentsPlugin } from "./plugins/retiredAugments.plugin"
import { premadeSquadPlugin } from "./plugins/premadeSquad.plugin"
import { friendHeroOutperformPlugin } from "./plugins/friendHeroOutperform.plugin"
import { squadFunBoardsPlugin } from "./plugins/squadFunBoards.plugin"
import { rivalsAndMatesPlugin } from "./plugins/rivalsAndMates.plugin"
import { extremesAndRecordsPlugin } from "./plugins/extremesAndRecords.plugin"

/**
 * 统计插件总注册表。
 *
 * 新增 / 删除 / 修改任意一项统计，只需增删改 `plugins/*.plugin.ts` 并调整此列表，
 * 无需修改 App.vue、RecordView.vue 或 Rust 后端，做到真正的模块化不牵一发而动全身。
 */
export const STATS_PLUGINS: readonly StatsPluginDefinition[] = [
  versionOverviewPlugin,
  monthlyTopHeroesPlugin,
  aceHeroesPlugin,
  unluckyHeroesPlugin,
  roleBuildsPlugin,
  carryAndLeechPlugin,
  offMetaPlugin,
  habitsAndPenPlugin,
  augmentPacePlugin,
  augmentVsBaselinePlugin,
  retiredAugmentsPlugin,
  premadeSquadPlugin,
  friendHeroOutperformPlugin,
  squadFunBoardsPlugin,
  rivalsAndMatesPlugin,
  extremesAndRecordsPlugin,
]

const PLUGIN_CONFIG_STORAGE_KEY = "lol-stats.hex-plugins.config.v1"
const MANUAL_FRIENDS_STORAGE_KEY = "lol-stats.hex-plugins.manual-friends.v1"

export function loadPluginUserConfig(): PluginUserConfigItem[] {
  const defaults = STATS_PLUGINS.map((p) => ({
    id: p.id,
    enabled: p.defaultEnabled,
    order: p.order,
  }))
  try {
    const raw = localStorage.getItem(PLUGIN_CONFIG_STORAGE_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return defaults
    const byId = new Map<string, PluginUserConfigItem>()
    for (const item of parsed) {
      if (item && typeof item.id === "string") {
        byId.set(item.id, {
          id: item.id,
          enabled: typeof item.enabled === "boolean" ? item.enabled : true,
          order: typeof item.order === "number" ? item.order : 999,
        })
      }
    }
    return defaults
      .map((d) => byId.get(d.id) || d)
      .sort((a, b) => a.order - b.order)
  } catch {
    return defaults
  }
}

export function savePluginUserConfig(items: PluginUserConfigItem[]) {
  try {
    localStorage.setItem(PLUGIN_CONFIG_STORAGE_KEY, JSON.stringify(items))
  } catch {
    // 忽略本地存储空间不足
  }
}

export function loadManualFriendsRaw(): string {
  try {
    return localStorage.getItem(MANUAL_FRIENDS_STORAGE_KEY) || ""
  } catch {
    return ""
  }
}

export function saveManualFriendsRaw(raw: string) {
  try {
    localStorage.setItem(MANUAL_FRIENDS_STORAGE_KEY, raw)
  } catch {
    // 忽略本地存储异常
  }
}
