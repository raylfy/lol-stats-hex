import type { RecentGame } from "../../types"
import type { HistogramBar, StatsPluginDefinition } from "../types"
import { pct } from "../shared/matchUtils"

const BUCKETS = ["0", "1", "2", "3", "4", "5+"] as const

export const augmentPacePlugin: StatsPluginDefinition = {
  id: "hex.augment-pace",
  title: "海克斯节奏（独立直方图）",
  description: "统计拿到几个海克斯时赢下比赛的分布直方图",
  category: "hex",
  defaultEnabled: true,
  order: 90,
  compute(ctx) {
    if (!ctx.games.length) return null

    const winBuckets = new Map<string, RecentGame[]>()
    const allBuckets = new Map<string, RecentGame[]>()
    for (const k of BUCKETS) {
      winBuckets.set(k, [])
      allBuckets.set(k, [])
    }

    for (const g of ctx.games) {
      const cnt = (g.augmentIds || []).filter((a) => a > 0).length
      const k = cnt >= 5 ? "5+" : String(cnt)
      allBuckets.get(k)?.push(g)
      if (g.win) winBuckets.get(k)?.push(g)
    }

    const totalWins = BUCKETS.reduce((s, k) => s + (winBuckets.get(k)?.length || 0), 0)
    const maxWins = Math.max(1, ...BUCKETS.map((k) => winBuckets.get(k)?.length || 0))
    let peakKey = "4"
    let peakCount = -1
    const bars: HistogramBar[] = BUCKETS.map((k) => {
      const ws = winBuckets.get(k) || []
      const alls = allBuckets.get(k) || []
      if (ws.length > peakCount) {
        peakCount = ws.length
        peakKey = k
      }
      const wr = alls.length ? ws.length / alls.length : 0
      return {
        key: k,
        label: `${k} 个`,
        value: ws.length,
        heightPct: ws.length ? Math.max(8, Math.round((ws.length / maxWins) * 100)) : 4,
        displayValue: `${ws.length}胜`,
        subLabel: alls.length ? `胜率${pct(wr, 0)}` : "0局",
        tone: totalWins > 0 && ws.length === maxWins ? "purple" : "accent",
        action: ws.length
          ? {
              drilldown: {
                title: `拿到 ${k} 个海克斯赢下的对局（${ws.length} 胜 / 共 ${alls.length} 局）`,
                matches: ws,
              },
            }
          : undefined,
      }
    })

    return {
      kicker: "海克斯节奏 · 独立直方图",
      headline:
        totalWins > 0
          ? `通常拿到 ${peakKey} 个海克斯，你就能收下比赛`
          : "当前筛选下暂无胜局，等待你拿下首胜",
      subtitle: "横坐标为本局结束时拿到的海克斯数量，柱高代表赢局数（点击任意柱子看对应胜局）",
      blocks: [
        {
          type: "histogram",
          bars,
        },
      ],
    }
  },
}
