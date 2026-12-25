import { championName } from "../../utils"
import type { RecentGame } from "../../types"
import type { PluginBlock, RankRow, StatsPluginDefinition } from "../types"
import { baselineAugmentName } from "../shared/baseline"
import { collectSquadAnalysis, pct, wrTone } from "../shared/matchUtils"

export const premadeSquadPlugin: StatsPluginDefinition = {
  id: "hex.premade-squad",
  title: "开黑战绩与车队对比",
  description: "仅统计你手动输入的开黑好友：开黑/单排胜率、队友最爱 Top 5、好友前 10 英雄、最擅长前 5 英雄(≥10局)与同海克斯胜率(≥10次)",
  category: "squad",
  tabGroup: "squad",
  defaultEnabled: true,
  order: 120,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    const sq = collectSquadAnalysis(ctx)
    const partyW = sq.partyGames.reduce((s, g) => s + (g.win ? 1 : 0), 0)
    const soloW = sq.soloGames.reduce((s, g) => s + (g.win ? 1 : 0), 0)

    const blocks: PluginBlock[] = [
      {
        type: "metrics",
        columns: 2,
        items: [
          {
            label: "一起开黑胜率",
            value: sq.partyGames.length ? pct(partyW / sq.partyGames.length) : "—",
            sub: `一起打了 ${sq.partyGames.length} 局（赢 ${partyW} 局）· 命中 ${sq.friends.length} 位手动开黑好友`,
            tone: sq.partyGames.length ? wrTone(partyW / sq.partyGames.length) : "default",
            action: sq.partyGames.length
              ? { drilldown: { title: "开黑对局记录", matches: sq.partyGames } }
              : undefined,
          },
          {
            label: "独狼单排胜率",
            value: sq.soloGames.length ? pct(soloW / sq.soloGames.length) : "—",
            sub: `一个人打了 ${sq.soloGames.length} 局（赢 ${soloW} 局）`,
            tone: sq.soloGames.length ? wrTone(soloW / sq.soloGames.length) : "default",
            action: sq.soloGames.length
              ? { drilldown: { title: "单排对局记录", matches: sq.soloGames } }
              : undefined,
          },
        ],
      },
    ]

    if (!sq.friends.length) {
      blocks.push({
        type: "notice",
        text: "当前仅统计你手动输入的开黑好友。请在上方「开黑好友」输入框填入好友 Riot ID（逗号分隔）后即可解锁车队明细与英雄/海克斯对比。",
        tone: "purple",
      })
      return {
        kicker: "开黑战绩 · 仅计手动输入好友",
        headline: "开黑车队到底上分还是下饭？",
        subtitle: "先填好车队成员 ID，谁是大腿谁在混一目了然",
        blocks,
      }
    }

    if (sq.premadeFavTop5.length) {
      blocks.push({
        type: "heroTiles",
        title: "开黑队友最爱的英雄 Top 5",
        subtitle: "一亮出来基本秒锁（点击查看同队对局）",
        columns: 5,
        tiles: sq.premadeFavTop5.map((h) => {
          const nm = championName(ctx.champions, h.championId)
          return {
            championId: h.championId,
            title: nm,
            value: `${h.games} 局`,
            sub: `胜率 ${pct(h.wins / h.games, 0)}`,
            tone: wrTone(h.wins / h.games),
            action: {
              drilldown: {
                title: `开黑队友选「${nm}」的对局（${h.games} 局）`,
                matches: h.matches,
              },
            },
          }
        }),
      })
    }

    const selfSortedH = Object.entries(sq.memberHero.__self__ || {})
      .map(([hid, st]) => ({ championId: Number(hid), ...st }))
      .sort((a, b) => b.games - a.games || b.wins - a.wins)
    const selfGames = sq.scopedToParty ? sq.partyGames.length : ctx.games.length
    const selfWins = sq.scopedToParty
      ? partyW
      : ctx.games.reduce((s, g) => s + (g.win ? 1 : 0), 0)
    const selfScopeLabel = sq.scopedToParty ? "同车" : "共"
    const selfWr = selfWins / Math.max(1, selfGames)
    const selfTop3Text = selfSortedH
      .slice(0, 3)
      .map((h) => `${championName(ctx.champions, h.championId)}(${h.games})`)
      .join("、")
    const selfRow: RankRow = {
      rank: 1,
      championId: selfSortedH[0]?.championId,
      title: sq.memberNames.__self__ || "你",
      subtitle: `${selfScopeLabel} ${selfGames} 局 · 最爱用：${selfTop3Text || "—"}`,
      value: pct(selfWr),
      valueSub: "点看前 10 英雄 ›",
      tone: wrTone(selfWr),
      action: {
        drilldown: {
          title: `${sq.memberNames.__self__ || "你"} · 最爱用的前 10 个英雄`,
          subtitle: `${selfScopeLabel} ${selfGames} 局 · 胜率 ${pct(selfWr)}（点击任意英雄查看具体对局）`,
          friendTopHeroes: {
            friendName: sq.memberNames.__self__ || "你",
            totalGames: selfGames,
            wins: selfWins,
            heroes: selfSortedH.slice(0, 10),
          },
        },
      },
    }

    const friendRows: RankRow[] = [
      selfRow,
      ...sq.friends.map((f, idx) => {
        const sortedH = Object.values(f.heroes).sort(
          (a, b) => b.games - a.games || b.wins - a.wins,
        )
        const top3Text = sortedH
          .slice(0, 3)
          .map((h) => `${championName(ctx.champions, h.championId)}(${h.games})`)
          .join("、")
        const wr = f.wins / Math.max(1, f.games)
        return {
          rank: idx + 2,
          championId: sortedH[0]?.championId,
          title: f.name,
          subtitle: `同队 ${f.games} 局 · 最爱用：${top3Text || "—"}`,
          value: pct(wr),
          valueSub: "点看前 10 英雄 ›",
          tone: wrTone(wr),
          action: {
            drilldown: {
              title: `${f.name} · 最爱用的前 10 个英雄`,
              subtitle: `同队共 ${f.games} 局 · 胜率 ${pct(wr)}（点击任意英雄查看具体对局）`,
              friendTopHeroes: {
                friendName: f.name,
                totalGames: f.games,
                wins: f.wins,
                heroes: sortedH.slice(0, 10),
              },
            },
          },
        }
      }),
    ]

    blocks.push({
      type: "rankList",
      title: "开黑好友明细",
      subtitle: "行内展示最爱前 3 英雄，点进去看他最爱用的前 10 个英雄",
      rows: friendRows,
    })

    // 各开黑成员最擅长的前 5 英雄（不显示全部成员，门槛本人 ≥10 局）
    const heroPlayersMap = new Map<
      number,
      { mid: string; games: number; wins: number; wr: number; matches: RecentGame[] }[]
    >()
    for (const mid of sq.activeMembers) {
      for (const [hidStr, st] of Object.entries(sq.memberHero[mid] || {})) {
        const hid = Number(hidStr)
        const arr = heroPlayersMap.get(hid) || []
        arr.push({ mid, games: st.games, wins: st.wins, wr: st.wins / st.games, matches: st.matches })
        heroPlayersMap.set(hid, arr)
      }
    }

    const heroMemberTabs = sq.activeMembers.map((mid) => {
      const cands: { lead: number; row: RankRow }[] = []
      for (const [hid, plist] of heroPlayersMap.entries()) {
        const mine = plist.find((x) => x.mid === mid && x.games >= 10)
        if (!mine) continue
        const others = plist.filter((x) => x.mid !== mid && x.games >= 1)
        const othG = others.reduce((s, x) => s + x.games, 0)
        const othW = others.reduce((s, x) => s + x.wins, 0)
        if (!othG) continue
        const othWr = othW / othG
        const lead = mine.wr - othWr
        if (lead > 0.001) {
          const nm = championName(ctx.champions, hid)
          cands.push({
            lead,
            row: {
              championId: hid,
              title: nm,
              subtitle: `本人 ${pct(mine.wr)} (${mine.games}局) vs 其余成员 ${pct(othWr)} (${othG}局)`,
              value: `+${(lead * 100).toFixed(1)}%`,
              valueSub: "领先胜率",
              tone: "green",
              action: {
                drilldown: {
                  title: `${sq.memberNames[mid]} · ${nm}（${mine.games} 局）`,
                  matches: mine.matches,
                },
              },
            },
          })
        }
      }
      cands.sort((a, b) => b.lead - a.lead)
      return {
        key: mid,
        label: sq.memberNames[mid] || mid,
        blocks: [
          {
            type: "rankList" as const,
            rows: cands.slice(0, 5).map(({ row }, i) => ({ ...row, rank: i + 1 })),
            emptyText: "暂无玩过 ≥10 局且胜率领先其余成员的英雄",
          },
        ],
      }
    })

    blocks.push({
      type: "tabs",
      id: "premade-best-heroes",
      defaultKey: "__self__",
      tabs: heroMemberTabs,
    })

    // 选一样的海克斯谁胜率更高（同按成员切卡，不显示全部成员，门槛 ≥10 次）
    const augPlayersMap = new Map<
      number,
      { mid: string; games: number; wins: number; wr: number; matches: RecentGame[] }[]
    >()
    for (const mid of sq.activeMembers) {
      for (const [aidStr, st] of Object.entries(sq.memberAug[mid] || {})) {
        const aid = Number(aidStr)
        const arr = augPlayersMap.get(aid) || []
        arr.push({ mid, games: st.games, wins: st.wins, wr: st.wins / st.games, matches: st.matches })
        augPlayersMap.set(aid, arr)
      }
    }

    const augMemberTabs = sq.activeMembers.map((mid) => {
      const cands: { lead: number; row: RankRow }[] = []
      for (const [aid, plist] of augPlayersMap.entries()) {
        const mine = plist.find((x) => x.mid === mid && x.games >= 10)
        if (!mine) continue
        const others = plist.filter((x) => x.mid !== mid && x.games >= 1)
        const othG = others.reduce((s, x) => s + x.games, 0)
        const othW = others.reduce((s, x) => s + x.wins, 0)
        if (!othG) continue
        const othWr = othW / othG
        const lead = mine.wr - othWr
        if (lead > 0.001) {
          const nm = ctx.augmentMap[aid]?.name || baselineAugmentName(aid, ctx.baseline) || `海克斯#${aid}`
          cands.push({
            lead,
            row: {
              augmentId: aid,
              title: nm,
              subtitle: `本人 ${pct(mine.wr)} (${mine.games}次) vs 其余成员 ${pct(othWr)} (${othG}次)`,
              value: `+${(lead * 100).toFixed(1)}%`,
              valueSub: "领先胜率",
              tone: "purple",
              action: {
                drilldown: {
                  title: `${sq.memberNames[mid]} · 海克斯「${nm}」（${mine.games} 局）`,
                  matches: mine.matches,
                },
              },
            },
          })
        }
      }
      cands.sort((a, b) => b.lead - a.lead)
      return {
        key: mid,
        label: sq.memberNames[mid] || mid,
        blocks: [
          {
            type: "rankList" as const,
            rows: cands.slice(0, 5).map(({ row }, i) => ({ ...row, rank: i + 1 })),
            emptyText: "暂无拿过 ≥10 次且胜率领先其余成员的海克斯",
          },
        ],
      }
    })

    blocks.push({
      type: "tabs",
      id: "premade-best-augs",
      defaultKey: "__self__",
      tabs: augMemberTabs,
    })

    return {
      kicker: "开黑战绩 · 仅计手动输入好友",
      headline: "开黑车队到底上分还是下饭？",
      subtitle: "上表为「各成员最擅长前 5 英雄（≥10 局）」，下表为「选一样的海克斯谁更会玩（≥10 次）」",
      blocks,
    }
  },
}
