import { championName } from "../../utils"
import type { RecentGame } from "../../types"
import type { RankRow, StatsPluginDefinition } from "../types"
import { baselineAugmentName, canonicalAugmentId, isHexBaselineLoaded } from "../shared/baseline"
import { pct } from "../shared/matchUtils"

export const unluckyHeroesPlugin: StatsPluginDefinition = {
  id: "hex.unlucky-heroes",
  title: "非酋榜（前 5% 分段基准）",
  description: "对照前 5% 分段高胜率常见海克斯，找出你总是刷不到的 5 位英雄",
  category: "hex",
  defaultEnabled: true,
  order: 40,
  compute(ctx) {
    if (!ctx.games.length) return null
    if (!isHexBaselineLoaded(ctx.baseline)) {
      return {
        kicker: "非酋榜 · 前 5% 分段基准",
        headline: "正在加载前 5% 分段海克斯基准…",
        subtitle: "基准加载完成后自动计算各英雄发牌员针对度",
        blocks: [{ type: "notice", text: "正在加载海克斯基准数据，请稍候…", tone: "default" }],
      }
    }
    const blHeroes = ctx.baseline.heroes || {}

    const byHero = new Map<number, RecentGame[]>()
    for (const g of ctx.games) {
      const arr = byHero.get(g.championId) || []
      arr.push(g)
      byHero.set(g.championId, arr)
    }

    let floor = 5
    for (const fl of [6, 5, 4, 3, 2]) {
      if ([...byHero.values()].filter((ms) => ms.length >= fl).length >= 5 || fl === 2) {
        floor = fl
        break
      }
    }

    const scored: {
      hid: number
      games: number
      expected: number
      got: number
      deficit: number
      missedNames: string[]
      missedIds: number[]
      matches: RecentGame[]
    }[] = []

    for (const [hid, ms] of byHero.entries()) {
      if (ms.length < floor) continue
      const hEntry = blHeroes[String(hid)]
      if (!hEntry?.augs) continue

      const strongSet = new Set(hEntry.strong || [])
      const topCommon = Object.entries(hEntry.augs)
        .filter(([aid, [swr, pick]]) => strongSet.has(aid) || (pick >= 0.04 && swr >= 0.515))
        .sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1])
        .slice(0, 12)
      if (!topCommon.length) continue

      const pickedSet = new Map<string, number>()
      for (const g of ms) {
        const seenInGame = new Set<number>()
        for (const rawAid of g.augmentIds || []) {
          const canon = canonicalAugmentId(rawAid, ctx.augmentMap, ctx.baseline)
          if (!canon || seenInGame.has(canon)) continue
          seenInGame.add(canon)
          const k = String(canon)
          pickedSet.set(k, (pickedSet.get(k) || 0) + 1)
        }
      }

      let expected = 0
      let got = 0
      const missed: string[] = []
      const missedIds: number[] = []
      for (const [aid, [, pick]] of topCommon) {
        expected += pick * ms.length
        const actual = pickedSet.get(aid) || 0
        got += actual
        if (actual === 0) {
          const aname =
            ctx.augmentMap[Number(aid)]?.name ||
            baselineAugmentName(aid, ctx.baseline) ||
            `海克斯#${aid}`
          missed.push(aname)
          if (Number(aid) > 0) missedIds.push(Number(aid))
        }
      }

      if (expected < 1.2) continue
      const deficit = (expected - got) / Math.max(1, expected)
      scored.push({
        hid,
        games: ms.length,
        expected,
        got,
        deficit,
        missedNames: missed.slice(0, 3),
        missedIds: missedIds.slice(0, 4),
        matches: ms,
      })
    }

    const top5 = scored
      .filter((x) => x.deficit > 0)
      .sort((a, b) => b.deficit - a.deficit || b.expected - a.expected)
      .slice(0, 5)

    const rows: RankRow[] = top5.map((x, idx) => {
      const nm = championName(ctx.champions, x.hid)
      const missStr = x.missedNames.length
        ? `从未见过：${x.missedNames.join("、")}`
        : "高胜率海克斯明显偏少"
      return {
        rank: idx + 1,
        championId: x.hid,
        title: nm,
        subtitle: `${x.games} 局 · 预期拿到 ${x.expected.toFixed(1)} 次，实拿 ${x.got} 次 · ${missStr}`,
        value: `-${pct(x.deficit, 0)}`,
        valueSub: "缺口率",
        barPct: Math.max(16, Math.min(100, Math.round(x.deficit * 100))),
        extraAugmentIds: x.missedIds,
        tone: "purple",
        action: {
          drilldown: {
            title: `发牌员针对 · ${nm}（${x.games} 局）`,
            matches: x.matches,
          },
        },
      }
    })

    const bl = ctx.baseline
    return {
      kicker: `非酋榜 · 对照 ${bl.patch || "16.24"} ${bl.band_label || "前5%分段"}`,
      headline: "发牌员最爱演你的 5 位英雄",
      subtitle: `按前 5% 分段高胜率常见海克斯的预期刷新次数对比（出场 ≥${floor} 局）`,
      footerNote: `前5%分段基准来源：${bl.source || "github.com/czgreat/aramhex-data"}（${(bl.band_participations || bl.matches || 0).toLocaleString()} 次出场 · CC BY-NC 4.0）`,
      blocks: [
        {
          type: "rankList",
          rows,
          emptyText: "当前样本下发牌员还算厚道，暂未检测出明显非酋英雄",
        },
      ],
    }
  },
}
