import { championName } from "../../utils"
import type { RankRow, StatsPluginDefinition } from "../types"
import { isDamageRole, matchHeroRole } from "../shared/hexMeta"
import {
  dmgConversionOf,
  dmgShareOf,
  fmtShortDateTime,
  pct,
} from "../shared/matchUtils"

export const carryAndLeechPlugin: StatsPluginDefinition = {
  id: "hex.carry-and-leech",
  title: "最 C 的 3 局 & 顶级躺赢局",
  description: "不论输赢的最 C 三局 + 个人输出位最低输出躺赢 Top 3（点击直接打开详细战绩）",
  category: "heroes",
  defaultEnabled: true,
  order: 60,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    const carryPool = ctx.games
      .map((g) => {
        const sh = dmgShareOf(g)
        const tv = dmgConversionOf(g)
        if (sh === null || tv === null) return null
        const score = sh * 65 + Math.min(tv, 2.5) * 20 + Math.min(g.damageToChampions / 100000, 1.5) * 15
        return { g, sh, tv, score }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)

    const carryRows: RankRow[] = carryPool.map((item, idx) => {
      const g = item.g
      const nm = championName(ctx.champions, g.championId)
      return {
        rank: idx + 1,
        championId: g.championId,
        title: `${nm} · ${g.kills}/${g.deaths}/${g.assists}`,
        subtitle: `伤害 ${g.damageToChampions.toLocaleString()} · 伤占 ${pct(item.sh)} · 伤转 ${pct(item.tv, 0)} · ${fmtShortDateTime(g.gameCreation)}`,
        value: g.win ? "大 C 获胜" : "尽力败方 MVP",
        valueSub: "点看十人详情 ›",
        tone: g.win ? "green" : "amber",
        badge: g.win ? "胜" : "败方 MVP",
        badgeTone: g.win ? "green" : "red",
        extraAugmentIds: (g.augmentIds || []).filter((id) => id > 0).slice(0, 4),
        extraItemIds: g.itemIds.slice(0, 6).filter((id) => id > 0),
        action: { match: g },
      }
    })

    const leechPool = ctx.games
      .filter((g) => {
        if (!g.win || g.gameDuration < 300) return false
        const role = matchHeroRole(
          g.championId,
          g.itemIds,
          g.magicDamageDealtToChampions || 0,
          g.physicalDamageDealtToChampions || 0,
          ctx.champions,
          ctx.itemMap,
        )
        return isDamageRole(role)
      })
      .sort((a, b) => a.damageToChampions - b.damageToChampions)
      .slice(0, 3)

    const leechRows: RankRow[] = leechPool.map((g, idx) => {
      const nm = championName(ctx.champions, g.championId)
      const sh = dmgShareOf(g)
      return {
        rank: idx + 1,
        championId: g.championId,
        title: `${nm} · ${g.kills}/${g.deaths}/${g.assists}`,
        subtitle: `伤占 ${sh !== null ? pct(sh) : "—"} · ${fmtShortDateTime(g.gameCreation)}`,
        value: `${g.damageToChampions.toLocaleString()}`,
        valueSub: "输出躺赢 ›",
        tone: "amber",
        badge: "丝滑躺赢",
        badgeTone: "amber",
        extraAugmentIds: (g.augmentIds || []).filter((id) => id > 0).slice(0, 4),
        extraItemIds: g.itemIds.slice(0, 6).filter((id) => id > 0),
        action: { match: g },
      }
    })

    return {
      kicker: "高光与躺赢 · 直达十人总览",
      headline: "一边一个人顶住天，一边拿输出位丝滑躺赢",
      subtitle: "点击任意对局行直接打开 lol-stats 原生详细战绩页（车队顺风车榜已移至「开黑统计 → 车队趣味大赏」）",
      blocks: [
        {
          type: "dualColumns",
          left: {
            title: "最 C 的 3 局（不论输赢）",
            subtitle: "按队内伤害占比与伤害转化率（伤占/经占）综合打分",
            tone: "accent",
            blocks: [{ type: "rankList", rows: carryRows, emptyText: "暂无对局数据" }],
          },
          right: {
            title: "输出位最低输出躺赢 Top 3",
            subtitle: "已排除坦克/硬辅与软辅，纯纯队友带你飞",
            tone: "amber",
            blocks: [{ type: "rankList", rows: leechRows, emptyText: "你每把都在认真打输出" }],
          },
        },
      ],
    }
  },
}
