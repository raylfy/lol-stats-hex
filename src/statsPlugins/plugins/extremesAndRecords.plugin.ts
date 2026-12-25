import { championName } from "../../utils"
import type { RecentGame } from "../../types"
import type { MetricItem, RankRow, StatsPluginDefinition } from "../types"
import { fmtDateKey, fmtDuration, fmtShortDateTime, pct } from "../shared/matchUtils"

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]

export const extremesAndRecordsPlugin: StatsPluginDefinition = {
  id: "hex.extremes-and-records",
  title: "疯狂一天 · 四场极限对局与个人纪录",
  description: "玩得最多的一天 + 艰难取胜 / 白忙活 / 借过一下 / 没让大人尽兴真是抱歉啊 + 单局最高击杀/伤害/承伤/治疗",
  category: "overview",
  defaultEnabled: true,
  order: 150,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    const byDay = new Map<string, RecentGame[]>()
    for (const g of ctx.games) {
      const dk = fmtDateKey(g.gameCreation)
      const arr = byDay.get(dk) || []
      arr.push(g)
      byDay.set(dk, arr)
    }
    const busiestEntry = [...byDay.entries()].sort((a, b) => b[1].length - a[1].length)[0]
    const busiestDate = busiestEntry?.[0] || ""
    const busiestGames = busiestEntry?.[1] || []
    const busiestWins = busiestGames.reduce((s, g) => s + (g.win ? 1 : 0), 0)
    const busiestHours = (
      busiestGames.reduce((s, g) => s + g.gameDuration, 0) / 3600
    ).toFixed(1)
    const busiestWeekday = busiestDate
      ? (() => {
          const [y = 0, m = 1, d = 1] = busiestDate.split("-").map(Number)
          return WEEKDAYS[new Date(y, m - 1, d).getDay()] || ""
        })()
      : ""

    const wins = ctx.games.filter((g) => g.win)
    const losses = ctx.games.filter((g) => !g.win)
    const longestWin = wins.length
      ? wins.reduce((best, cur) => (cur.gameDuration > best.gameDuration ? cur : best))
      : null
    const longestLoss = losses.length
      ? losses.reduce((best, cur) => (cur.gameDuration > best.gameDuration ? cur : best))
      : null
    const fastestWin = wins.length
      ? wins.reduce((best, cur) => (cur.gameDuration < best.gameDuration ? cur : best))
      : null
    const fastestLoss = losses.length
      ? losses.reduce((best, cur) => (cur.gameDuration < best.gameDuration ? cur : best))
      : null

    // 四场极限对局（不写括号副标！）
    const extremeRows: RankRow[] = [
      { label: "艰难取胜", badgeTone: "green" as const, game: longestWin },
      { label: "白忙活", badgeTone: "red" as const, game: longestLoss },
      { label: "借过一下", badgeTone: "blue" as const, game: fastestWin },
      { label: "没让大人尽兴真是抱歉啊", badgeTone: "amber" as const, game: fastestLoss },
    ]
      .filter((x): x is { label: string; badgeTone: "green" | "red" | "blue" | "amber"; game: RecentGame } => Boolean(x.game))
      .map((item) => {
        const g = item.game
        return {
          championId: g.championId,
          title: item.label,
          subtitle: `${championName(ctx.champions, g.championId)} · ${g.kills}/${g.deaths}/${g.assists} · ${fmtShortDateTime(g.gameCreation)}`,
          value: fmtDuration(g.gameDuration),
          valueSub: "点看详情 ›",
          tone: item.badgeTone,
          badge: item.label,
          badgeTone: item.badgeTone,
          extraAugmentIds: (g.augmentIds || []).filter((id) => id > 0).slice(0, 4),
          extraItemIds: g.itemIds.slice(0, 6).filter((id) => id > 0),
          action: { match: g },
        }
      })

    const topKill = ctx.games.reduce((best, cur) => (cur.kills > best.kills ? cur : best))
    const topDmg = ctx.games.reduce((best, cur) =>
      cur.damageToChampions > best.damageToChampions ? cur : best,
    )
    const topTkn = ctx.games.reduce((best, cur) =>
      cur.totalDamageTaken > best.totalDamageTaken ? cur : best,
    )
    const topHeal = ctx.games.reduce((best, cur) =>
      cur.totalHeal > best.totalHeal ? cur : best,
    )

    const recordItems: MetricItem[] = [
      {
        label: "单局最高击杀",
        value: `${topKill.kills} 杀`,
        sub: `${championName(ctx.champions, topKill.championId)} · ${topKill.kills}/${topKill.deaths}/${topKill.assists} · ${fmtShortDateTime(topKill.gameCreation)}`,
        championId: topKill.championId,
        tone: "amber",
        action: { match: topKill },
      },
      {
        label: "单局最高伤害",
        value: topDmg.damageToChampions.toLocaleString(),
        sub: `${championName(ctx.champions, topDmg.championId)} · ${fmtShortDateTime(topDmg.gameCreation)}`,
        championId: topDmg.championId,
        tone: "red",
        action: { match: topDmg },
      },
      {
        label: "单局最高承伤",
        value: topTkn.totalDamageTaken.toLocaleString(),
        sub: `${championName(ctx.champions, topTkn.championId)} · ${fmtShortDateTime(topTkn.gameCreation)}`,
        championId: topTkn.championId,
        tone: "blue",
        action: { match: topTkn },
      },
      {
        label: "单局最高治疗",
        value: topHeal.totalHeal.toLocaleString(),
        sub: `${championName(ctx.champions, topHeal.championId)} · ${fmtShortDateTime(topHeal.gameCreation)}`,
        championId: topHeal.championId,
        tone: "green",
        action: { match: topHeal },
      },
    ]

    return {
      kicker: "疯狂一天 · 极限时长与个人纪录",
      headline: busiestDate
        ? `${busiestDate}（${busiestWeekday}）你一天干了 ${busiestGames.length} 局`
        : "四场极限对局与个人单局纪录",
      subtitle: busiestDate
        ? `那天泡了 ${busiestHours} 小时，胜率 ${pct(busiestWins / busiestGames.length)}；点击任意纪录直接打开原生十人详情页`
        : "点击任意纪录直接打开原生十人详情页",
      blocks: [
        ...(busiestGames.length
          ? [
              {
                type: "metrics" as const,
                columns: 2 as const,
                items: [
                  {
                    label: "最疯狂的一天",
                    value: `${busiestGames.length} 局 · ${busiestHours} 小时`,
                    sub: `${busiestDate}（${busiestWeekday}）· 赢 ${busiestWins} 负 ${busiestGames.length - busiestWins} · 点击回看当天全部对局`,
                    tone: "purple" as const,
                    action: {
                      drilldown: {
                        title: `${busiestDate} 当天全部 ${busiestGames.length} 局记录`,
                        matches: busiestGames,
                      },
                    },
                  },
                  {
                    label: "累计游玩天数",
                    value: `${byDay.size} 天`,
                    sub: `平均每个上线日打 ${(ctx.games.length / Math.max(1, byDay.size)).toFixed(1)} 局`,
                    tone: "accent" as const,
                  },
                ],
              },
            ]
          : []),
        {
          type: "rankList",
          title: "四场极限对局",
          rows: extremeRows,
        },
        {
          type: "metrics",
          columns: 4,
          items: recordItems,
        },
      ],
    }
  },
}
