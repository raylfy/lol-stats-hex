import type { RecentGame } from "../../types"
import type { RankRow, StatsPluginDefinition } from "../types"
import { canonicalAugmentId, getLiveAugmentIdSet, isHexBaselineLoaded } from "../shared/baseline"
import { isExcludedRetiredAugment } from "../shared/hexMeta"
import { fmtShortDateTime, pct, wrTone } from "../shared/matchUtils"

export const retiredAugmentsPlugin: StatsPluginDefinition = {
  id: "hex.retired-augments",
  title: "回不去的海克斯（全历史）",
  description: "不分版本统计你常用但现役池已移除的绝版海克斯（已排除五杀摇滚）",
  category: "hex",
  defaultEnabled: true,
  order: 110,
  compute(ctx) {
    if (!ctx.allGames.length) return null
    if (!isHexBaselineLoaded(ctx.baseline)) {
      return {
        kicker: "时代眼泪 · 全历史统计（不分版本）",
        headline: "正在加载现役海克斯池基准数据…",
        subtitle: "基准加载完成后自动比对绝版海克斯",
        blocks: [{ type: "notice", text: "正在加载海克斯基准数据，请稍候…", tone: "default" }],
      }
    }
    const liveSet = getLiveAugmentIdSet(ctx.baseline)
    const retired = new Map<
      number,
      { aid: number; count: number; wins: number; lastTs: number; matches: RecentGame[] }
    >()

    for (const g of ctx.allGames) {
      const seenInGame = new Set<number>()
      for (const rawAid of g.augmentIds || []) {
        if (!rawAid) continue
        const aid = canonicalAugmentId(rawAid, ctx.augmentMap, ctx.baseline)
        if (!aid || seenInGame.has(aid)) continue
        seenInGame.add(aid)
        if (liveSet.has(String(aid))) continue
        if (isExcludedRetiredAugment(aid, ctx.augmentMap)) continue
        const st = retired.get(aid) || {
          aid,
          count: 0,
          wins: 0,
          lastTs: 0,
          matches: [],
        }
        st.count += 1
        st.wins += g.win ? 1 : 0
        st.lastTs = Math.max(st.lastTs, g.gameCreation)
        st.matches.push(g)
        retired.set(aid, st)
      }
    }

    const list = [...retired.values()].sort(
      (a, b) => b.count - a.count || b.lastTs - a.lastTs,
    )
    const totalPicks = list.reduce((s, x) => s + x.count, 0)

    const rows: RankRow[] = list.slice(0, 8).map((st, idx) => {
      const nm = ctx.augmentMap[st.aid]?.name || `海克斯#${st.aid}`
      const wr = st.wins / st.count
      return {
        rank: idx + 1,
        augmentId: st.aid,
        title: nm,
        subtitle: `${st.count} 次 · 最后一次 ${fmtShortDateTime(st.lastTs)}`,
        value: pct(wr),
        valueSub: "当年胜率",
        tone: wrTone(wr),
        action: {
          drilldown: { title: `绝版海克斯 · ${nm}（${st.count} 局）`, matches: st.matches },
        },
      }
    })

    const patch = ctx.baseline.patch || "16.24"
    return {
      kicker: "时代眼泪 · 全历史统计（不分版本）",
      headline: `有 ${list.length} 种海克斯，已经留在回忆里了`,
      subtitle: `比对 ${patch} 现役池（已排除五杀摇滚），这些绝版海克斯陪你打过 ${totalPicks.toLocaleString()} 次`,
      blocks: [
        {
          type: "rankList",
          rows,
          emptyText: "你拿过的海克斯目前都在现役池里",
        },
      ],
    }
  },
}
