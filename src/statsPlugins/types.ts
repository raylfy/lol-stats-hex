import type {
  ChampionSummaryItem,
  GameAssetBundle,
  GameAssetEntry,
  RecentGame,
} from "../types"
import type { HexBaselineData } from "./shared/baseline"

export type HexVersionFilter = "all" | "1.0" | "2.0" | "3.0" | "4.0"

export type StatsPluginCategory =
  | "overview"
  | "heroes"
  | "builds"
  | "hex"
  | "squad"
  | "fun"

export interface DrilldownHeroRow {
  championId: number
  games: number
  wins: number
  matches: RecentGame[]
}

export interface DrilldownRequest {
  title: string
  subtitle?: string
  matches?: RecentGame[]
  /** 好友最爱前 10 英雄视图：点击其中任意英雄再展开该英雄对局列表 */
  friendTopHeroes?: {
    friendName: string
    totalGames: number
    wins: number
    heroes: DrilldownHeroRow[]
  }
}

export interface StatsPluginContext {
  /** 当前版本筛选后的全部有效对局（已排除重开与挂机早投） */
  games: RecentGame[]
  /** 全版本（忽略版本切换）有效对局，供「回不去的海克斯」「版本足迹」使用 */
  allGames: RecentGame[]
  versionFilter: HexVersionFilter
  ownerPuuid: string
  ownerLabel: string
  champions: Record<number, ChampionSummaryItem>
  gameAssets: GameAssetBundle
  itemMap: Record<number, GameAssetEntry>
  augmentMap: Record<number, GameAssetEntry>
  spellMap: Record<number, GameAssetEntry>
  baseline: HexBaselineData
  /** 用户手动填写的开黑好友列表（仅统计手动输入的人） */
  manualFriends: string[]
  /** 「平均伤转」勾选的英雄定位列表（6大分类） */
  avgConversionRoles: string[]
  /** 直接打开 lol-stats 原生详细战绩页（MatchOverviewPanel） */
  openMatch: (game: RecentGame) => void
  /** 打开聚合对局抽屉（内部使用 lol-stats 原生 GameRecordList，点击任意局进入 MatchOverviewPanel） */
  openDrilldown: (request: DrilldownRequest) => void
  /** 切换海斗版本过滤（供「版本足迹」卡片点击切换） */
  setVersionFilter: (version: HexVersionFilter) => void
}

export type Tone = "default" | "accent" | "green" | "red" | "amber" | "purple" | "blue"

export interface BlockAction {
  /** 单局直接打开原生 MatchOverviewPanel */
  match?: RecentGame
  /** 多局/聚合打开原生 GameRecordList 抽屉 */
  drilldown?: DrilldownRequest
  /** 切换版本过滤 */
  setVersion?: HexVersionFilter
}

export interface MetricItem {
  label: string
  value: string
  sub?: string
  tone?: Tone
  badge?: string
  active?: boolean
  championId?: number
  itemId?: number
  spellId?: number
  augmentId?: number
  /** 为 true 时在该指标卡上展示「勾选英雄定位」二级菜单 */
  roleFilterMenu?: boolean
  action?: BlockAction
}

export interface RankRow {
  rank?: number | string
  championId?: number
  itemId?: number
  augmentId?: number
  title: string
  subtitle?: string
  value: string
  valueSub?: string
  tone?: Tone
  badge?: string
  badgeTone?: Tone
  /** 0..100 进度条视觉宽度 */
  barPct?: number
  extraItemIds?: number[]
  extraAugmentIds?: number[]
  action?: BlockAction
}

export interface HistogramBar {
  key: string
  label: string
  value: number
  /** 柱子高度百分比 0..100 */
  heightPct: number
  displayValue: string
  subLabel?: string
  itemId?: number
  tone?: Tone
  action?: BlockAction
}

export interface LeaderboardSection {
  id: string
  title: string
  joke?: string
  fullWidth?: boolean
  rows: {
    rank: number
    name: string
    value: string
    sub?: string
    championId?: number
    itemId?: number
    barPct?: number
    tone?: Tone
    action?: BlockAction
  }[]
  emptyText?: string
}

export type PluginBlock =
  | {
      type: "metrics"
      columns?: 2 | 3 | 4 | 5
      items: MetricItem[]
    }
  | {
      type: "rankList"
      title?: string
      subtitle?: string
      rows: RankRow[]
      emptyText?: string
    }
  | {
      type: "histogram"
      title?: string
      subtitle?: string
      referenceLinePct?: number
      referenceLabel?: string
      bars: HistogramBar[]
      emptyText?: string
    }
  | {
      type: "tabs"
      id: string
      scrollable?: boolean
      defaultKey?: string
      tabs: {
        key: string
        label: string
        count?: number
        summary?: string
        blocks: PluginBlock[]
      }[]
    }
  | {
      type: "dualColumns"
      left: {
        title: string
        subtitle?: string
        tone?: Tone
        championId?: number
        itemId?: number
        blocks: PluginBlock[]
      }
      right: {
        title: string
        subtitle?: string
        tone?: Tone
        championId?: number
        itemId?: number
        blocks: PluginBlock[]
      }
    }
  | {
      type: "leaderboards"
      columns?: 1 | 2
      boards: LeaderboardSection[]
    }
  | {
      type: "heroTiles"
      title?: string
      subtitle?: string
      columns?: 3 | 5
      tiles: {
        championId: number
        title: string
        value: string
        sub?: string
        tone?: Tone
        action?: BlockAction
      }[]
      emptyText?: string
    }
  | {
      type: "itemPairGrid"
      title?: string
      items: {
        label: string
        itemIds: number[]
        title: string
        value: string
        sub?: string
        tone?: Tone
        action?: BlockAction
      }[]
      emptyText?: string
    }
  | {
      type: "sideVs"
      joke: string
      blue: MetricItem
      red: MetricItem
    }
  | {
      type: "notice"
      text: string
      tone?: Tone
    }

export interface StatsPluginRenderData {
  kicker?: string
  headline?: string
  subtitle?: string
  footerNote?: string
  blocks: PluginBlock[]
}

export interface StatsPluginDefinition {
  id: string
  title: string
  description: string
  category: StatsPluginCategory
  /** 归属页签：默认 "deep"（深度统计），"squad" 归入独立「开黑统计」页签 */
  tabGroup?: "deep" | "squad"
  defaultEnabled: boolean
  order: number
  /** 为 true 时即使总宽充裕也占满整行 */
  fullWidth?: boolean
  compute: (ctx: StatsPluginContext) => StatsPluginRenderData | null
}

export interface PluginUserConfigItem {
  id: string
  enabled: boolean
  order: number
}
