<script setup lang="ts">
import { onBeforeUnmount, reactive, ref, watch } from "vue"
import { HERO_ROLE_OPTIONS } from "../../heroRoleOverrides"
import type { ChampionSummaryItem, GameAssetEntry } from "../../types"
import AssetIcon from "../../components/AssetIcon.vue"
import ChampionAvatar from "../../components/ChampionAvatar.vue"
import type { BlockAction, MetricItem, PluginBlock } from "../types"
import PluginHistogram from "./PluginHistogram.vue"

defineOptions({ name: "PluginBlockView" })

const props = defineProps<{
  block: PluginBlock
  champions: Record<number, ChampionSummaryItem>
  itemMap: Record<number, GameAssetEntry>
  augmentMap: Record<number, GameAssetEntry>
  spellMap?: Record<number, GameAssetEntry>
  avgConversionRoles?: string[]
}>()

const emit = defineEmits<{
  trigger: [action: BlockAction]
  updateAvgConversionRoles: [roles: string[]]
}>()

const activeTabs = reactive<Record<string, string>>({})
const openRoleMenuIdx = ref<number | null>(null)
const ALL_ROLE_LABELS = HERO_ROLE_OPTIONS.map((o) => o.label)
const CARRY_ROLE_LABELS = ["法师", "ADC", "战刺", "半肉战士"]

function currentTabKey(block: Extract<PluginBlock, { type: "tabs" }>) {
  const existing = activeTabs[block.id]
  if (existing && block.tabs.some((t) => t.key === existing)) return existing
  return block.defaultKey && block.tabs.some((t) => t.key === block.defaultKey)
    ? block.defaultKey
    : block.tabs[0]?.key || ""
}

function selectTab(blockId: string, key: string) {
  activeTabs[blockId] = key
}

function onAction(action?: BlockAction) {
  if (action) emit("trigger", action)
}

function onMetricClick(item: MetricItem, idx: number, event: MouseEvent) {
  if (item.roleFilterMenu) {
    event.stopPropagation()
    openRoleMenuIdx.value = openRoleMenuIdx.value === idx ? null : idx
    return
  }
  onAction(item.action)
}

function isRoleChecked(label: string) {
  const current = props.avgConversionRoles?.length ? props.avgConversionRoles : ALL_ROLE_LABELS
  return current.includes(label)
}

function toggleAvgRole(label: string) {
  const current = new Set(
    props.avgConversionRoles?.length ? props.avgConversionRoles : ALL_ROLE_LABELS,
  )
  if (current.has(label)) {
    if (current.size <= 1) return // 至少保留 1 个定位
    current.delete(label)
  } else {
    current.add(label)
  }
  emit("updateAvgConversionRoles", [...current])
}

function selectAllAvgRoles() {
  emit("updateAvgConversionRoles", [...ALL_ROLE_LABELS])
}

function selectCarryAvgRoles() {
  emit("updateAvgConversionRoles", [...CARRY_ROLE_LABELS])
}

let activeDragCleanup: (() => void) | null = null

function handleDocumentClick() {
  if (openRoleMenuIdx.value !== null) {
    openRoleMenuIdx.value = null
  }
}

watch(openRoleMenuIdx, (next, prev) => {
  if (next !== null && prev === null) {
    document.addEventListener("click", handleDocumentClick)
  } else if (next === null && prev !== null) {
    document.removeEventListener("click", handleDocumentClick)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener("click", handleDocumentClick)
  activeDragCleanup?.()
  activeDragCleanup = null
})

function toneClass(tone?: string) {
  return tone ? `tone-${tone}` : "tone-default"
}

function rankMedalClass(rank?: number | string) {
  if (rank === 1 || rank === "1") return "rank-1"
  if (rank === 2 || rank === "2") return "rank-2"
  if (rank === 3 || rank === "3") return "rank-3"
  return ""
}

function augmentVariant(
  augId?: number,
): "augment" | "augment-silver" | "augment-gold" | "augment-prismatic" {
  if (!augId) return "augment"
  const r = (props.augmentMap[augId]?.rarity || "").toLowerCase()
  if (r.includes("prismatic")) return "augment-prismatic"
  if (r.includes("gold")) return "augment-gold"
  if (r.includes("silver")) return "augment-silver"
  return "augment"
}

// 鼠标按住横向拖动月份条
function startDragScroll(event: MouseEvent) {
  const el = event.currentTarget as HTMLElement | null
  if (!el || event.button !== 0) return
  activeDragCleanup?.()
  const startX = event.pageX
  const startScroll = el.scrollLeft
  let moved = false

  const onMove = (e: MouseEvent) => {
    const dx = e.pageX - startX
    if (Math.abs(dx) > 4) moved = true
    if (moved) el.scrollLeft = startScroll - dx
  }
  const cleanup = () => {
    window.removeEventListener("mousemove", onMove)
    window.removeEventListener("mouseup", onUp)
    if (activeDragCleanup === cleanup) activeDragCleanup = null
  }
  const onUp = () => {
    cleanup()
    if (moved) {
      const suppressClick = (e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
      }
      el.addEventListener("click", suppressClick, { capture: true, once: true })
      window.setTimeout(() => {
        el.removeEventListener("click", suppressClick, { capture: true })
      }, 0)
    }
  }
  activeDragCleanup = cleanup
  window.addEventListener("mousemove", onMove)
  window.addEventListener("mouseup", onUp)
}

function onWheelScroll(event: WheelEvent) {
  const el = event.currentTarget as HTMLElement | null
  if (!el || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
  if (el.scrollWidth > el.clientWidth) {
    event.preventDefault()
    el.scrollLeft += event.deltaY
  }
}
</script>

<template>
  <!-- Metrics -->
  <div
    v-if="props.block.type === 'metrics'"
    class="pb-metrics"
    :class="`cols-${props.block.columns || 4}`"
  >
    <div
      v-for="(item, idx) in props.block.items"
      :key="idx"
      class="pb-metric"
      :class="[
        `surface-${item.tone || 'default'}`,
        {
          clickable: Boolean(item.action || item.roleFilterMenu),
          active: item.active || openRoleMenuIdx === idx,
        },
      ]"
      @click="onMetricClick(item, idx, $event)"
    >
      <div class="pb-metric-row">
        <ChampionAvatar
          v-if="item.championId"
          :champion-id="item.championId"
          :champions="props.champions"
          :size="38"
        />
        <AssetIcon
          v-else-if="item.spellId"
          :path="props.spellMap?.[item.spellId]?.iconPath"
          :label="props.spellMap?.[item.spellId]?.name || item.label"
          :fallback="'雪'"
          :size="34"
        />
        <AssetIcon
          v-else-if="item.itemId"
          :path="props.itemMap[item.itemId]?.iconPath"
          :label="props.itemMap[item.itemId]?.name || item.label"
          :fallback="item.label.slice(0, 2)"
          :size="34"
        />
        <AssetIcon
          v-else-if="item.augmentId"
          :path="props.augmentMap[item.augmentId]?.iconPath"
          :label="props.augmentMap[item.augmentId]?.name || item.label"
          :fallback="item.label.slice(0, 2)"
          :variant="augmentVariant(item.augmentId)"
          :size="34"
        />
        <div class="pb-metric-body">
          <div class="pb-metric-top">
            <span class="pb-metric-label">{{ item.label }}</span>
            <span v-if="item.badge" class="pb-badge" :class="toneClass(item.tone || 'accent')">
              {{ item.badge }}
            </span>
          </div>
          <strong class="pb-metric-val" :class="toneClass(item.tone)">{{ item.value }}</strong>
          <small v-if="item.sub" class="pb-metric-sub">{{ item.sub }}</small>
        </div>
      </div>

      <!-- 平均伤转：点击勾选英雄定位二级菜单 -->
      <div
        v-if="item.roleFilterMenu && openRoleMenuIdx === idx"
        class="pb-role-popover"
        @click.stop
      >
        <div class="pb-role-pop-head">
          <strong>勾选计入平均伤转的英雄定位</strong>
          <div class="pb-role-pop-quick">
            <button type="button" @click="selectAllAvgRoles">全选</button>
            <button type="button" @click="selectCarryAvgRoles">仅输出</button>
          </div>
        </div>
        <div class="pb-role-pop-grid">
          <label
            v-for="opt in HERO_ROLE_OPTIONS"
            :key="opt.key"
            class="pb-role-check"
            :class="{ checked: isRoleChecked(opt.label) }"
          >
            <input
              type="checkbox"
              :checked="isRoleChecked(opt.label)"
              @change="toggleAvgRole(opt.label)"
            />
            <span class="pb-role-dot" :style="{ background: opt.color }" />
            <span>{{ opt.label }}</span>
          </label>
        </div>
      </div>
    </div>
  </div>

  <!-- RankList -->
  <div v-else-if="props.block.type === 'rankList'" class="pb-rank-wrap">
    <div v-if="props.block.title || props.block.subtitle" class="pb-subhead">
      <strong v-if="props.block.title">{{ props.block.title }}</strong>
      <span v-if="props.block.subtitle">{{ props.block.subtitle }}</span>
    </div>
    <div v-if="!props.block.rows.length" class="pb-empty">
      {{ props.block.emptyText || "暂无数据" }}
    </div>
    <div v-else class="pb-rank-list">
      <div
        v-for="(row, idx) in props.block.rows"
        :key="idx"
        class="pb-rank-row"
        :class="{ clickable: Boolean(row.action), featured: Boolean(row.extraItemIds?.length || row.extraAugmentIds?.length) }"
        @click="onAction(row.action)"
      >
        <span
          v-if="row.rank != null"
          class="pb-rank-num"
          :class="rankMedalClass(row.rank)"
        >
          {{ row.rank }}
        </span>
        <ChampionAvatar
          v-if="row.championId"
          :champion-id="row.championId"
          :champions="props.champions"
          :size="42"
        />
        <AssetIcon
          v-else-if="row.itemId"
          :path="props.itemMap[row.itemId]?.iconPath"
          :label="props.itemMap[row.itemId]?.name || row.title"
          :fallback="row.title.slice(0, 2)"
          :size="36"
        />
        <AssetIcon
          v-else-if="row.augmentId"
          :path="props.augmentMap[row.augmentId]?.iconPath"
          :label="props.augmentMap[row.augmentId]?.name || row.title"
          :fallback="row.title.slice(0, 2)"
          :variant="augmentVariant(row.augmentId)"
          :size="36"
        />

        <div class="pb-rank-main">
          <div class="pb-rank-title-line">
            <strong>{{ row.title }}</strong>
            <span v-if="row.badge" class="pb-badge" :class="toneClass(row.badgeTone || row.tone)">
              {{ row.badge }}
            </span>
          </div>
          <span v-if="row.subtitle" class="pb-rank-sub">{{ row.subtitle }}</span>

          <div v-if="row.barPct != null" class="pb-row-bar-track">
            <div
              class="pb-row-bar-fill"
              :class="toneClass(row.tone || 'accent')"
              :style="{ width: `${Math.max(6, Math.min(100, row.barPct))}%` }"
            />
          </div>

          <div
            v-if="row.extraAugmentIds?.length || row.extraItemIds?.length"
            class="pb-extra-strip"
          >
            <div v-if="row.extraAugmentIds?.length" class="pb-extra-group">
              <span class="pb-extra-tag">海克斯</span>
              <AssetIcon
                v-for="(aid, ai) in row.extraAugmentIds"
                :key="`aug-${aid}-${ai}`"
                :path="props.augmentMap[aid]?.iconPath"
                :label="props.augmentMap[aid]?.name || `#${aid}`"
                :fallback="'海'"
                :variant="augmentVariant(aid)"
                :size="24"
              />
            </div>
            <div v-if="row.extraItemIds?.length" class="pb-extra-group">
              <span class="pb-extra-tag">出装</span>
              <AssetIcon
                v-for="(iid, ii) in row.extraItemIds"
                :key="`it-${iid}-${ii}`"
                :path="props.itemMap[iid]?.iconPath"
                :label="props.itemMap[iid]?.name"
                :fallback="String(iid)"
                :size="22"
              />
            </div>
          </div>
        </div>

        <div class="pb-rank-right">
          <strong :class="toneClass(row.tone)">{{ row.value }}</strong>
          <small v-if="row.valueSub">{{ row.valueSub }}</small>
        </div>
      </div>
    </div>
  </div>

  <!-- Histogram -->
  <PluginHistogram
    v-else-if="props.block.type === 'histogram'"
    :title="props.block.title"
    :subtitle="props.block.subtitle"
    :reference-line-pct="props.block.referenceLinePct"
    :reference-label="props.block.referenceLabel"
    :bars="props.block.bars"
    :item-map="props.itemMap"
    :empty-text="props.block.emptyText"
    @trigger="onAction"
  />

  <!-- Tabs -->
  <div v-else-if="props.block.type === 'tabs'" class="pb-tabs-wrap">
    <div
      class="pb-pills"
      :class="{ scrollable: props.block.scrollable }"
      @mousedown="props.block.scrollable && startDragScroll($event)"
      @wheel="props.block.scrollable && onWheelScroll($event)"
    >
      <button
        v-for="tab in props.block.tabs"
        :key="tab.key"
        type="button"
        class="pb-pill"
        :class="{ active: currentTabKey(props.block) === tab.key }"
        @click="selectTab(props.block.id, tab.key)"
      >
        <span>{{ tab.label }}</span>
        <em v-if="tab.count != null">({{ tab.count }})</em>
      </button>
    </div>

    <template v-for="tab in props.block.tabs" :key="`body-${tab.key}`">
      <div v-if="currentTabKey(props.block) === tab.key" class="pb-tab-body">
        <div v-if="tab.summary" class="pb-tab-summary">{{ tab.summary }}</div>
        <PluginBlockView
          v-for="(child, cIdx) in tab.blocks"
          :key="cIdx"
          :block="child"
          :champions="props.champions"
          :item-map="props.itemMap"
          :augment-map="props.augmentMap"
          :spell-map="props.spellMap"
          :avg-conversion-roles="props.avgConversionRoles"
          @update-avg-conversion-roles="emit('updateAvgConversionRoles', $event)"
          @trigger="onAction"
        />
      </div>
    </template>
  </div>

  <!-- Dual Columns -->
  <div v-else-if="props.block.type === 'dualColumns'" class="pb-dual">
    <div class="pb-dual-col" :class="`surface-${props.block.left.tone || 'default'}`">
      <div class="pb-dual-head">
        <ChampionAvatar
          v-if="props.block.left.championId"
          :champion-id="props.block.left.championId"
          :champions="props.champions"
          :size="36"
        />
        <AssetIcon
          v-else-if="props.block.left.itemId"
          :path="props.itemMap[props.block.left.itemId]?.iconPath"
          :label="props.block.left.title"
          :size="32"
        />
        <div class="pb-subhead">
          <strong>{{ props.block.left.title }}</strong>
          <span v-if="props.block.left.subtitle">{{ props.block.left.subtitle }}</span>
        </div>
      </div>
      <PluginBlockView
        v-for="(child, idx) in props.block.left.blocks"
        :key="idx"
        :block="child"
        :champions="props.champions"
        :item-map="props.itemMap"
        :augment-map="props.augmentMap"
        :spell-map="props.spellMap"
        :avg-conversion-roles="props.avgConversionRoles"
        @update-avg-conversion-roles="emit('updateAvgConversionRoles', $event)"
        @trigger="onAction"
      />
    </div>
    <div class="pb-dual-col" :class="`surface-${props.block.right.tone || 'default'}`">
      <div class="pb-dual-head">
        <ChampionAvatar
          v-if="props.block.right.championId"
          :champion-id="props.block.right.championId"
          :champions="props.champions"
          :size="36"
        />
        <AssetIcon
          v-else-if="props.block.right.itemId"
          :path="props.itemMap[props.block.right.itemId]?.iconPath"
          :label="props.block.right.title"
          :size="32"
        />
        <div class="pb-subhead">
          <strong>{{ props.block.right.title }}</strong>
          <span v-if="props.block.right.subtitle">{{ props.block.right.subtitle }}</span>
        </div>
      </div>
      <PluginBlockView
        v-for="(child, idx) in props.block.right.blocks"
        :key="idx"
        :block="child"
        :champions="props.champions"
        :item-map="props.itemMap"
        :augment-map="props.augmentMap"
        :spell-map="props.spellMap"
        :avg-conversion-roles="props.avgConversionRoles"
        @update-avg-conversion-roles="emit('updateAvgConversionRoles', $event)"
        @trigger="onAction"
      />
    </div>
  </div>

  <!-- Leaderboards -->
  <div
    v-else-if="props.block.type === 'leaderboards'"
    class="pb-lb-grid"
    :class="`cols-${props.block.columns || 2}`"
  >
    <div
      v-for="board in props.block.boards"
      :key="board.id"
      class="pb-lb-box"
      :class="{ full: board.fullWidth }"
    >
      <div class="pb-lb-head">
        <strong>{{ board.title }}</strong>
        <span v-if="board.joke">{{ board.joke }}</span>
      </div>
      <div v-if="!board.rows.length" class="pb-empty">
        {{ board.emptyText || "暂无数据" }}
      </div>
      <div v-else class="pb-lb-rows">
        <div
          v-for="row in board.rows"
          :key="`${board.id}-${row.rank}-${row.name}`"
          class="pb-lb-row"
          :class="{ top1: row.rank === 1, clickable: Boolean(row.action) }"
          @click="onAction(row.action)"
        >
          <div
            v-if="row.barPct"
            class="pb-lb-bg-bar"
            :class="{ top1: row.rank === 1 }"
            :style="{ width: `${row.barPct}%` }"
          />
          <span class="pb-lb-rank" :class="rankMedalClass(row.rank)">{{ row.rank }}</span>
          <ChampionAvatar
            v-if="row.championId"
            :champion-id="row.championId"
            :champions="props.champions"
            :size="26"
          />
          <span class="pb-lb-name">{{ row.name }}</span>
          <span class="pb-lb-val">
            <AssetIcon
              v-if="row.itemId"
              :path="props.itemMap[row.itemId]?.iconPath"
              :label="row.value"
              :fallback="row.value.slice(0, 2)"
              :size="22"
            />
            <b :class="toneClass(row.tone)">{{ row.value }}</b>
            <small v-if="row.sub">{{ row.sub }}</small>
          </span>
        </div>
      </div>
    </div>
  </div>

  <!-- Hero Tiles -->
  <div v-else-if="props.block.type === 'heroTiles'" class="pb-tiles-wrap">
    <div v-if="props.block.title || props.block.subtitle" class="pb-subhead">
      <strong v-if="props.block.title">{{ props.block.title }}</strong>
      <span v-if="props.block.subtitle">{{ props.block.subtitle }}</span>
    </div>
    <div v-if="!props.block.tiles.length" class="pb-empty">
      {{ props.block.emptyText || "暂无数据" }}
    </div>
    <div v-else class="pb-hero-tiles" :class="`cols-${props.block.columns || 3}`">
      <div
        v-for="tile in props.block.tiles"
        :key="tile.championId"
        class="pb-hero-tile"
        :class="{ clickable: Boolean(tile.action) }"
        @click="onAction(tile.action)"
      >
        <ChampionAvatar
          :champion-id="tile.championId"
          :champions="props.champions"
          :size="48"
        />
        <strong>{{ tile.title }}</strong>
        <b :class="toneClass(tile.tone)">{{ tile.value }}</b>
        <small v-if="tile.sub">{{ tile.sub }}</small>
      </div>
    </div>
  </div>

  <!-- Item Pair Grid -->
  <div v-else-if="props.block.type === 'itemPairGrid'" class="pb-pairs">
    <div v-if="!props.block.items.length" class="pb-empty">
      {{ props.block.emptyText || "暂无数据" }}
    </div>
    <div
      v-for="(item, idx) in props.block.items"
      :key="idx"
      class="pb-pair-card"
      :class="{ clickable: Boolean(item.action) }"
      @click="onAction(item.action)"
    >
      <span class="pb-pair-label">{{ item.label }}</span>
      <div class="pb-pair-row">
        <div class="pb-pair-icons">
          <AssetIcon
            v-for="(iid, ii) in item.itemIds"
            :key="`pair-${iid}-${ii}`"
            :path="props.itemMap[iid]?.iconPath"
            :label="props.itemMap[iid]?.name"
            :fallback="String(iid)"
            :size="34"
          />
        </div>
        <div class="pb-pair-info">
          <strong>{{ item.title }}</strong>
          <small v-if="item.sub">{{ item.sub }}</small>
        </div>
        <b class="pb-pair-val" :class="toneClass(item.tone)">{{ item.value }}</b>
      </div>
    </div>
  </div>

  <!-- Side Vs -->
  <div v-else-if="props.block.type === 'sideVs'" class="pb-side-vs">
    <div class="pb-side-joke">{{ props.block.joke }}</div>
    <div class="pb-side-grid">
      <div
        class="pb-side-box blue"
        :class="{ clickable: Boolean(props.block.blue.action) }"
        @click="onAction(props.block.blue.action)"
      >
        <span>{{ props.block.blue.label }}</span>
        <strong :class="toneClass(props.block.blue.tone)">{{ props.block.blue.value }}</strong>
        <small>{{ props.block.blue.sub }}</small>
      </div>
      <div
        class="pb-side-box red"
        :class="{ clickable: Boolean(props.block.red.action) }"
        @click="onAction(props.block.red.action)"
      >
        <span>{{ props.block.red.label }}</span>
        <strong :class="toneClass(props.block.red.tone)">{{ props.block.red.value }}</strong>
        <small>{{ props.block.red.sub }}</small>
      </div>
    </div>
  </div>

  <!-- Notice -->
  <div v-else-if="props.block.type === 'notice'" class="pb-notice" :class="toneClass(props.block.tone)">
    {{ props.block.text }}
  </div>
</template>

<style scoped>
/* Tone Text Colors */
.tone-default { color: #1d2b36; }
.tone-accent { color: #196b5e; }
.tone-green { color: #148357; }
.tone-red { color: #c73c3c; }
.tone-amber { color: #c77714; }
.tone-purple { color: #6d35d1; }
.tone-blue { color: #2663c7; }

/* Metrics */
.pb-metrics {
  display: grid;
  gap: 10px;
}
.pb-metrics.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pb-metrics.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.pb-metrics.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.pb-metrics.cols-5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }

.pb-metric {
  position: relative;
  padding: 12px 13px;
  border: 1px solid #dbe7e3;
  border-radius: 11px;
  background: linear-gradient(180deg, #ffffff 0%, #f8fbfa 100%);
  transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}

.pb-metric.surface-green {
  background: linear-gradient(180deg, #f3fcf7 0%, #ffffff 100%);
  border-color: #cbead9;
}
.pb-metric.surface-amber {
  background: linear-gradient(180deg, #fffaf0 0%, #ffffff 100%);
  border-color: #f3dfb5;
}
.pb-metric.surface-purple {
  background: linear-gradient(180deg, #f8f4ff 0%, #ffffff 100%);
  border-color: #dfd0fa;
}
.pb-metric.surface-blue {
  background: linear-gradient(180deg, #f3f7ff 0%, #ffffff 100%);
  border-color: #ccdcfa;
}
.pb-metric.surface-red {
  background: linear-gradient(180deg, #fff5f5 0%, #ffffff 100%);
  border-color: #f3d0d0;
}

.pb-metric.clickable {
  cursor: pointer;
}
.pb-metric.clickable:hover {
  border-color: #1f6f62;
  transform: translateY(-1px);
  box-shadow: 0 5px 14px rgba(24, 69, 62, 0.09);
}
.pb-metric.active {
  border-color: #1f6f62;
  box-shadow: 0 0 0 2px rgba(31, 111, 98, 0.18);
}

.pb-metric-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.pb-metric-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.pb-metric-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.pb-metric-label {
  font-size: 11px;
  font-weight: 800;
  color: #5a6d75;
}

.pb-metric-val {
  font-size: 19px;
  font-weight: 900;
  line-height: 1.2;
}

.pb-metric-sub {
  font-size: 11px;
  color: #6b7d85;
  line-height: 1.35;
}

/* Role filter popover for 平均伤转 */
.pb-role-popover {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(100% + 6px);
  min-width: 248px;
  z-index: 45;
  padding: 11px 12px;
  border: 1px solid #bfd7d0;
  border-radius: 11px;
  background: #ffffff;
  box-shadow: 0 12px 28px rgba(19, 54, 48, 0.18);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.pb-role-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pb-role-pop-head strong {
  font-size: 12px;
  color: #19312d;
}

.pb-role-pop-quick {
  display: flex;
  gap: 4px;
}

.pb-role-pop-quick button {
  padding: 2px 7px;
  border: 1px solid #cde0da;
  border-radius: 6px;
  background: #f3f9f7;
  color: #1f5f56;
  font-size: 11px;
  font-weight: 750;
  cursor: pointer;
}

.pb-role-pop-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.pb-role-check {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border: 1px solid #e1ebe8;
  border-radius: 7px;
  background: #f9fcfb;
  font-size: 12px;
  font-weight: 750;
  color: #2f4542;
  cursor: pointer;
  user-select: none;
}

.pb-role-check.checked {
  border-color: #27786b;
  background: #eaf6f3;
  color: #154d44;
}

.pb-role-check input {
  margin: 0;
  accent-color: #1f6f62;
}

.pb-role-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex: 0 0 auto;
}

/* Badges */
.pb-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 850;
  background: #e6f2ef;
  color: #1c5f53;
  white-space: nowrap;
}
.pb-badge.tone-green { background: #dff5ea; color: #12784f; }
.pb-badge.tone-red { background: #fde6e6; color: #b83232; }
.pb-badge.tone-amber { background: #fef1d6; color: #b5650c; }
.pb-badge.tone-purple { background: #efe6ff; color: #6728cc; }
.pb-badge.tone-blue { background: #e3edff; color: #2457b5; }

/* Subhead */
.pb-subhead {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pb-subhead strong {
  font-size: 14px;
  font-weight: 850;
  color: #17272e;
}
.pb-subhead span {
  font-size: 11px;
  color: #6b7d85;
}

/* Rank List */
.pb-rank-wrap {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.pb-rank-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pb-rank-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 12px;
  border: 1px solid #e0eae6;
  border-radius: 11px;
  background: linear-gradient(180deg, #ffffff 0%, #fafcfb 100%);
  transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}

.pb-rank-row.featured {
  padding: 11px 13px;
  background: linear-gradient(135deg, #ffffff 0%, #f5faf8 100%);
}

.pb-rank-row.clickable {
  cursor: pointer;
}
.pb-rank-row.clickable:hover {
  border-color: #217365;
  transform: translateX(2px);
  box-shadow: 0 4px 12px rgba(24, 69, 62, 0.08);
}

.pb-rank-num {
  width: 24px;
  height: 24px;
  border-radius: 999px;
  display: inline-grid;
  place-items: center;
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 900;
  background: #edf3f1;
  color: #546966;
}
.pb-rank-num.rank-1 {
  background: linear-gradient(135deg, #f6c445, #df9118);
  color: #ffffff;
  box-shadow: 0 2px 8px rgba(223, 145, 24, 0.35);
}
.pb-rank-num.rank-2 {
  background: linear-gradient(135deg, #a7b8c9, #778ca3);
  color: #ffffff;
}
.pb-rank-num.rank-3 {
  background: linear-gradient(135deg, #dd9c6a, #b86c36);
  color: #ffffff;
}

.pb-aug-ring,
.pb-aug-mini {
  display: inline-flex;
  padding: 2px;
  border-radius: 7px;
  background: #1d2630;
  border: 1.5px solid #4c5f72;
}
.pb-aug-ring.rarity-silver,
.pb-aug-mini.rarity-silver {
  border-color: #9aa9b8;
}
.pb-aug-ring.rarity-gold,
.pb-aug-mini.rarity-gold {
  border-color: #e2b03a;
  box-shadow: 0 0 6px rgba(226, 176, 58, 0.35);
}
.pb-aug-ring.rarity-prismatic,
.pb-aug-mini.rarity-prismatic {
  border-color: #b469ff;
  box-shadow: 0 0 8px rgba(180, 105, 255, 0.42);
}

.pb-rank-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.pb-rank-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.pb-rank-title-line strong {
  font-size: 13.5px;
  font-weight: 850;
  color: #16242b;
}

.pb-rank-sub {
  font-size: 11.5px;
  color: #64767e;
  line-height: 1.4;
}

.pb-row-bar-track {
  height: 5px;
  border-radius: 999px;
  background: #eaf1ef;
  overflow: hidden;
  margin-top: 2px;
}

.pb-row-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #278475, #47b8a3);
}
.pb-row-bar-fill.tone-green { background: linear-gradient(90deg, #1b9664, #38c78a); }
.pb-row-bar-fill.tone-red { background: linear-gradient(90deg, #d14d4d, #ee7777); }
.pb-row-bar-fill.tone-amber { background: linear-gradient(90deg, #d98216, #f5b442); }
.pb-row-bar-fill.tone-purple { background: linear-gradient(90deg, #7441d9, #a678f7); }
.pb-row-bar-fill.tone-blue { background: linear-gradient(90deg, #2d6ad1, #6198f5); }

.pb-extra-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

.pb-extra-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.pb-extra-tag {
  font-size: 10px;
  font-weight: 800;
  color: #6a7c84;
  margin-right: 1px;
}

.pb-rank-right {
  flex: 0 0 auto;
  text-align: right;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.pb-rank-right strong {
  font-size: 15px;
  font-weight: 900;
}
.pb-rank-right small {
  font-size: 10.5px;
  color: #70828a;
}

/* Tabs */
.pb-tabs-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pb-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pb-pills.scrollable {
  flex-wrap: nowrap;
  overflow-x: auto;
  padding-bottom: 7px;
  cursor: grab;
  user-select: none;
}
.pb-pills.scrollable::-webkit-scrollbar {
  height: 6px;
}
.pb-pills.scrollable::-webkit-scrollbar-track {
  background: var(--lol-skin-muted, rgba(31, 111, 98, 0.08));
  border-radius: 999px;
}
.pb-pills.scrollable::-webkit-scrollbar-thumb {
  background: var(--lol-skin-border-strong, rgba(31, 111, 98, 0.34));
  border-radius: 999px;
}
.pb-pills.scrollable::-webkit-scrollbar-thumb:hover {
  background: var(--lol-skin-accent, #1f6f62);
}
.pb-pills.scrollable:active {
  cursor: grabbing;
}

.pb-pill {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border: 1px solid #d4e3df;
  border-radius: 999px;
  background: #f5faf8;
  color: #3a524e;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  transition: all 0.14s ease;
}
.pb-pill:hover {
  border-color: #1f6f62;
  color: #1f6f62;
}
.pb-pill.active {
  border-color: #1f6f62;
  background: linear-gradient(135deg, #1f6f62, #298a7a);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(31, 111, 98, 0.22);
}
.pb-pill em {
  font-style: normal;
  opacity: 0.8;
  font-size: 11px;
}

.pb-tab-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pb-tab-summary {
  padding: 7px 11px;
  border-left: 3px solid #1f6f62;
  border-radius: 6px;
  background: #f2f8f6;
  color: #294c46;
  font-size: 12px;
  font-weight: 750;
}

/* Dual Columns */
.pb-dual {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.pb-dual-col {
  padding: 13px;
  border: 1px solid #dce7e3;
  border-radius: 12px;
  background: #fbfdfc;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.pb-dual-col.surface-accent {
  background: linear-gradient(180deg, #f3faf8 0%, #ffffff 100%);
  border-color: #cae3dc;
}
.pb-dual-col.surface-amber {
  background: linear-gradient(180deg, #fffaf0 0%, #ffffff 100%);
  border-color: #f3dfb5;
}
.pb-dual-col.surface-purple {
  background: linear-gradient(180deg, #f8f4ff 0%, #ffffff 100%);
  border-color: #dfd0fa;
}
.pb-dual-col.surface-blue {
  background: linear-gradient(180deg, #f3f7ff 0%, #ffffff 100%);
  border-color: #ccdcfa;
}

.pb-dual-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* Leaderboards */
.pb-lb-grid {
  display: grid;
  gap: 12px;
}
.pb-lb-grid.cols-1 { grid-template-columns: 1fr; }
.pb-lb-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }

.pb-lb-box {
  padding: 13px;
  border: 1px solid #dce7e3;
  border-radius: 12px;
  background: linear-gradient(180deg, #ffffff 0%, #f9fcfb 100%);
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.pb-lb-box.full {
  grid-column: 1 / -1;
}

.pb-lb-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pb-lb-head strong {
  font-size: 14px;
  font-weight: 850;
  color: #16242b;
}
.pb-lb-head span {
  font-size: 11px;
  color: #6b7d85;
}

.pb-lb-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pb-lb-row {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid #e4ece9;
  border-radius: 9px;
  background: #ffffff;
}
.pb-lb-row.top1 {
  border-color: #f0d08a;
  background: #fffcf4;
}
.pb-lb-row.clickable {
  cursor: pointer;
}
.pb-lb-row.clickable:hover {
  border-color: #1f6f62;
}

.pb-lb-bg-bar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: rgba(31, 111, 98, 0.065);
  pointer-events: none;
  z-index: 0;
}
.pb-lb-bg-bar.top1 {
  background: rgba(235, 168, 42, 0.12);
}

.pb-lb-row > *:not(.pb-lb-bg-bar) {
  position: relative;
  z-index: 1;
}

.pb-lb-rank {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  display: inline-grid;
  place-items: center;
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 900;
  background: #edf3f1;
  color: #566b68;
}
.pb-lb-rank.rank-1 { background: #eb9f1e; color: #fff; }
.pb-lb-rank.rank-2 { background: #8599ad; color: #fff; }
.pb-lb-rank.rank-3 { background: #c57a44; color: #fff; }

.pb-lb-name {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 800;
  color: #1a2a31;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pb-lb-val {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
}
.pb-lb-val b {
  font-weight: 900;
}
.pb-lb-val small {
  font-size: 11px;
  color: #6b7d85;
}

/* Hero Tiles */
.pb-tiles-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pb-hero-tiles {
  display: grid;
  gap: 10px;
}
.pb-hero-tiles.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.pb-hero-tiles.cols-5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }

.pb-hero-tile {
  padding: 12px 8px;
  border: 1px solid #dde8e4;
  border-radius: 12px;
  background: linear-gradient(180deg, #ffffff 0%, #f5faf8 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  text-align: center;
  transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}
.pb-hero-tile.clickable {
  cursor: pointer;
}
.pb-hero-tile.clickable:hover {
  border-color: #1f6f62;
  transform: translateY(-2px);
  box-shadow: 0 6px 14px rgba(24, 69, 62, 0.09);
}
.pb-hero-tile strong {
  font-size: 12.5px;
  font-weight: 850;
  color: #17272e;
}
.pb-hero-tile b {
  font-size: 13.5px;
  font-weight: 900;
}
.pb-hero-tile small {
  font-size: 11px;
  color: #6a7c84;
}

/* Item Pairs */
.pb-pairs {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.pb-pair-card {
  padding: 11px 12px;
  border: 1px solid #dde8e4;
  border-radius: 11px;
  background: linear-gradient(180deg, #ffffff 0%, #f8fbfa 100%);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.pb-pair-card.clickable {
  cursor: pointer;
}
.pb-pair-card.clickable:hover {
  border-color: #1f6f62;
}

.pb-pair-label {
  font-size: 11px;
  font-weight: 800;
  color: #5b726e;
}

.pb-pair-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.pb-pair-icons {
  display: inline-flex;
  gap: 5px;
}

.pb-pair-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pb-pair-info strong {
  font-size: 13px;
  font-weight: 850;
  color: #16242b;
}
.pb-pair-info small {
  font-size: 11px;
  color: #6b7d85;
}

.pb-pair-val {
  font-size: 16px;
  font-weight: 900;
}

/* Side Vs */
.pb-side-vs {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.pb-side-joke {
  padding: 8px 12px;
  border-radius: 8px;
  background: #f4f8f7;
  color: #304b47;
  font-size: 12px;
  font-weight: 750;
}

.pb-side-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.pb-side-box {
  padding: 13px 15px;
  border-radius: 12px;
  border: 1px solid #d9e4ec;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.pb-side-box.blue {
  background: linear-gradient(135deg, #eef5ff 0%, #ffffff 100%);
  border-color: #c5dbfa;
}
.pb-side-box.red {
  background: linear-gradient(135deg, #fff1f1 0%, #ffffff 100%);
  border-color: #f4cbcb;
}
.pb-side-box.clickable {
  cursor: pointer;
}
.pb-side-box span {
  font-size: 12px;
  font-weight: 800;
  color: #4b5e68;
}
.pb-side-box strong {
  font-size: 22px;
  font-weight: 900;
}
.pb-side-box small {
  font-size: 11px;
  color: #6a7c84;
}

/* Notice & Empty */
.pb-notice {
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid #dfd3f7;
  background: #f7f3ff;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.5;
}

.pb-empty {
  padding: 16px;
  text-align: center;
  border-radius: 9px;
  background: #f7faf9;
  color: #70828a;
  font-size: 12px;
}

@media (max-width: 960px) {
  .pb-metrics.cols-5,
  .pb-metrics.cols-4 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .pb-dual,
  .pb-lb-grid.cols-2,
  .pb-side-grid {
    grid-template-columns: 1fr;
  }
}
</style>
