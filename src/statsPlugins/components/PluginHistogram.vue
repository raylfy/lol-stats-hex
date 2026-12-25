<script setup lang="ts">
import type { GameAssetEntry } from "../../types"
import AssetIcon from "../../components/AssetIcon.vue"
import type { BlockAction, HistogramBar } from "../types"

const props = defineProps<{
  title?: string
  subtitle?: string
  referenceLinePct?: number
  referenceLabel?: string
  bars: HistogramBar[]
  itemMap: Record<number, GameAssetEntry>
  emptyText?: string
}>()

const emit = defineEmits<{
  trigger: [action: BlockAction]
}>()

function barToneClass(tone?: string) {
  switch (tone) {
    case "green":
      return "tone-green"
    case "red":
      return "tone-red"
    case "amber":
      return "tone-amber"
    case "purple":
      return "tone-purple"
    case "blue":
      return "tone-blue"
    default:
      return "tone-accent"
  }
}

function handleBarClick(bar: HistogramBar) {
  if (bar.action) emit("trigger", bar.action)
}
</script>

<template>
  <div class="plugin-hist">
    <div v-if="props.title || props.subtitle" class="hist-head">
      <strong v-if="props.title">{{ props.title }}</strong>
      <span v-if="props.subtitle">{{ props.subtitle }}</span>
    </div>

    <div v-if="!props.bars.length" class="hist-empty">
      {{ props.emptyText || "暂无直方图数据" }}
    </div>

    <div v-else class="hist-wrap">
      <div class="hist-vals">
        <div
          v-for="bar in props.bars"
          :key="`val-${bar.key}`"
          class="hist-val"
          :class="{ clickable: Boolean(bar.action) }"
          @click="handleBarClick(bar)"
        >
          {{ bar.displayValue }}
        </div>
      </div>

      <div class="hist-plot">
        <div
          v-if="props.referenceLinePct != null"
          class="hist-ref-line"
          :style="{ bottom: `${Math.max(0, Math.min(100, props.referenceLinePct))}%` }"
        >
          <span v-if="props.referenceLabel" class="hist-ref-tag">{{ props.referenceLabel }}</span>
        </div>

        <div
          v-for="bar in props.bars"
          :key="bar.key"
          class="hist-col"
          :class="{ clickable: Boolean(bar.action) }"
          :title="bar.subLabel ? `${bar.label} · ${bar.displayValue} (${bar.subLabel})` : `${bar.label} · ${bar.displayValue}`"
          @click="handleBarClick(bar)"
        >
          <div class="hist-bar-slot">
            <div
              class="hist-bar"
              :class="barToneClass(bar.tone)"
              :style="{ height: `${Math.max(4, Math.min(100, bar.heightPct))}%` }"
            />
          </div>
        </div>
      </div>

      <div class="hist-axis">
        <div
          v-for="bar in props.bars"
          :key="`ax-${bar.key}`"
          class="hist-axis-cell"
          :class="{ clickable: Boolean(bar.action) }"
          @click="handleBarClick(bar)"
        >
          <AssetIcon
            v-if="bar.itemId"
            :path="props.itemMap[bar.itemId]?.iconPath"
            :label="props.itemMap[bar.itemId]?.name || bar.label"
            :fallback="bar.label.slice(0, 2)"
            :size="24"
          />
          <span class="hist-label">{{ bar.label }}</span>
          <span v-if="bar.subLabel" class="hist-sub">{{ bar.subLabel }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.plugin-hist {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hist-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.hist-head strong {
  font-size: 13px;
  color: #172033;
}

.hist-head span {
  font-size: 12px;
  color: #788397;
}

.hist-wrap {
  padding: 12px 12px 10px;
  border: 1px solid #e1e6ee;
  border-radius: 7px;
  background: #f8fafc;
}

.hist-vals {
  display: flex;
  gap: 8px;
  margin-bottom: 6px;
}

.hist-plot {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 8px;
  height: 126px;
  border-bottom: 1px solid #d5dde8;
}

.hist-ref-line {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px dashed rgba(31, 79, 72, 0.42);
  pointer-events: none;
  z-index: 1;
}

.hist-ref-tag {
  position: absolute;
  right: 2px;
  top: -17px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #eef4f2;
  color: #1f4f48;
  font-size: 10px;
  font-weight: 700;
}

.hist-col {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  z-index: 2;
}

.hist-val.clickable,
.hist-col.clickable,
.hist-axis-cell.clickable {
  cursor: pointer;
}

.hist-col.clickable:hover .hist-bar {
  filter: brightness(1.06);
  transform: translateY(-1px);
}

.hist-val {
  flex: 1;
  min-width: 0;
  text-align: center;
  font-size: 11px;
  font-weight: 800;
  color: #263238;
  white-space: nowrap;
}

.hist-bar-slot {
  width: 100%;
  flex: 1;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.hist-bar {
  width: min(36px, 76%);
  border-radius: 5px 5px 0 0;
  transition: height 0.2s ease, transform 0.15s ease;
}

.hist-bar.tone-accent {
  background: linear-gradient(180deg, #3c9b85, #24685a);
}

.hist-bar.tone-green {
  background: linear-gradient(180deg, #2fb37c, #1f8a5e);
}

.hist-bar.tone-red {
  background: linear-gradient(180deg, #e06c65, #c24b45);
}

.hist-bar.tone-amber {
  background: linear-gradient(180deg, #e5a93c, #c5851d);
}

.hist-bar.tone-purple {
  background: linear-gradient(180deg, #7e67d8, #5b44b6);
}

.hist-bar.tone-blue {
  background: linear-gradient(180deg, #4b8fe2, #2e6bb8);
}

.hist-axis {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.hist-axis-cell {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  text-align: center;
}

.hist-label {
  font-size: 11px;
  font-weight: 700;
  color: #263238;
  line-height: 1.2;
}

.hist-sub {
  font-size: 10px;
  color: #788397;
}

.hist-empty {
  padding: 18px;
  text-align: center;
  color: #788397;
  font-size: 12px;
  background: #f8fafc;
  border-radius: 6px;
}
</style>
