import { championName } from "../../utils"
import type { RecentGame } from "../../types"
import type { MetricItem, PluginBlock, RankRow, StatsPluginDefinition } from "../types"
import { collectSquadAnalysis, pct, wrTone } from "../shared/matchUtils"

export const FRIEND_OUTPERFORM_MIN_GAMES_EXCLUSIVE = 5
export const OWNER_FAV_TOP_LIMIT = 15
export const OWNER_MIN_GAMES_PRIMARY = 5
export const OWNER_MIN_GAMES_FALLBACK = 3

export interface MemberHeroStat {
  games: number
  wins: number
  matches: RecentGame[]
}

export interface FriendOutperformEntry {
  ownerMid: string
  ownerName: string
  ownerFavRank: number
  ownerGames: number
  ownerWins: number
  ownerWr: number
  friendMid: string
  friendName: string
  friendGames: number
  friendWins: number
  friendWr: number
  friendMatches: RecentGame[]
  otherHigherFriendCount: number
  championId: number
  lead: number
}

export interface FriendOutperformResult {
  entries: FriendOutperformEntry[]
  byOwner: Record<string, FriendOutperformEntry[]>
  ownerMinGamesUsed: number
  usedFallbackOwnerFloor: boolean
}

function collectOutperformEntriesForFloor(
  activeMembers: string[],
  memberNames: Record<string, string>,
  memberHero: Record<string, Record<number, MemberHeroStat>>,
  ownerMinGames: number,
  friendMinGamesExclusive: number,
  ownerFavTopLimit: number,
): FriendOutperformEntry[] {
  const entries: FriendOutperformEntry[] = []

  for (const ownerMid of activeMembers) {
    const ownerMap = memberHero[ownerMid] || {}
    const rankedOwnerHeroes = Object.entries(ownerMap)
      .map(([hidStr, stat]) => ({ championId: Number(hidStr), ...stat }))
      .filter((item) => Number.isFinite(item.championId) && item.championId > 0 && item.games > 0)
      .sort((a, b) => b.games - a.games || b.wins - a.wins || a.championId - b.championId)

    rankedOwnerHeroes.forEach((ownerHero, idx) => {
      const ownerFavRank = idx + 1
      if (ownerFavRank > ownerFavTopLimit || ownerHero.games < ownerMinGames) return
      const ownerWr = ownerHero.wins / ownerHero.games

      const higherFriends: {
        mid: string
        name: string
        games: number
        wins: number
        wr: number
        matches: RecentGame[]
      }[] = []

      for (const friendMid of activeMembers) {
        if (friendMid === ownerMid) continue
        const friendHero = memberHero[friendMid]?.[ownerHero.championId]
        if (!friendHero || friendHero.games <= friendMinGamesExclusive) continue
        const friendWr = friendHero.wins / friendHero.games
        if (friendWr - ownerWr > 0.001) {
          higherFriends.push({
            mid: friendMid,
            name: memberNames[friendMid] || friendMid,
            games: friendHero.games,
            wins: friendHero.wins,
            wr: friendWr,
            matches: friendHero.matches,
          })
        }
      }

      if (!higherFriends.length) return
      higherFriends.sort((a, b) => b.wr - a.wr || b.games - a.games)
      const best = higherFriends[0]
      entries.push({
        ownerMid,
        ownerName: memberNames[ownerMid] || ownerMid,
        ownerFavRank,
        ownerGames: ownerHero.games,
        ownerWins: ownerHero.wins,
        ownerWr,
        friendMid: best.mid,
        friendName: best.name,
        friendGames: best.games,
        friendWins: best.wins,
        friendWr: best.wr,
        friendMatches: best.matches,
        otherHigherFriendCount: higherFriends.length - 1,
        championId: ownerHero.championId,
        lead: best.wr - ownerWr,
      })
    })
  }

  entries.sort(
    (a, b) =>
      b.lead - a.lead ||
      b.ownerGames - a.ownerGames ||
      b.friendGames - a.friendGames ||
      a.championId - b.championId,
  )
  return entries
}

/**
 * 计算车队中「某成员爱玩的英雄，在同车朋友手里（场次 > 5）胜率更高」的反差列表。
 */
export function computeFriendOutperformsFavHeroes(
  activeMembers: string[],
  memberNames: Record<string, string>,
  memberHero: Record<string, Record<number, MemberHeroStat>>,
  options?: {
    ownerMinGamesPrimary?: number
    ownerMinGamesFallback?: number
    friendMinGamesExclusive?: number
    ownerFavTopLimit?: number
  },
): FriendOutperformResult {
  const primaryFloor = options?.ownerMinGamesPrimary ?? OWNER_MIN_GAMES_PRIMARY
  const fallbackFloor = options?.ownerMinGamesFallback ?? OWNER_MIN_GAMES_FALLBACK
  const friendMinExclusive =
    options?.friendMinGamesExclusive ?? FRIEND_OUTPERFORM_MIN_GAMES_EXCLUSIVE
  const topLimit = options?.ownerFavTopLimit ?? OWNER_FAV_TOP_LIMIT

  let ownerMinGamesUsed = primaryFloor
  let usedFallbackOwnerFloor = false
  let entries = collectOutperformEntriesForFloor(
    activeMembers,
    memberNames,
    memberHero,
    primaryFloor,
    friendMinExclusive,
    topLimit,
  )

  if (!entries.length && fallbackFloor < primaryFloor) {
    const fallbackEntries = collectOutperformEntriesForFloor(
      activeMembers,
      memberNames,
      memberHero,
      fallbackFloor,
      friendMinExclusive,
      topLimit,
    )
    if (fallbackEntries.length) {
      entries = fallbackEntries
      ownerMinGamesUsed = fallbackFloor
      usedFallbackOwnerFloor = true
    }
  }

  const byOwner: Record<string, FriendOutperformEntry[]> = {}
  for (const mid of activeMembers) {
    byOwner[mid] = []
  }
  for (const entry of entries) {
    if (!byOwner[entry.ownerMid]) byOwner[entry.ownerMid] = []
    byOwner[entry.ownerMid].push(entry)
  }

  return {
    entries,
    byOwner,
    ownerMinGamesUsed,
    usedFallbackOwnerFloor,
  }
}

export const friendHeroOutperformPlugin: StatsPluginDefinition = {
  id: "hex.friend-hero-outperform",
  title: "爱玩英雄在朋友手里更强",
  description: "统计每位开黑成员爱玩的英雄在同车朋友手里（使用 >5 局）胜率更高的反差榜单",
  category: "squad",
  tabGroup: "squad",
  defaultEnabled: true,
  order: 125,
  fullWidth: true,
  compute(ctx) {
    if (!ctx.games.length) return null

    const sq = collectSquadAnalysis(ctx)
    if (!sq.friends.length) {
      return {
        kicker: "开黑反差榜 · 朋友使用 >5 局",
        headline: "谁爱玩的英雄，在朋友手里胜率更高？",
        subtitle: "填入开黑好友后自动比对每位成员的常用英雄与同车朋友胜率（朋友场次需 >5 局）",
        blocks: [
          {
            type: "notice",
            text: "请在上方「开黑好友」输入框填入好友 Riot ID（逗号分隔）后解锁此榜单。",
            tone: "purple",
          },
        ],
      }
    }

    const result = computeFriendOutperformsFavHeroes(
      sq.activeMembers,
      sq.memberNames,
      sq.memberHero,
    )

    const blocks: PluginBlock[] = []

    if (result.entries.length) {
      const top = result.entries[0]
      const topHeroName = championName(ctx.champions, top.championId)

      const victimCounts = new Map<string, { name: string; count: number; maxLead: number }>()
      const carryCounts = new Map<string, { name: string; count: number; maxLead: number }>()
      for (const item of result.entries) {
        const v = victimCounts.get(item.ownerMid) || {
          name: item.ownerName,
          count: 0,
          maxLead: 0,
        }
        v.count += 1
        v.maxLead = Math.max(v.maxLead, item.lead)
        victimCounts.set(item.ownerMid, v)

        const c = carryCounts.get(item.friendMid) || {
          name: item.friendName,
          count: 0,
          maxLead: 0,
        }
        c.count += 1
        c.maxLead = Math.max(c.maxLead, item.lead)
        carryCounts.set(item.friendMid, c)
      }

      const topVictim = [...victimCounts.values()].sort(
        (a, b) => b.count - a.count || b.maxLead - a.maxLead,
      )[0]
      const topCarry = [...carryCounts.values()].sort(
        (a, b) => b.count - a.count || b.maxLead - a.maxLead,
      )[0]

      const summaryItems: MetricItem[] = [
        {
          label: "最大胜率反差",
          value: `+${(top.lead * 100).toFixed(1)}%`,
          sub: `${topHeroName} · ${top.ownerName} ${pct(top.ownerWr)}(${top.ownerGames}局) vs ${top.friendName} ${pct(top.friendWr)}(${top.friendGames}局)`,
          championId: top.championId,
          tone: top.lead >= 0.15 ? "red" : "amber",
          action: {
            drilldown: {
              title: `${top.friendName} · ${topHeroName} 同车对局（${top.friendGames} 局）`,
              subtitle: `对比 ${top.ownerName}（第${top.ownerFavRank}爱玩 · ${top.ownerGames}局 · ${pct(top.ownerWr)}），胜率领先 +${(top.lead * 100).toFixed(1)}%`,
              matches: top.friendMatches,
            },
          },
        },
        {
          label: "最扎心原主人",
          value: topVictim ? `${topVictim.name}` : "—",
          sub: topVictim
            ? `${topVictim.count} 个爱玩英雄被朋友胜率反超（最高差 +${(topVictim.maxLead * 100).toFixed(1)}%）`
            : "暂无样本",
          tone: "purple",
        },
        {
          label: "车队真正主人",
          value: topCarry ? `${topCarry.name}` : "—",
          sub: topCarry
            ? `在队友爱玩英雄上反超 ${topCarry.count} 次（最高领先 +${(topCarry.maxLead * 100).toFixed(1)}%）`
            : "暂无样本",
          tone: "green",
        },
      ]

      blocks.push({
        type: "metrics",
        columns: 3,
        items: summaryItems,
      })
    }

    const toRankRow = (e: FriendOutperformEntry, idx: number, includeOwnerInTitle: boolean): RankRow => {
      const heroName = championName(ctx.champions, e.championId)
      const extraText =
        e.otherHigherFriendCount > 0 ? ` · 另有 ${e.otherHigherFriendCount} 位朋友也更高` : ""
      return {
        rank: idx + 1,
        championId: e.championId,
        title: includeOwnerInTitle
          ? `${heroName} · ${e.ownerName}爱玩 → ${e.friendName}更强`
          : heroName,
        subtitle: includeOwnerInTitle
          ? `${e.ownerName}第${e.ownerFavRank}爱玩 ${pct(e.ownerWr)}(${e.ownerGames}局) vs 朋友${e.friendName} ${pct(e.friendWr)}(${e.friendGames}局)${extraText}`
          : `本人第${e.ownerFavRank}爱玩 ${pct(e.ownerWr)}(${e.ownerGames}局) vs 朋友「${e.friendName}」${pct(e.friendWr)}(${e.friendGames}局)${extraText}`,
        value: `+${(e.lead * 100).toFixed(1)}%`,
        valueSub: "朋友胜率领先",
        badge: includeOwnerInTitle
          ? `${e.friendName} ${pct(e.friendWr, 0)}`
          : `${e.friendName}更强`,
        badgeTone: includeOwnerInTitle ? wrTone(e.friendWr) : e.lead >= 0.15 ? "red" : "amber",
        barPct: Math.max(18, Math.min(100, Math.round(e.lead * 240))),
        tone: e.lead >= 0.15 ? "red" : "amber",
        action: {
          drilldown: {
            title: `${e.friendName} 使用「${heroName}」的同车对局（${e.friendGames} 局 · 胜率 ${pct(e.friendWr)}）`,
            subtitle: `对比 ${e.ownerName}（第${e.ownerFavRank}爱玩 · ${e.ownerGames}局 · 胜率 ${pct(e.ownerWr)}），朋友胜率领先 +${(e.lead * 100).toFixed(1)}%`,
            matches: e.friendMatches,
          },
        },
      }
    }

    const emptyTip = `暂无满足条件的反差英雄（需原主人常用 ≥${result.ownerMinGamesUsed} 局，且同车朋友使用 >${FRIEND_OUTPERFORM_MIN_GAMES_EXCLUSIVE} 局并胜率更高）`

    const tabs = [
      {
        key: "__all__",
        label: "全车队总榜",
        count: result.entries.length,
        blocks: [
          {
            type: "rankList" as const,
            rows: result.entries.slice(0, 10).map((e, i) => toRankRow(e, i, true)),
            emptyText: emptyTip,
          },
        ],
      },
      ...sq.activeMembers.map((mid) => {
        const list = result.byOwner[mid] || []
        return {
          key: mid,
          label: sq.memberNames[mid] || mid,
          count: list.length,
          blocks: [
            {
              type: "rankList" as const,
              rows: list.slice(0, 8).map((e, i) => toRankRow(e, i, false)),
              emptyText: `${sq.memberNames[mid] || mid} 爱玩的英雄暂未被朋友（>${FRIEND_OUTPERFORM_MIN_GAMES_EXCLUSIVE} 局）反超胜率`,
            },
          ],
        }
      }),
    ]

    blocks.push({
      type: "tabs",
      id: "friend-hero-outperform-tabs",
      scrollable: true,
      defaultKey: "__all__",
      tabs,
    })

    const ownerFloorNote = result.usedFallbackOwnerFloor
      ? `原主人常用 Top ${OWNER_FAV_TOP_LIMIT} 且 ≥${result.ownerMinGamesUsed} 局（当前样本较少，已自动放宽原主人场次门槛）`
      : `原主人常用 Top ${OWNER_FAV_TOP_LIMIT} 且 ≥${result.ownerMinGamesUsed} 局`

    return {
      kicker: "开黑反差榜 · 谁才是英雄真主人",
      headline: "谁爱玩的英雄，在朋友手里胜率更高？",
      subtitle: `${ownerFloorNote}；朋友使用严格 >${FRIEND_OUTPERFORM_MIN_GAMES_EXCLUSIVE} 局（≥${FRIEND_OUTPERFORM_MIN_GAMES_EXCLUSIVE + 1} 局）且胜率更高，点击任意行查看朋友对局`,
      blocks,
    }
  },
}
