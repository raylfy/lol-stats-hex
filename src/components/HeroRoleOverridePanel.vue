<script setup lang="ts">
import { computed, ref } from "vue"
import { RotateCcw, Search, SlidersHorizontal } from "lucide-vue-next"
import {
  clearAllHeroRoleOverrides,
  HERO_ROLE_LABEL_MAP,
  HERO_ROLE_OPTIONS,
  heroRoleOverrides,
  setHeroRoleOverride,
  type HeroRoleOverride,
} from "../heroRoleOverrides"
import type { ChampionSummaryItem } from "../types"
import { championName } from "../utils"
import ChampionAvatar from "./ChampionAvatar.vue"

const props = defineProps<{
  champions: Record<number, ChampionSummaryItem>
}>()

const search = ref("")
const filterMode = ref<"all" | "modified" | HeroRoleOverride>("all")

function defaultRoleOfChampion(champ: ChampionSummaryItem): HeroRoleOverride {
  const roles = (champ.roles || []).map((r) => r.toLowerCase())
  const primary = roles[0] || ""
  const secondary = roles[1] || ""
  if (primary === "marksman") return "adc"
  if (primary === "mage") return "mage"
  if (primary === "support") return "support"
  if (primary === "tank") return secondary === "fighter" ? "bruiser" : "tank"
  if (primary === "fighter" && secondary === "tank") return "bruiser"
  if (primary === "fighter" || primary === "assassin") return "fighterAssassin"
  if (roles.includes("support")) return "support"
  if (roles.includes("mage")) return "mage"
  if (roles.includes("marksman")) return "adc"
  if (roles.includes("tank")) return "tank"
  return "fighterAssassin"
}

const overrideCount = computed(() => Object.keys(heroRoleOverrides.value).length)

const SPECIAL_MODE_ALIAS_RE = /^(Jade_|Ruby_|Strawberry_|TFT|DoomBot)/i

const allChampions = computed(() =>
  Object.values(props.champions)
    .filter(
      (c) =>
        c.id > 0 &&
        c.id < 2000 &&
        Boolean(c.name) &&
        !SPECIAL_MODE_ALIAS_RE.test(c.alias || ""),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN")),
)

const visibleChampions = computed(() => {
  const kw = search.value.trim().toLowerCase()
  const overrides = heroRoleOverrides.value
  return allChampions.value.filter((c) => {
    const custom = overrides[c.id]
    const eff = custom || defaultRoleOfChampion(c)
    if (filterMode.value === "modified" && !custom) return false
    if (
      filterMode.value !== "all" &&
      filterMode.value !== "modified" &&
      eff !== filterMode.value
    ) {
      return false
    }
    if (!kw) return true
    const text = `${c.name} ${c.title || ""} ${c.alias || ""} ${c.id}`.toLowerCase()
    return text.includes(kw)
  })
})

function onRoleChange(championId: number, event: Event) {
  const val = (event.target as HTMLSelectElement).value as HeroRoleOverride | ""
  setHeroRoleOverride(championId, val || null)
}
</script>

<template>
  <section class="settings-section role-override-section" aria-labelledby="hero-role-override-title">
    <div class="ro-head">
      <div class="settings-section-title">
        <span>同步作用于数据统计、定位筛选、平均伤转与深度统计</span>
        <strong id="hero-role-override-title">
          <SlidersHorizontal :size="15" />
          英雄定位修改
          <em v-if="overrideCount" class="ro-count">已自定义 {{ overrideCount }} 位</em>
        </strong>
      </div>
      <button
        type="button"
        class="ro-reset-btn"
        :disabled="overrideCount === 0"
        @click="clearAllHeroRoleOverrides"
      >
        <RotateCcw :size="14" />
        恢复全部默认
      </button>
    </div>

    <div class="ro-toolbar">
      <label class="ro-search">
        <Search :size="14" />
        <input
          v-model="search"
          type="search"
          placeholder="搜索英雄名称 / 称号 / 英文名"
          autocomplete="off"
          spellcheck="false"
        />
      </label>
      <div class="ro-pills">
        <button
          type="button"
          :class="{ active: filterMode === 'all' }"
          @click="filterMode = 'all'"
        >
          全部 ({{ allChampions.length }})
        </button>
        <button
          type="button"
          :class="{ active: filterMode === 'modified' }"
          @click="filterMode = 'modified'"
        >
          已修改 ({{ overrideCount }})
        </button>
        <button
          v-for="opt in HERO_ROLE_OPTIONS"
          :key="opt.key"
          type="button"
          :class="{ active: filterMode === opt.key }"
          @click="filterMode = opt.key"
        >
          {{ opt.label }}
        </button>
      </div>
    </div>

    <div v-if="!allChampions.length" class="ro-empty">
      英雄列表加载中（若尚未连接客户端，稍候将自动从离线元数据载入）。
    </div>
    <div v-else-if="!visibleChampions.length" class="ro-empty">
      当前筛选条件下没有匹配的英雄。
    </div>
    <div v-else class="ro-grid">
      <div
        v-for="champ in visibleChampions"
        :key="champ.id"
        class="ro-card"
        :class="{ customized: Boolean(heroRoleOverrides[champ.id]) }"
      >
        <ChampionAvatar :champion-id="champ.id" :champions="champions" :size="34" />
        <div class="ro-info">
          <strong>{{ championName(champions, champ.id) }}</strong>
          <span>
            默认：{{ HERO_ROLE_LABEL_MAP[defaultRoleOfChampion(champ)] }}
          </span>
        </div>
        <select
          class="ro-select"
          :value="heroRoleOverrides[champ.id] || ''"
          :aria-label="`${championName(champions, champ.id)} 定位`"
          @change="onRoleChange(champ.id, $event)"
        >
          <option value="">默认（{{ HERO_ROLE_LABEL_MAP[defaultRoleOfChampion(champ)] }}）</option>
          <option v-for="opt in HERO_ROLE_OPTIONS" :key="opt.key" :value="opt.key">
            {{ opt.label }}
          </option>
        </select>
      </div>
    </div>
  </section>
</template>

<style scoped>
.role-override-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ro-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.ro-head strong {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ro-count {
  padding: 2px 7px;
  border-radius: 999px;
  background: #e1f1ec;
  color: #1c5a4f;
  font-size: 11px;
  font-style: normal;
  font-weight: 700;
}

.ro-reset-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border: 1px solid #cad6df;
  border-radius: 6px;
  background: #f5f9f8;
  color: #214e46;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.ro-reset-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ro-toolbar {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ro-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border: 1px solid #cfd9e2;
  border-radius: 7px;
  background: #fff;
  color: #6b7d85;
}

.ro-search input {
  flex: 1;
  min-width: 0;
  height: 32px;
  border: 0;
  background: transparent;
  font-size: 12px;
  color: #172033;
  outline: none;
}

.ro-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ro-pills button {
  padding: 4px 10px;
  border: 1px solid #d5e0e5;
  border-radius: 999px;
  background: #f8fbfa;
  color: #48605b;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.ro-pills button.active {
  border-color: #1f5f56;
  background: #1f5f56;
  color: #fff;
}

.ro-empty {
  padding: 14px;
  border-radius: 7px;
  background: #f7faf9;
  color: #6f7f88;
  font-size: 12px;
  text-align: center;
}

.ro-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(238px, 1fr));
  gap: 8px;
  max-height: 310px;
  overflow-y: auto;
  padding-right: 4px;
}

.ro-card {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border: 1px solid #e1e8ed;
  border-radius: 8px;
  background: #fff;
}

.ro-card.customized {
  border-color: #2f7d6e;
  background: #f1faf7;
}

.ro-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.ro-info strong {
  font-size: 12px;
  color: #172033;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ro-info span {
  font-size: 10px;
  color: #788894;
}

.ro-select {
  max-width: 104px;
  padding: 4px 6px;
  border: 1px solid #cad6df;
  border-radius: 6px;
  background: #fff;
  color: #1f3330;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
</style>
