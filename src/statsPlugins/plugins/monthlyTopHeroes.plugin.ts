import { championName } from "../../utils"
import type { ChampionSummaryItem, RecentGame } from "../../types"
import type { RankRow, StatsPluginDefinition } from "../types"
import { fmtMonthKey, fmtMonthLabel, pct, wrTone } from "../shared/matchUtils"

function buildTop5Rows(
  ms: RecentGame[],
  label: string,
  champions: Record<number, ChampionSummaryItem>,
): RankRow[] {
  const byHero = new Map<number, { games: number; wins: number; matches: RecentGame[] }>()
  for (const g of ms) {
    const cur = byHero.get(g.championId) || { games: 0, wins: 0, matches: [] }
    cur.games += 1
    cur.wins += g.win ? 1 : 0
    cur.matches.push(g)
    byHero.set(g.championId, cur)
  }
  const top5 = [...byHero.entries()]
    .sort((a, b) => b[1].games - a[1].games || b[1].wins - a[1].wins)
    .slice(0, 5)
  const maxGames = top5[0]?.[1].games || 1
  return top5.map(([hid, st], idx) => {
      const wr = st.wins / Math.max(1, st.games)
      const hName = championName(champions, hid)
      return {
        rank: idx + 1,
        championId: hid,
        title: hName,
        subtitle: `${st.games} 局 · 赢 ${st.wins} 负 ${st.games - st.wins}`,
        value: pct(wr),
        valueSub: `胜率`,
        barPct: Math.max(12, Math.round((st.games / maxGames) * 100)),
        tone: wrTone(wr),
        action: {
          drilldown: {
            title: `${label} · ${hName}（${st.games} 局）`,
            matches: st.matches,
          },
        },
      }
    })
}

export const monthlyTopHeroesPlugin: StatsPluginDefinition = {
  id: "hex.monthly-top-heroes",
  title: "总计与每月最常用 Top 5",
  description: "全部总计 + 按自然月切换最常用五位英雄，支持鼠标横向拖动月份条",
  category: "heroes",
  defaultEnabled: true,
  order: 20,
  compute(ctx) {
    if (!ctx.games.length) return null

    const byMonth = new Map<string, RecentGame[]>()
    for (const g of ctx.games) {
      const mk = fmtMonthKey(g.gameCreation)
      const arr = byMonth.get(mk) || []
      arr.push(g)
      byMonth.set(mk, arr)
    }

    const totalWins = ctx.games.reduce((s, g) => s + (g.win ? 1 : 0), 0)
    const tabs = [
      {
        key: "__all__",
        label: "全部总计",
        count: ctx.games.length,
        summary: `共 ${ctx.games.length} 局 · 胜率 ${pct(totalWins / ctx.games.length)}`,
        blocks: [
          {
            type: "rankList" as const,
            rows: buildTop5Rows(ctx.games, "全部总计", ctx.champions),
          },
        ],
      },
      ...[...byMonth.entries()]
        .sort((a, b) => {
          const [ya = 0, ma = 0] = a[0].split("-").map(Number)
          const [yb = 0, mb = 0] = b[0].split("-").map(Number)
          return yb - ya || mb - ma
        })
        .map(([mk, ms]) => {
          const w = ms.reduce((s, g) => s + (g.win ? 1 : 0), 0)
          const label = fmtMonthLabel(mk)
          return {
            key: mk,
            label,
            count: ms.length,
            summary: `${label} 共 ${ms.length} 局 · 胜率 ${pct(w / ms.length)}`,
            blocks: [
              {
                type: "rankList" as const,
                rows: buildTop5Rows(ms, label, ctx.champions),
              },
            ],
          }
        }),
    ]

    return {
      kicker: "出场最多的五位 · 总计与月度",
      headline: "这五位英雄几乎长在你手里",
      subtitle: "月份条支持按住左右拖动或滚轮滑动，点击任意英雄查看对局列表",
      blocks: [
        {
          type: "tabs",
          id: "monthly-top5",
          scrollable: true,
          defaultKey: "__all__",
          tabs,
        },
      ],
    }
  },
}
