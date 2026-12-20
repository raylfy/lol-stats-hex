import type { RecentGame, RecentGameParticipantRecord } from "../../types"
import type { HexVersionFilter, StatsPluginContext, Tone } from "../types"
import {
  classifyHexVersion,
  extractBootId,
  isDamageRole,
  isManualFriendName,
  isNonTankRole,
  matchHeroRole,
} from "./hexMeta"

export function isValidHexMatch(game: RecentGame): boolean {
  if (game.gameDuration < 180) return false
  const parts = game.matchParticipants || []
  const earlySurr =
    Boolean(game.gameEndedInEarlySurrender) ||
    Boolean(game.teamEarlySurrendered) ||
    parts.some((p) => p.gameEndedInEarlySurrender || p.teamEarlySurrendered)
  if (earlySurr) return false
  const afkSurr =
    game.gameDuration < 480 &&
    (Boolean(game.gameEndedInSurrender) || parts.some((p) => p.gameEndedInSurrender))
  if (afkSurr) return false
  return true
}

export function filterGamesByHexVersion(
  games: RecentGame[],
  version: HexVersionFilter,
): RecentGame[] {
  const valid = games.filter(isValidHexMatch)
  if (version === "all") return valid
  return valid.filter((g) => classifyHexVersion(g.gameCreation) === version)
}

export function pct(ratio: number, digits = 1): string {
  if (!Number.isFinite(ratio)) return "0%"
  return `${(ratio * 100).toFixed(digits)}%`
}

export function wrTone(ratio: number): Tone {
  if (ratio >= 0.55) return "green"
  if (ratio <= 0.45) return "red"
  return "accent"
}

export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}分${String(r).padStart(2, "0")}秒`
}

export function fmtMonthKey(tsMs: number): string {
  const d = new Date(tsMs)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}

export function fmtMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-")
  return `${y}年${Number(m)}月`
}

export function fmtDateKey(tsMs: number): string {
  const d = new Date(tsMs)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function fmtShortDateTime(tsMs: number): string {
  const d = new Date(tsMs)
  const mm = d.getMonth() + 1
  const dd = d.getDate()
  const hh = String(d.getHours()).padStart(2, "0")
  const mi = String(d.getMinutes()).padStart(2, "0")
  return `${mm}月${dd}日 ${hh}:${mi}`
}

export function dmgShareOf(g: RecentGame): number | null {
  return g.teamDamageToChampions > 0
    ? g.damageToChampions / g.teamDamageToChampions
    : null
}

export function goldShareOf(g: RecentGame): number | null {
  return g.teamGoldEarned > 0 ? g.goldEarned / g.teamGoldEarned : null
}

export function dmgConversionOf(g: RecentGame): number | null {
  const ds = dmgShareOf(g)
  const gs = goldShareOf(g)
  if (ds === null || gs === null || gs <= 0) return null
  return ds / gs
}

export function playerDisplayName(p: RecentGameParticipantRecord): string {
  if (p.gameName && p.tagLine) return `${p.gameName}#${p.tagLine}`
  if (p.summonerName) return p.summonerName
  return p.gameName || "神秘玩家"
}

export function shortNameOf(p: RecentGameParticipantRecord): string {
  const full = playerDisplayName(p)
  return full.split("#")[0]?.trim() || full
}

export function sameSide(owner: RecentGame, p: RecentGameParticipantRecord): boolean {
  if (owner.playerSubteamId && p.playerSubteamId) {
    return owner.playerSubteamId === p.playerSubteamId
  }
  return owner.teamId === p.teamId
}

export function isOwnerParticipant(
  p: RecentGameParticipantRecord,
  ownerPuuid: string,
): boolean {
  if (p.isOwner) return true
  if (ownerPuuid && p.puuid) {
    return p.puuid.toLowerCase() === ownerPuuid.toLowerCase()
  }
  return false
}

export function damageRankInTeam(game: RecentGame, targetDmg: number, targetTeamId: number): number {
  const teammates = (game.matchParticipants || []).filter((p) => p.teamId === targetTeamId)
  if (!teammates.length) return 3
  const sorted = [...teammates].sort((a, b) => b.damageToChampions - a.damageToChampions)
  const idx = sorted.findIndex((p) => p.damageToChampions <= targetDmg)
  return idx >= 0 ? idx + 1 : sorted.length
}

export function executionsOf(p: RecentGame): number {
  if (p.deathsByEnemyChamps == null) return 0
  return Math.max(0, p.deaths - p.deathsByEnemyChamps)
}

export interface SquadMemberAgg {
  mid: string
  name: string
  games: number
  wins: number
  boots: Record<number, number>
  bootGames: number
  noBootGames: number
  noBootMatches: RecentGame[]
  lifeSum: number
  maxLife: number
  maxLifeMatch: RecentGame | null
  maxLifeHero: number
  godlikeGames: number
  godlikeMatches: RecentGame[]
  pentas: number
  pentaMatches: RecentGame[]
  killsSum: number
  maxKills: number
  maxKillsMatch: RecentGame | null
  bdmgSum: number
  bdmgMax: number
  bdmgMaxMatch: RecentGame | null
  assists: number
  maxAssist: number
  maxAssistMatch: RecentGame | null
  execs: number
  execMatches: RecentGame[]
  deadSum: number
  maxDead: number
  maxDeadMatch: RecentGame | null
  goldSum: number
  goldMax: number
  goldMaxMatch: RecentGame | null
  unspentSum: number
  spendNum: number
  spendDen: number
  pings: number
  qpings: number
  maxPing: number
  maxPingMatch: RecentGame | null
  sdhp: number
  sdhpMatches: RecentGame[]
  shit: number
  /** 仅计输出与软辅（排除坦克）的躲避技能 */
  sdog: number
  sdogN: number
  casts: number
  maxCast: number
  maxCastMatch: RecentGame | null
  leechCount: number
  leechMatches: RecentGame[]
  dmgWinGames: number
}

export interface SquadFriendBucket {
  pid: string
  name: string
  games: number
  wins: number
  matches: RecentGame[]
  heroes: Record<number, { championId: number; games: number; wins: number; matches: RecentGame[] }>
}

export interface SquadAnalysisBundle {
  partyGames: RecentGame[]
  soloGames: RecentGame[]
  friends: SquadFriendBucket[]
  activeMembers: string[]
  memberNames: Record<string, string>
  squadList: (SquadMemberAgg & {
    favBoot: { id: number; count: number; rate: number } | null
    noBootRate: number
    avgLife: number
    avgKills: number
    avgBdmg: number
    avgAssists: number
    avgDead: number
    avgGold: number
    avgUnspent: number
    spendRate: number
    avgPings: number
    avgShit: number
    avgSdog: number
    avgCasts: number
    leechRate: number
  })[]
  premadeFavTop5: { championId: number; games: number; wins: number; matches: RecentGame[] }[]
  memberHero: Record<string, Record<number, { games: number; wins: number; matches: RecentGame[] }>>
  memberAug: Record<string, Record<number, { games: number; wins: number; matches: RecentGame[] }>>
}

const squadCache = new WeakMap<RecentGame[], { key: string; bundle: SquadAnalysisBundle }>()

export function collectSquadAnalysis(ctx: StatsPluginContext): SquadAnalysisBundle {
  const cacheKey = `${ctx.ownerPuuid}|${ctx.manualFriends.join(",")}`
  const cached = squadCache.get(ctx.games)
  if (cached && cached.key === cacheKey) return cached.bundle

  const selfShort = (ctx.ownerLabel.split("#")[0]?.trim() || ctx.ownerLabel || "你") + "（你）"
  const memberNames: Record<string, string> = { __self__: selfShort }
  const friendMap: Record<string, SquadFriendBucket> = {}
  const premadeAllHeroes: Record<number, { championId: number; games: number; wins: number; matches: RecentGame[] }> = {}
  const memberHero: SquadAnalysisBundle["memberHero"] = { __self__: {} }
  const memberAug: SquadAnalysisBundle["memberAug"] = { __self__: {} }
  const partyGames: RecentGame[] = []
  const soloGames: RecentGame[] = []

  const mkMem = (mid: string, name: string): SquadMemberAgg => ({
    mid,
    name,
    games: 0,
    wins: 0,
    boots: {},
    bootGames: 0,
    noBootGames: 0,
    noBootMatches: [],
    lifeSum: 0,
    maxLife: 0,
    maxLifeMatch: null,
    maxLifeHero: 0,
    godlikeGames: 0,
    godlikeMatches: [],
    pentas: 0,
    pentaMatches: [],
    killsSum: 0,
    maxKills: 0,
    maxKillsMatch: null,
    bdmgSum: 0,
    bdmgMax: 0,
    bdmgMaxMatch: null,
    assists: 0,
    maxAssist: 0,
    maxAssistMatch: null,
    execs: 0,
    execMatches: [],
    deadSum: 0,
    maxDead: 0,
    maxDeadMatch: null,
    goldSum: 0,
    goldMax: 0,
    goldMaxMatch: null,
    unspentSum: 0,
    spendNum: 0,
    spendDen: 0,
    pings: 0,
    qpings: 0,
    maxPing: 0,
    maxPingMatch: null,
    sdhp: 0,
    sdhpMatches: [],
    shit: 0,
    sdog: 0,
    sdogN: 0,
    casts: 0,
    maxCast: 0,
    maxCastMatch: null,
    leechCount: 0,
    leechMatches: [],
    dmgWinGames: 0,
  })

  const squadMap: Record<string, SquadMemberAgg> = {
    __self__: mkMem("__self__", selfShort),
  }

  const recordPerf = (mid: string, game: RecentGame, perf: RecentGame) => {
    if (!squadMap[mid]) squadMap[mid] = mkMem(mid, memberNames[mid] || mid)
    const sq = squadMap[mid]
    sq.games += 1
    if (game.win) sq.wins += 1

    const role = matchHeroRole(
      perf.championId,
      perf.itemIds,
      perf.magicDamageDealtToChampions || 0,
      perf.physicalDamageDealtToChampions || 0,
      ctx.champions,
      ctx.itemMap,
    )

    const boot = extractBootId(perf.itemIds, ctx.itemMap)
    if (boot) {
      sq.bootGames += 1
      sq.boots[boot] = (sq.boots[boot] || 0) + 1
    } else {
      sq.noBootGames += 1
      sq.noBootMatches.push(game)
    }

    const life = perf.longestTimeSpentLiving || 0
    sq.lifeSum += life
    if (life > sq.maxLife) {
      sq.maxLife = life
      sq.maxLifeMatch = game
      sq.maxLifeHero = perf.championId
    }
    if ((perf.largestKillingSpree || 0) >= 8) {
      sq.godlikeGames += 1
      sq.godlikeMatches.push(game)
    }
    if ((perf.pentaKills || 0) > 0) {
      sq.pentas += perf.pentaKills || 0
      sq.pentaMatches.push(game)
    }

    const k = perf.kills || 0
    sq.killsSum += k
    if (k > sq.maxKills) {
      sq.maxKills = k
      sq.maxKillsMatch = game
    }

    const bdmg = perf.damageDealtToBuildings || 0
    sq.bdmgSum += bdmg
    if (bdmg > sq.bdmgMax) {
      sq.bdmgMax = bdmg
      sq.bdmgMaxMatch = game
    }

    sq.assists += perf.assists || 0
    if (perf.assists > sq.maxAssist) {
      sq.maxAssist = perf.assists
      sq.maxAssistMatch = game
    }

    const exec = executionsOf(perf)
    if (exec > 0) {
      sq.execs += exec
      sq.execMatches.push(game)
    }

    const dead = perf.totalTimeSpentDead || 0
    sq.deadSum += dead
    if (dead > sq.maxDead) {
      sq.maxDead = dead
      sq.maxDeadMatch = game
    }

    const gold = perf.goldEarned || 0
    const spent = perf.goldSpent || 0
    sq.goldSum += gold
    if (gold > sq.goldMax) {
      sq.goldMax = gold
      sq.goldMaxMatch = game
    }
    if (gold > 0 && spent > 0) {
      sq.unspentSum += Math.max(0, gold - spent)
      sq.spendNum += Math.min(gold, spent)
      sq.spendDen += gold
    }

    const pings = perf.totalPings || 0
    sq.pings += pings
    sq.qpings += perf.enemyMissingPings || 0
    if (pings > sq.maxPing) {
      sq.maxPing = pings
      sq.maxPingMatch = game
    }

    const sdhp = perf.survivedSingleDigitHpCount || 0
    if (sdhp > 0) {
      sq.sdhp += sdhp
      sq.sdhpMatches.push(game)
    }

    sq.shit += perf.skillshotsHit || 0
    // 走位艺术家只计算输出以及软辅位置（排除坦克）
    if (isNonTankRole(role)) {
      sq.sdog += perf.skillshotsDodged || 0
      sq.sdogN += 1
    }

    const casts = perf.totalSpellCasts || 0
    sq.casts += casts
    if (casts > sq.maxCast) {
      sq.maxCast = casts
      sq.maxCastMatch = game
    }

    // 躺赢判定：赢了 + 输出位（排除坦克和软辅）+（队内伤害倒数第一 或 伤占 < 12%）
    if (game.win && isDamageRole(role)) {
      sq.dmgWinGames += 1
      const drk = damageRankInTeam(game, perf.damageToChampions, perf.teamId)
      const ds = dmgShareOf(perf)
      if (drk >= 5 || (ds !== null && ds < 0.12)) {
        sq.leechCount += 1
        sq.leechMatches.push(game)
      }
    }
  }

  for (const game of ctx.games) {
    const parts = game.matchParticipants || []
    // 仅计算用户手动输入的开黑好友！
    const manualMates = parts.filter(
      (p) =>
        !isOwnerParticipant(p, ctx.ownerPuuid) &&
        sameSide(game, p) &&
        isManualFriendName(playerDisplayName(p), ctx.manualFriends),
    )

    if (manualMates.length) partyGames.push(game)
    else soloGames.push(game)

    recordPerf("__self__", game, game)

    const sh = memberHero.__self__[game.championId] || { games: 0, wins: 0, matches: [] }
    sh.games += 1
    sh.wins += game.win ? 1 : 0
    sh.matches.push(game)
    memberHero.__self__[game.championId] = sh

    for (const aid of game.augmentIds || []) {
      if (!aid) continue
      const sa = memberAug.__self__[aid] || { games: 0, wins: 0, matches: [] }
      sa.games += 1
      sa.wins += game.win ? 1 : 0
      sa.matches.push(game)
      memberAug.__self__[aid] = sa
    }

    for (const p of manualMates) {
      const pid = p.puuid || playerDisplayName(p)
      const sname = shortNameOf(p)
      memberNames[pid] = sname
      if (!friendMap[pid]) {
        friendMap[pid] = {
          pid,
          name: sname,
          games: 0,
          wins: 0,
          matches: [],
          heroes: {},
        }
      }
      const fb = friendMap[pid]
      fb.games += 1
      fb.wins += game.win ? 1 : 0
      fb.matches.push(game)

      if (p.championId) {
        const fh = fb.heroes[p.championId] || {
          championId: p.championId,
          games: 0,
          wins: 0,
          matches: [],
        }
        fh.games += 1
        fh.wins += game.win ? 1 : 0
        fh.matches.push(game)
        fb.heroes[p.championId] = fh

        const pah = premadeAllHeroes[p.championId] || {
          championId: p.championId,
          games: 0,
          wins: 0,
          matches: [],
        }
        pah.games += 1
        pah.wins += game.win ? 1 : 0
        pah.matches.push(game)
        premadeAllHeroes[p.championId] = pah

        if (!memberHero[pid]) memberHero[pid] = {}
        const mh = memberHero[pid][p.championId] || { games: 0, wins: 0, matches: [] }
        mh.games += 1
        mh.wins += game.win ? 1 : 0
        mh.matches.push(game)
        memberHero[pid][p.championId] = mh
      }

      for (const aid of p.augmentIds || []) {
        if (!aid) continue
        if (!memberAug[pid]) memberAug[pid] = {}
        const ma = memberAug[pid][aid] || { games: 0, wins: 0, matches: [] }
        ma.games += 1
        ma.wins += game.win ? 1 : 0
        ma.matches.push(game)
        memberAug[pid][aid] = ma
      }

      recordPerf(pid, game, p)
    }
  }

  const friends = Object.values(friendMap).sort(
    (a, b) => b.games - a.games || b.wins - a.wins,
  )
  const activeMembers = ["__self__", ...friends.map((f) => f.pid)]
  const squadList = activeMembers.map((mid) => {
    const sq = squadMap[mid] || mkMem(mid, memberNames[mid] || mid)
    const favEntry = Object.entries(sq.boots).sort((a, b) => b[1] - a[1])[0]
    return {
      ...sq,
      favBoot: favEntry
        ? {
            id: Number(favEntry[0]),
            count: favEntry[1],
            rate: favEntry[1] / Math.max(1, sq.games),
          }
        : null,
      noBootRate: sq.noBootGames / Math.max(1, sq.games),
      avgLife: sq.games ? sq.lifeSum / sq.games : 0,
      avgKills: sq.games ? sq.killsSum / sq.games : 0,
      avgBdmg: sq.games ? sq.bdmgSum / sq.games : 0,
      avgAssists: sq.games ? sq.assists / sq.games : 0,
      avgDead: sq.games ? sq.deadSum / sq.games : 0,
      avgGold: sq.games ? sq.goldSum / sq.games : 0,
      avgUnspent: sq.spendDen ? sq.unspentSum / Math.max(1, sq.games) : 999999,
      spendRate: sq.spendDen ? sq.spendNum / sq.spendDen : 0,
      avgPings: sq.games ? sq.pings / sq.games : 0,
      avgShit: sq.games ? sq.shit / sq.games : 0,
      avgSdog: sq.sdogN ? sq.sdog / sq.sdogN : 0,
      avgCasts: sq.games ? sq.casts / sq.games : 0,
      leechRate: sq.dmgWinGames ? sq.leechCount / sq.dmgWinGames : 0,
    }
  })

  const premadeFavTop5 = Object.values(premadeAllHeroes)
    .sort((a, b) => b.games - a.games || b.wins - a.wins)
    .slice(0, 5)

  const bundle: SquadAnalysisBundle = {
    partyGames,
    soloGames,
    friends,
    activeMembers,
    memberNames,
    squadList,
    premadeFavTop5,
    memberHero,
    memberAug,
  }
  squadCache.set(ctx.games, { key: cacheKey, bundle })
  return bundle
}
