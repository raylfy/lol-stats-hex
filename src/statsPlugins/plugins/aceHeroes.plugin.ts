import { championName } from "../../utils"
import type { RecentGame } from "../../types"
import type { RankRow, StatsPluginDefinition } from "../types"
import { baseHeroRole } from "../shared/hexMeta"
import { pct, wrTone } from "../shared/matchUtils"

export const aceHeroesPlugin: StatsPluginDefinition = {
  id: "hex.ace-heroes",
  title: "镇场英雄 Top 5",
  description: "胜率最高 / 输出最强 / 最强辅助（仅软辅：治疗队友+护盾）/ 最强搅屎棍（控制得分：控制他人时长）",
  category: "heroes",
  defaultEnabled: true,
  order: 30,
  compute(ctx) {
    if (!ctx.games.length) return null

    const byHero = new Map<
      number,
      {
        hid: number
        games: number
        wins: number
        dmgSum: number
        nurseSum: number
        ccSum: number
        matches: RecentGame[]
      }
    >()

    for (const g of ctx.games) {
      const cur = byHero.get(g.championId) || {
        hid: g.championId,
        games: 0,
        wins: 0,
        dmgSum: 0,
        nurseSum: 0,
        ccSum: 0,
        matches: [],
      }
      cur.games += 1
      cur.wins += g.win ? 1 : 0
      cur.dmgSum += g.damageToChampions || 0
      const healMate = g.totalHealsOnTeammates ?? 0
      const shieldMate = g.totalDamageShieldedOnTeammates || 0
      cur.nurseSum += healMate + shieldMate
      cur.ccSum += g.timeCCingOthers || 0
      cur.matches.push(g)
      byHero.set(g.championId, cur)
    }

    const all = [...byHero.values()]
    let wrFloor = 3
    for (const fl of [8, 5, 3, 2, 1]) {
      if (all.filter((x) => x.games >= fl).length >= 5 || fl === 1) {
        wrFloor = fl
        break
      }
    }

    const wrList = all
      .filter((x) => x.games >= wrFloor)
      .sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games)
      .slice(0, 5)
    const wrRows: RankRow[] = wrList.map((x, idx) => {
      const wr = x.wins / x.games
      const nm = championName(ctx.champions, x.hid)
      return {
        rank: idx + 1,
        championId: x.hid,
        title: nm,
        subtitle: `${x.games} 局 · 赢 ${x.wins} 负 ${x.games - x.wins}`,
        value: pct(wr),
        valueSub: "胜率",
        barPct: Math.max(14, Math.round(wr * 100)),
        tone: wrTone(wr),
        action: { drilldown: { title: `胜率王牌 · ${nm}`, matches: x.matches } },
      }
    })

    const dmgList = all
      .filter((x) => x.games >= Math.min(wrFloor, 3))
      .sort((a, b) => b.dmgSum / b.games - a.dmgSum / a.games)
      .slice(0, 5)
    const maxDmg = dmgList[0] ? dmgList[0].dmgSum / dmgList[0].games : 1
    const dmgRows: RankRow[] = dmgList.map((x, idx) => {
      const nm = championName(ctx.champions, x.hid)
      const avg = x.dmgSum / x.games
      return {
        rank: idx + 1,
        championId: x.hid,
        title: nm,
        subtitle: `${x.games} 局 · 胜率 ${pct(x.wins / x.games)}`,
        value: `${Math.round(avg).toLocaleString()}`,
        valueSub: "场均伤害",
        barPct: Math.max(14, Math.round((avg / maxDmg) * 100)),
        tone: "amber",
        action: { drilldown: { title: `输出最强 · ${nm}`, matches: x.matches } },
      }
    })

    const enchanterFloor = Math.min(wrFloor, 2)
    const enchanterCandidates = all.filter(
      (x) => baseHeroRole(x.hid, ctx.champions) === "软辅" && x.nurseSum > 0,
    )
    const qualifiedEnchanters = enchanterCandidates.filter((x) => x.games >= enchanterFloor)
    const enchanters = (qualifiedEnchanters.length ? qualifiedEnchanters : enchanterCandidates)
      .sort((a, b) => b.nurseSum / b.games - a.nurseSum / a.games)
      .slice(0, 5)
    const maxNurse = enchanters[0] ? enchanters[0].nurseSum / enchanters[0].games : 1
    const nurseRows: RankRow[] = enchanters.map((x, idx) => {
      const nm = championName(ctx.champions, x.hid)
      const avg = x.nurseSum / x.games
      return {
        rank: idx + 1,
        championId: x.hid,
        title: nm,
        subtitle: `${x.games} 局软辅 · 胜率 ${pct(x.wins / x.games)}`,
        value: `${Math.round(avg).toLocaleString()}`,
        valueSub: "场均治疗+护盾",
        barPct: Math.max(14, Math.round((avg / maxNurse) * 100)),
        tone: "green",
        action: { drilldown: { title: `最强辅助 · ${nm}`, matches: x.matches } },
      }
    })

    const ccList = all
      .filter((x) => x.ccSum > 0 && x.games >= Math.min(wrFloor, 3))
      .sort((a, b) => b.ccSum / b.games - a.ccSum / a.games)
      .slice(0, 5)
    const maxCc = ccList[0] ? ccList[0].ccSum / ccList[0].games : 1
    const ccRows: RankRow[] = ccList.map((x, idx) => {
      const nm = championName(ctx.champions, x.hid)
      const avg = x.ccSum / x.games
      return {
        rank: idx + 1,
        championId: x.hid,
        title: nm,
        subtitle: `${x.games} 局 · 胜率 ${pct(x.wins / x.games)}`,
        value: `${avg.toFixed(1)} 秒`,
        valueSub: "控制得分（控制他人时长）",
        barPct: Math.max(14, Math.round((avg / maxCc) * 100)),
        tone: "purple",
        action: { drilldown: { title: `最强搅屎棍 · ${nm}`, matches: x.matches } },
      }
    })

    return {
      kicker: "王牌英雄 · 点英雄翻原局",
      headline: "你的镇场英雄 Top 5",
      subtitle: `胜率门槛 ≥${wrFloor} 局；最强辅助仅统计软辅（队友治疗+护盾总和），最强搅屎棍按控制得分（控制他人时长）排名`,
      blocks: [
        {
          type: "tabs",
          id: "ace-heroes",
          defaultKey: "wr",
          tabs: [
            {
              key: "wr",
              label: "胜率最高",
              blocks: [{ type: "rankList", rows: wrRows, emptyText: "样本不足" }],
            },
            {
              key: "dmg",
              label: "输出最强",
              blocks: [{ type: "rankList", rows: dmgRows, emptyText: "样本不足" }],
            },
            {
              key: "nurse",
              label: "最强辅助",
              blocks: [
                {
                  type: "rankList",
                  rows: nurseRows,
                  emptyText: "当前范围内还没有玩过软辅英雄",
                },
              ],
            },
            {
              key: "cc",
              label: "最强搅屎棍",
              blocks: [
                {
                  type: "rankList",
                  rows: ccRows,
                  emptyText: "暂无控制得分（控制他人时长）数据",
                },
              ],
            },
          ],
        },
      ],
    }
  },
}
