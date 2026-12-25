<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue"
import { ArrowDown, ArrowUp, RotateCcw, SlidersHorizontal, Users } from "lucide-vue-next"
import { HERO_ROLE_OPTIONS, heroRoleOverridesVersion } from "../../heroRoleOverrides"
import type {
  ChampionSummaryItem,
  GameAssetBundle,
  GameAssetEntry,
  OpenMatchPayload,
  PlayerStatsResponse,
  RecentGame,
} from "../../types"
import {
  loadManualFriendsRaw,
  loadPluginUserConfig,
  saveManualFriendsRaw,
  savePluginUserConfig,
  STATS_PLUGINS,
} from "../registry"
import { getHexBaseline, loadHexBaseline } from "../shared/baseline"
import { HEX_VERSION_ORDER, parseManualFriends } from "../shared/hexMeta"
import { filterGamesByHexVersion } from "../shared/matchUtils"
import type {
  BlockAction,
  DrilldownRequest,
  HexVersionFilter,
  PluginUserConfigItem,
  StatsPluginCategory,
  StatsPluginContext,
  StatsPluginDefinition,
  StatsPluginRenderData,
} from "../types"
import PluginBlockView from "./PluginBlockView.vue"
import PluginDrilldownDrawer from "./PluginDrilldownDrawer.vue"

const AVG_CONV_ROLES_STORAGE_KEY = "lol-stats.hex-plugins.avg-conv-roles.v1"
const ALL_ROLE_LABELS = HERO_ROLE_OPTIONS.map((o) => o.label)

function loadAvgConvRoles(): string[] {
  try {
    const raw = localStorage.getItem(AVG_CONV_ROLES_STORAGE_KEY)
    if (!raw) return [...ALL_ROLE_LABELS]
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return [...ALL_ROLE_LABELS]
    const valid = parsed.filter((x): x is string => typeof x === "string" && ALL_ROLE_LABELS.includes(x))
    return valid.length ? valid : [...ALL_ROLE_LABELS]
  } catch {
    return [...ALL_ROLE_LABELS]
  }
}

const props = withDefaults(
  defineProps<{
    mode?: "deep" | "squad"
    versionFilter?: HexVersionFilter
    stats: PlayerStatsResponse | null
    champions: Record<number, ChampionSummaryItem>
    gameAssets: GameAssetBundle
    sgpServerId?: string
    ownerLabel: string
    ownerPuuid?: string
  }>(),
  {
    mode: "deep",
    versionFilter: "all",
  },
)

const emit = defineEmits<{
  openMatch: [payload: OpenMatchPayload]
  "update:versionFilter": [version: HexVersionFilter]
}>()

const internalVersion = ref<HexVersionFilter>(props.versionFilter)
const categoryFilter = ref<"all" | StatsPluginCategory>("all")
const hexOnly = ref(true)
const managerOpen = ref(false)
const manualFriendsInput = ref(loadManualFriendsRaw())
const debouncedFriendsRaw = ref(manualFriendsInput.value)
const avgConversionRoles = ref<string[]>(loadAvgConvRoles())
const pluginConfig = ref<PluginUserConfigItem[]>(loadPluginUserConfig())
const activeDrilldown = ref<DrilldownRequest | null>(null)
const baseline = shallowRef(getHexBaseline())
let friendsDebounceTimer: number | null = null

onMounted(() => {
  void loadHexBaseline().then((data) => {
    baseline.value = data
  })
})

onBeforeUnmount(() => {
  if (friendsDebounceTimer !== null) {
    window.clearTimeout(friendsDebounceTimer)
    friendsDebounceTimer = null
  }
})

watch(
  () => props.versionFilter,
  (val) => {
    internalVersion.value = val
  },
)

watch(
  () => props.ownerPuuid || props.stats?.summoner.puuid || "",
  () => {
    activeDrilldown.value = null
  },
)

watch(
  () => props.mode,
  () => {
    categoryFilter.value = "all"
    managerOpen.value = false
  },
)

watch(manualFriendsInput, (val) => {
  if (friendsDebounceTimer !== null) window.clearTimeout(friendsDebounceTimer)
  friendsDebounceTimer = window.setTimeout(() => {
    friendsDebounceTimer = null
    debouncedFriendsRaw.value = val
    saveManualFriendsRaw(val)
  }, 250)
})

function setVersion(v: HexVersionFilter) {
  internalVersion.value = v
  emit("update:versionFilter", v)
}

function updateAvgConversionRoles(next: string[]) {
  const valid = next.filter((x) => ALL_ROLE_LABELS.includes(x))
  avgConversionRoles.value = valid.length ? valid : [...ALL_ROLE_LABELS]
  try {
    localStorage.setItem(AVG_CONV_ROLES_STORAGE_KEY, JSON.stringify(avgConversionRoles.value))
  } catch {
    // 忽略存储异常
  }
}

const manualFriends = computed(() => parseManualFriends(debouncedFriendsRaw.value))

const itemMap = computed(() =>
  props.gameAssets.items.reduce<Record<number, GameAssetEntry>>((acc, e) => {
    if (e.id > 0) acc[e.id] = e
    return acc
  }, {}),
)

const spellMap = computed(() =>
  props.gameAssets.summonerSpells.reduce<Record<number, GameAssetEntry>>((acc, e) => {
    if (e.id > 0) acc[e.id] = e
    return acc
  }, {}),
)

const augmentMap = computed(() => {
  const acc: Record<number, GameAssetEntry> = {}
  for (const e of props.gameAssets.perks) if (e.id > 0) acc[e.id] = e
  for (const e of props.gameAssets.augments) if (e.id > 0) acc[e.id] = e
  return acc
})

const scopedSourceGames = computed<RecentGame[]>(() => {
  const all = props.stats?.recentGames || []
  if (!hexOnly.value) return all
  return all.filter((g) => g.queueId === 2400)
})

const allValidGames = computed(() => filterGamesByHexVersion(scopedSourceGames.value, "all"))
const filteredGames = computed(() =>
  filterGamesByHexVersion(scopedSourceGames.value, internalVersion.value),
)

const pluginContext = computed<StatsPluginContext>(() => {
  void heroRoleOverridesVersion.value
  return {
    games: filteredGames.value,
    allGames: allValidGames.value,
    versionFilter: internalVersion.value,
    ownerPuuid: props.ownerPuuid || props.stats?.summoner.puuid || "",
    ownerLabel: props.ownerLabel,
    champions: props.champions,
    gameAssets: props.gameAssets,
    itemMap: itemMap.value,
    augmentMap: augmentMap.value,
    spellMap: spellMap.value,
    baseline: baseline.value,
    manualFriends: manualFriends.value,
    avgConversionRoles: avgConversionRoles.value,
    openMatch(game: RecentGame) {
      emit("openMatch", {
        game,
        ownerLabel: props.ownerLabel,
        ownerPuuid: props.ownerPuuid || props.stats?.summoner.puuid,
        sgpServerId: props.sgpServerId,
      })
    },
    openDrilldown(request: DrilldownRequest) {
      activeDrilldown.value = request
    },
    setVersionFilter(v: HexVersionFilter) {
      setVersion(v)
    },
  }
})

const pluginById = new Map<string, StatsPluginDefinition>(
  STATS_PLUGINS.map((p) => [p.id, p]),
)

const modeOrderedPlugins = computed(() =>
  pluginConfig.value
    .map((cfg) => {
      const def = pluginById.get(cfg.id)
      if (!def) return null
      const group = def.tabGroup || "deep"
      if (group !== props.mode) return null
      return { cfg, def }
    })
    .filter((x): x is { cfg: PluginUserConfigItem; def: StatsPluginDefinition } => Boolean(x)),
)

interface PluginMemoEntry {
  games: RecentGame[]
  allGames: RecentGame[]
  versionFilter: HexVersionFilter
  ownerPuuid: string
  ownerLabel: string
  champions: Record<number, ChampionSummaryItem>
  gameAssets: GameAssetBundle
  baseline: StatsPluginContext["baseline"]
  roleVersion: number
  friendsKey: string
  avgRolesKey: string
  data: StatsPluginRenderData | null
}
const pluginRenderCache = new Map<string, PluginMemoEntry>()

const renderedCards = computed(() => {
  const ctx = pluginContext.value
  const roleVersion = heroRoleOverridesVersion.value
  const friendsKey = ctx.manualFriends.join(",")
  const avgRolesKey = ctx.avgConversionRoles.join(",")
  const out: { def: StatsPluginDefinition; data: StatsPluginRenderData }[] = []
  for (const { cfg, def } of modeOrderedPlugins.value) {
    if (!cfg.enabled) continue
    if (props.mode === "deep" && categoryFilter.value !== "all" && def.category !== categoryFilter.value) {
      continue
    }
    const prev = pluginRenderCache.get(def.id)
    const needsFriends = def.tabGroup === "squad"
    const needsAvgRoles = def.id === "hex.version-overview"
    const cacheHit =
      prev &&
      prev.games === ctx.games &&
      prev.allGames === ctx.allGames &&
      prev.versionFilter === ctx.versionFilter &&
      prev.ownerPuuid === ctx.ownerPuuid &&
      prev.ownerLabel === ctx.ownerLabel &&
      prev.champions === ctx.champions &&
      prev.gameAssets === ctx.gameAssets &&
      prev.baseline === ctx.baseline &&
      prev.roleVersion === roleVersion &&
      (!needsFriends || prev.friendsKey === friendsKey) &&
      (!needsAvgRoles || prev.avgRolesKey === avgRolesKey)

    let data: StatsPluginRenderData | null
    if (cacheHit) {
      data = prev.data
    } else {
      data = def.compute(ctx)
      pluginRenderCache.set(def.id, {
        games: ctx.games,
        allGames: ctx.allGames,
        versionFilter: ctx.versionFilter,
        ownerPuuid: ctx.ownerPuuid,
        ownerLabel: ctx.ownerLabel,
        champions: ctx.champions,
        gameAssets: ctx.gameAssets,
        baseline: ctx.baseline,
        roleVersion,
        friendsKey,
        avgRolesKey,
        data,
      })
    }
    if (data) out.push({ def, data })
  }
  return out
})

const deepCategoryOptions: { key: "all" | StatsPluginCategory; label: string }[] = [
  { key: "all", label: "全部模块" },
  { key: "overview", label: "总览" },
  { key: "heroes", label: "英雄" },
  { key: "builds", label: "出装" },
  { key: "hex", label: "海克斯" },
  { key: "fun", label: "趣味整活" },
]

function togglePlugin(id: string) {
  pluginConfig.value = pluginConfig.value.map((item) =>
    item.id === id ? { ...item, enabled: !item.enabled } : item,
  )
  savePluginUserConfig(pluginConfig.value)
}

function movePluginInMode(id: string, delta: -1 | 1) {
  const modeIds = modeOrderedPlugins.value.map((x) => x.cfg.id)
  const localIdx = modeIds.indexOf(id)
  const targetLocal = localIdx + delta
  if (localIdx < 0 || targetLocal < 0 || targetLocal >= modeIds.length) return
  const swapId = modeIds[targetLocal]
  const next = [...pluginConfig.value]
  const iA = next.findIndex((x) => x.id === id)
  const iB = next.findIndex((x) => x.id === swapId)
  if (iA < 0 || iB < 0) return
  ;[next[iA], next[iB]] = [next[iB], next[iA]]
  pluginConfig.value = next.map((item, idx) => ({ ...item, order: (idx + 1) * 10 }))
  savePluginUserConfig(pluginConfig.value)
}

function resetPlugins() {
  pluginConfig.value = STATS_PLUGINS.map((p) => ({
    id: p.id,
    enabled: p.defaultEnabled,
    order: p.order,
  }))
  savePluginUserConfig(pluginConfig.value)
}

function handleBlockAction(action: BlockAction) {
  if (action.setVersion) {
    setVersion(action.setVersion)
    return
  }
  if (action.match) {
    pluginContext.value.openMatch(action.match)
    return
  }
  if (action.drilldown) {
    activeDrilldown.value = action.drilldown
  }
}
</script>

<template>
  <section class="plugin-host">
    <header class="host-toolbar sticky-version-bar panel">
      <div class="toolbar-row">
        <div class="version-pills">
          <button
            type="button"
            class="v-pill"
            :class="{ active: internalVersion === 'all' }"
            @click="setVersion('all')"
          >
            全部版本 ({{ allValidGames.length }})
          </button>
          <button
            v-for="ver in HEX_VERSION_ORDER"
            :key="ver"
            type="button"
            class="v-pill"
            :class="{ active: internalVersion === ver }"
            @click="setVersion(ver)"
          >
            海斗 {{ ver }}
          </button>
        </div>

        <div class="toolbar-actions">
          <label class="hex-only-toggle">
            <input v-model="hexOnly" type="checkbox" />
            <span>仅海克斯大乱斗</span>
          </label>
          <button
            type="button"
            class="mgr-btn"
            :class="{ active: managerOpen }"
            @click="managerOpen = !managerOpen"
          >
            <SlidersHorizontal :size="14" />
            插件管理 ({{ modeOrderedPlugins.filter((x) => x.cfg.enabled).length }}/{{ modeOrderedPlugins.length }})
          </button>
        </div>
      </div>

      <div v-if="props.mode === 'deep'" class="toolbar-row secondary">
        <div class="cat-pills">
          <button
            v-for="cat in deepCategoryOptions"
            :key="cat.key"
            type="button"
            class="c-pill"
            :class="{ active: categoryFilter === cat.key }"
            @click="categoryFilter = cat.key"
          >
            {{ cat.label }}
          </button>
        </div>
      </div>

      <div v-else class="toolbar-row secondary squad-bar">
        <label class="friends-box">
          <Users :size="14" />
          <span>开黑好友（仅统计手动输入）</span>
          <input
            v-model="manualFriendsInput"
            type="text"
            placeholder="输入好友 Riot ID，支持逗号/换行分隔，例如：好友A#1234, 好友B#5678"
          />
          <em v-if="manualFriends.length" class="friends-count">已填 {{ manualFriends.length }} 位</em>
        </label>
      </div>

      <section v-if="managerOpen" class="plugin-manager">
        <div class="mgr-head">
          <div>
            <strong>{{ props.mode === "squad" ? "开黑统计插件管理" : "深度统计插件管理" }}（独立解耦 · 单文件热插拔）</strong>
            <span>可自由开关任意统计模块或调整上下顺序，设置自动保存到本地</span>
          </div>
          <button type="button" class="mgr-reset" @click="resetPlugins">
            <RotateCcw :size="13" />
            恢复默认
          </button>
        </div>
        <div class="mgr-list">
          <div
            v-for="({ cfg, def }, idx) in modeOrderedPlugins"
            :key="cfg.id"
            class="mgr-item"
          >
            <label class="mgr-toggle">
              <input
                type="checkbox"
                :checked="cfg.enabled"
                @change="togglePlugin(cfg.id)"
              />
              <div>
                <strong>{{ def.title }}</strong>
                <small>{{ def.description }}</small>
              </div>
            </label>
            <div class="mgr-order">
              <button
                type="button"
                :disabled="idx === 0"
                title="上移"
                @click="movePluginInMode(cfg.id, -1)"
              >
                <ArrowUp :size="13" />
              </button>
              <button
                type="button"
                :disabled="idx === modeOrderedPlugins.length - 1"
                title="下移"
                @click="movePluginInMode(cfg.id, 1)"
              >
                <ArrowDown :size="13" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </header>

    <section v-if="!props.stats || !filteredGames.length" class="panel empty-host">
      <strong>{{ props.stats ? "当前筛选下暂无有效对局" : "正在等待战绩数据加载" }}</strong>
      <span>
        {{
          props.stats
            ? "可切换上方海斗版本或取消勾选「仅海克斯大乱斗」"
            : "加载完成后将按你启用的统计插件展示全部报告，点击任意对局直接打开原生详细战绩"
        }}
      </span>
    </section>

    <div v-else class="plugin-grid">
      <article
        v-for="card in renderedCards"
        :key="card.def.id"
        class="panel plugin-card"
        :class="[`cat-${card.def.category}`, { full: card.def.fullWidth }]"
      >
        <header class="card-head">
          <div class="card-accent-bar" />
          <div v-if="card.data.kicker" class="card-kicker">{{ card.data.kicker }}</div>
          <h3 class="card-title">{{ card.data.headline || card.def.title }}</h3>
          <p v-if="card.data.subtitle" class="card-sub">{{ card.data.subtitle }}</p>
        </header>

        <div class="card-blocks">
          <PluginBlockView
            v-for="(block, bIdx) in card.data.blocks"
            :key="bIdx"
            :block="block"
            :champions="props.champions"
            :item-map="itemMap"
            :augment-map="augmentMap"
            :spell-map="spellMap"
            :avg-conversion-roles="avgConversionRoles"
            @update-avg-conversion-roles="updateAvgConversionRoles"
            @trigger="handleBlockAction"
          />
        </div>

        <footer v-if="card.data.footerNote" class="card-foot">
          {{ card.data.footerNote }}
        </footer>
      </article>
    </div>

    <PluginDrilldownDrawer
      :request="activeDrilldown"
      :champions="props.champions"
      :game-assets="props.gameAssets"
      :sgp-server-id="props.sgpServerId"
      :owner-label="props.ownerLabel"
      :owner-puuid="props.ownerPuuid || props.stats?.summoner.puuid"
      @close="activeDrilldown = null"
      @open-match="emit('openMatch', $event)"
    />
  </section>
</template>

<style scoped>
.plugin-host {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.panel {
  border: 1px solid #d7e4e0;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 4px 16px rgba(22, 54, 48, 0.045);
}

.sticky-version-bar {
  position: sticky;
  top: 34px;
  z-index: 30;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(10px);
  box-shadow: 0 6px 20px rgba(18, 52, 46, 0.08);
}

.host-toolbar {
  padding: 11px 14px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.toolbar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.toolbar-row.secondary {
  padding-top: 8px;
  border-top: 1px dashed #e2ece9;
}

.version-pills,
.cat-pills {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.v-pill,
.c-pill {
  padding: 6px 12px;
  border: 1px solid #d4e3df;
  border-radius: 999px;
  background: #f6faf9;
  color: #36504b;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  transition: all 0.14s ease;
}

.v-pill:hover,
.c-pill:hover {
  border-color: #1f6f62;
  color: #1f6f62;
}

.v-pill.active {
  border-color: #1f6f62;
  background: linear-gradient(135deg, #1f6f62, #298b7b);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(31, 111, 98, 0.24);
}

.c-pill.active {
  border-color: #3b63d4;
  background: #eef3ff;
  color: #2c4fb8;
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.hex-only-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 750;
  color: #3a524e;
  cursor: pointer;
  user-select: none;
}

.hex-only-toggle input {
  accent-color: #1f6f62;
}

.mgr-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border: 1px solid #ceddd9;
  border-radius: 8px;
  background: #f5faf8;
  color: #214e46;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}

.mgr-btn.active {
  border-color: #1f6f62;
  background: #1f6f62;
  color: #ffffff;
}

.squad-bar .friends-box {
  width: 100%;
}

.friends-box {
  flex: 1;
  min-width: 260px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border: 1px solid #d4e3df;
  border-radius: 8px;
  background: #f9fcfb;
  color: #2f4f4a;
  font-size: 12px;
  font-weight: 750;
}

.friends-box input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font-size: 12px;
  color: #172033;
  outline: none;
}

.friends-count {
  padding: 2px 8px;
  border-radius: 999px;
  background: #dff0eb;
  color: #1b5c50;
  font-size: 11px;
  font-style: normal;
  font-weight: 800;
  white-space: nowrap;
}

.plugin-manager {
  padding: 12px;
  border: 1px solid #d8e6e2;
  border-radius: 10px;
  background: #f7fbfa;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mgr-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.mgr-head strong {
  display: block;
  font-size: 13px;
  color: #172033;
}

.mgr-head span {
  font-size: 11px;
  color: #6b7d85;
}

.mgr-reset {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 10px;
  border: 1px solid #cad9d5;
  border-radius: 7px;
  background: #ffffff;
  color: #244f48;
  font-size: 11px;
  font-weight: 800;
  cursor: pointer;
}

.mgr-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 8px;
  max-height: 280px;
  overflow-y: auto;
}

.mgr-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid #dfeae6;
  border-radius: 8px;
  background: #ffffff;
}

.mgr-toggle {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  cursor: pointer;
  min-width: 0;
}

.mgr-toggle input {
  margin-top: 2px;
  accent-color: #1f6f62;
}

.mgr-toggle strong {
  display: block;
  font-size: 12px;
  color: #172033;
}

.mgr-toggle small {
  display: block;
  font-size: 11px;
  color: #74848c;
  line-height: 1.35;
}

.mgr-order {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.mgr-order button {
  padding: 2px 4px;
  border: 1px solid #d4e2de;
  border-radius: 5px;
  background: #f7faf9;
  color: #36504b;
  cursor: pointer;
}

.mgr-order button:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.empty-host {
  padding: 36px 20px;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.empty-host strong {
  font-size: 15px;
  color: #1e3330;
}

.empty-host span {
  font-size: 12px;
  color: #6b7d85;
}

.plugin-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.plugin-card {
  position: relative;
  overflow: visible;
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid #d5e3df;
  background: #ffffff;
  box-shadow: 0 6px 22px rgba(21, 56, 50, 0.055);
  transition: box-shadow 0.16s ease, border-color 0.16s ease;
}

.plugin-card:hover {
  border-color: #bfd7d0;
  box-shadow: 0 10px 26px rgba(21, 56, 50, 0.085);
}

.plugin-card.full {
  grid-column: 1 / -1;
}

.card-accent-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  border-radius: 0;
  pointer-events: none;
  background: linear-gradient(90deg, #1f6f62, #38a895);
}

.plugin-card.cat-overview .card-accent-bar {
  background: linear-gradient(90deg, #1f6f62, #2ea38d);
}
.plugin-card.cat-heroes .card-accent-bar {
  background: linear-gradient(90deg, #3b63d4, #6c7ef8);
}
.plugin-card.cat-builds .card-accent-bar {
  background: linear-gradient(90deg, #0d8274, #14b8a6);
}
.plugin-card.cat-hex .card-accent-bar {
  background: linear-gradient(90deg, #7c3aed, #a855f7);
}
.plugin-card.cat-squad .card-accent-bar {
  background: linear-gradient(90deg, #d97706, #f59e0b);
}
.plugin-card.cat-fun .card-accent-bar {
  background: linear-gradient(90deg, #b832a8, #ec4899);
}

.card-head {
  position: relative;
  overflow: hidden;
  border-top-left-radius: calc(var(--lol-skin-radius, 14px) - 1px);
  border-top-right-radius: calc(var(--lol-skin-radius, 14px) - 1px);
  padding: 17px 18px 12px;
  background: linear-gradient(180deg, #f5faf8 0%, rgba(255, 255, 255, 0) 100%);
  border-bottom: 1px solid #edf3f1;
}

.plugin-card.cat-heroes .card-head {
  background: linear-gradient(180deg, #f4f6ff 0%, rgba(255, 255, 255, 0) 100%);
}
.plugin-card.cat-hex .card-head {
  background: linear-gradient(180deg, #f7f3ff 0%, rgba(255, 255, 255, 0) 100%);
}
.plugin-card.cat-squad .card-head {
  background: linear-gradient(180deg, #fff9ee 0%, rgba(255, 255, 255, 0) 100%);
}
.plugin-card.cat-fun .card-head {
  background: linear-gradient(180deg, #fdf3fb 0%, rgba(255, 255, 255, 0) 100%);
}

.card-kicker {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  background: #e4f2ee;
  color: #195b50;
  font-size: 11px;
  font-weight: 850;
  letter-spacing: 0.02em;
  margin-bottom: 6px;
}

.plugin-card.cat-heroes .card-kicker {
  background: #e7ecff;
  color: #2f52b8;
}
.plugin-card.cat-hex .card-kicker {
  background: #efe7ff;
  color: #6d28d9;
}
.plugin-card.cat-squad .card-kicker {
  background: #fef0d3;
  color: #b45309;
}
.plugin-card.cat-fun .card-kicker {
  background: #fce7f6;
  color: #a21caf;
}

.card-title {
  margin: 0;
  font-size: 18px;
  font-weight: 900;
  color: #16242b;
  line-height: 1.3;
}

.card-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: #62747c;
  line-height: 1.45;
}

.card-blocks {
  padding: 14px 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.card-foot {
  padding: 9px 18px 12px;
  border-top: 1px dashed #e5eeeb;
  font-size: 11px;
  color: #74858d;
}

@media (max-width: 1100px) {
  .plugin-grid {
    grid-template-columns: 1fr;
  }
}
</style>
