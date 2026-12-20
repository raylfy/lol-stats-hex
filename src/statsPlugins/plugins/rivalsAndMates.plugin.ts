import { championName } from "../../utils"
import type { RecentGame } from "../../types"
import type { RankRow, StatsPluginDefinition } from "../types"
import { maskRiotId } from "../shared/hexMeta"
import {
  isOwnerParticipant,
  pct,
  playerDisplayName,
  sameSide,
  wrTone,
} from "../shared/matchUtils"

export const rivalsAndMatesPlugin: StatsPluginDefinition = {
  id: "hex.rivals-and-mates",
  title: "宿敌与福星 · 队友/对面英雄",
  description: "宿敌（克你的对手）、福星（稳赢的对手）、队友最爱选 Top 3 与最怕对面 Top 3",
  category: "fun",
  tabGroup: "deep",
  defaultEnabled: true,
  order: 140,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    const opps = new Map<
      string,
      { pid: string; name: string; games: number; wins: number; hc: Record<number, number>; matches: RecentGame[] }
    >()
    const mateHeroes = new Map<number, { hid: number; games: number; wins: number; matches: RecentGame[] }>()
    const enemyHeroes = new Map<number, { hid: number; games: number; wins: number; matches: RecentGame[] }>()

    for (const g of ctx.games) {
      for (const p of g.matchParticipants || []) {
        if (isOwnerParticipant(p, ctx.ownerPuuid)) continue
        if (sameSide(g, p)) {
          if (p.championId) {
            const mh = mateHeroes.get(p.championId) || {
              hid: p.championId,
              games: 0,
              wins: 0,
              matches: [],
            }
            mh.games += 1
            mh.wins += g.win ? 1 : 0
            mh.matches.push(g)
            mateHeroes.set(p.championId, mh)
          }
        } else {
          if (p.puuid) {
            const op = opps.get(p.puuid) || {
              pid: p.puuid,
              name: maskRiotId(playerDisplayName(p)),
              games: 0,
              wins: 0,
              hc: {},
              matches: [],
            }
            op.games += 1
            op.wins += g.win ? 1 : 0
            if (p.championId) op.hc[p.championId] = (op.hc[p.championId] || 0) + 1
            op.matches.push(g)
            opps.set(p.puuid, op)
          }
          if (p.championId) {
            const eh = enemyHeroes.get(p.championId) || {
              hid: p.championId,
              games: 0,
              wins: 0,
              matches: [],
            }
            eh.games += 1
            eh.wins += g.win ? 1 : 0
            eh.matches.push(g)
            enemyHeroes.set(p.championId, eh)
          }
        }
      }
    }

    const oppVals = [...opps.values()]
    const pickOpp = (
      bestWr: boolean,
      excludePid: string | null,
      pred?: (wr: number) => boolean,
    ) => {
      const pool = oppVals.filter((v) => v.pid !== excludePid)
      for (const fl of [5, 3, 2]) {
        const cs = pool.filter((v) => v.games >= fl && (!pred || pred(v.wins / v.games)))
        if (cs.length) {
          cs.sort((a, b) =>
            bestWr
              ? b.wins / b.games - a.wins / a.games || b.games - a.games
              : a.wins / a.games - b.wins / b.games || b.games - a.games,
          )
          return cs[0]
        }
      }
      return null
    }

    const nemesis =
      pickOpp(false, null, (wr) => wr < 0.5) || pickOpp(false, null)
    const luckyStar =
      pickOpp(true, nemesis?.pid || null, (wr) => wr > 0.5) ||
      pickOpp(true, nemesis?.pid || null)

    const personRows: RankRow[] = []
    if (nemesis) {
      const topH = Object.entries(nemesis.hc)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([h]) => Number(h))
      personRows.push({
        championId: topH[0],
        title: `宿敌 · ${nemesis.name}`,
        subtitle: `当你对手 ${nemesis.games} 次，你只赢了 ${nemesis.wins} 次 · 常用 ${topH.map((h) => championName(ctx.champions, h)).join("、")}`,
        value: pct(nemesis.wins / nemesis.games, 0),
        valueSub: "交手胜率",
        tone: "red",
        badge: "宿敌",
        badgeTone: "red",
        action: {
          drilldown: { title: `宿敌 · ${nemesis.name} 交手记录`, matches: nemesis.matches },
        },
      })
    }
    if (luckyStar) {
      const topH = Object.entries(luckyStar.hc)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([h]) => Number(h))
      personRows.push({
        championId: topH[0],
        title: `福星 · ${luckyStar.name}`,
        subtitle: `当你对手 ${luckyStar.games} 次，你赢了 ${luckyStar.wins} 次 · 常用 ${topH.map((h) => championName(ctx.champions, h)).join("、")}`,
        value: pct(luckyStar.wins / luckyStar.games, 0),
        valueSub: "交手胜率",
        tone: "green",
        badge: "送分福星",
        badgeTone: "green",
        action: {
          drilldown: { title: `福星 · ${luckyStar.name} 交手记录`, matches: luckyStar.matches },
        },
      })
    }

    const mateTop3 = [...mateHeroes.values()]
      .sort((a, b) => b.games - a.games || b.wins - a.wins)
      .slice(0, 3)

    const ehVals = [...enemyHeroes.values()]
    let fearedFloor = 10
    let fearedCands = ehVals
    for (const fl of [10, 7, 5, 3, 1]) {
      const cs = ehVals.filter((e) => e.games >= fl)
      if (cs.length >= 3 || fl === 1) {
        fearedFloor = fl
        fearedCands = cs
        break
      }
    }
    const fearedTop3 = [...fearedCands]
      .sort((a, b) => a.wins / a.games - b.wins / b.games || b.games - a.games)
      .slice(0, 3)

    return {
      kicker: "缘分与克星 · 冤家路窄",
      headline: "有些人一排到，这把结局就写好了",
      subtitle: "宿敌是专克你的对手，福星是专给你送分的对手；点击卡片直接回看历次交手",
      blocks: [
        {
          type: "rankList",
          rows: personRows,
          emptyText: "暂无相遇 ≥2 次的宿敌或福星",
        },
        {
          type: "dualColumns",
          left: {
            title: "队友最爱秒锁 Top 3",
            subtitle: "点击看同队战绩",
            blocks: [
              {
                type: "heroTiles",
                columns: 3,
                tiles: mateTop3.map((m) => {
                  const nm = championName(ctx.champions, m.hid)
                  const wr = m.wins / m.games
                  return {
                    championId: m.hid,
                    title: nm,
                    value: `${m.games} 次`,
                    sub: `胜率 ${pct(wr)}`,
                    tone: wrTone(wr),
                    action: {
                      drilldown: { title: `队友选「${nm}」的对局`, matches: m.matches },
                    },
                  }
                }),
              },
            ],
          },
          right: {
            title: `最怕在对面看到的 3 位（≥${fearedFloor} 局）`,
            subtitle: "点击看对面选到它时的对局",
            blocks: [
              {
                type: "heroTiles",
                columns: 3,
                tiles: fearedTop3.map((e) => {
                  const nm = championName(ctx.champions, e.hid)
                  const wr = e.wins / e.games
                  return {
                    championId: e.hid,
                    title: nm,
                    value: pct(wr),
                    sub: `遇 ${e.games} 次`,
                    tone: "red",
                    action: {
                      drilldown: { title: `对面出现「${nm}」的对局`, matches: e.matches },
                    },
                  }
                }),
              },
            ],
          },
        },
      ],
    }
  },
}
