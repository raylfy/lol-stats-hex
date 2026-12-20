<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { loadAssetDataUrl } from "../assetLoader"

const props = withDefaults(
  defineProps<{
    path?: string
    label?: string
    fallback?: string
    size?: number
    variant?: "default" | "augment" | "augment-silver" | "augment-gold" | "augment-prismatic"
  }>(),
  {
    size: 22,
    variant: "default",
  },
)

const src = ref("")
const boxStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
}))

watch(
  () => props.path,
  async (path) => {
    src.value = ""
    if (!path) return

    try {
      const dataUrl = await loadAssetDataUrl(path)
      if (props.path === path) src.value = dataUrl
    } catch {
      // 图标失败时保留 ID 占位，避免战绩行布局跳动。
    }
  },
  { immediate: true },
)
</script>

<template>
  <div
    class="asset-icon"
    :class="props.variant !== 'default' ? `variant-${props.variant}` : ''"
    :style="boxStyle"
    :title="label"
    :aria-label="label"
  >
    <img v-if="src" :src="src" :alt="label || fallback || '-'" />
    <span v-else>{{ fallback || "-" }}</span>
  </div>
</template>

<style scoped>
.asset-icon {
  display: inline-grid;
  flex: 0 0 auto;
  place-items: center;
  overflow: hidden;
  border: 1px solid rgba(38, 50, 56, 0.12);
  border-radius: 5px;
  color: #52646a;
  background: #edf3f1;
}

.asset-icon img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.asset-icon.variant-augment,
.asset-icon.variant-augment-silver,
.asset-icon.variant-augment-gold,
.asset-icon.variant-augment-prismatic {
  padding: 2px;
  border-radius: 7px;
  color: #e6eef8;
  background: radial-gradient(circle at 30% 25%, #2d3c52 0%, #111824 100%);
  border-color: rgba(130, 158, 194, 0.55);
}

.asset-icon.variant-augment img,
.asset-icon.variant-augment-silver img,
.asset-icon.variant-augment-gold img,
.asset-icon.variant-augment-prismatic img {
  object-fit: contain;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.72));
}

.asset-icon.variant-augment-silver {
  background: radial-gradient(circle at 30% 25%, #3c4d63 0%, #151e2b 100%);
  border-color: #9bb1c9;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
}

.asset-icon.variant-augment-gold {
  background: radial-gradient(circle at 30% 25%, #6b4e16 0%, #241704 100%);
  border-color: #eab949;
  box-shadow: inset 0 1px 0 rgba(255, 232, 163, 0.35), 0 0 8px rgba(234, 185, 73, 0.32);
}

.asset-icon.variant-augment-gold img {
  filter: sepia(0.45) saturate(1.9) hue-rotate(-8deg) brightness(1.08) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.8));
}

.asset-icon.variant-augment-prismatic {
  background: radial-gradient(circle at 28% 22%, #642c8c 0%, #2b1852 55%, #120b24 100%);
  border-color: #c584ff;
  box-shadow: inset 0 1px 0 rgba(242, 214, 255, 0.42), 0 0 10px rgba(186, 114, 255, 0.42);
}

.asset-icon.variant-augment-prismatic img {
  filter: drop-shadow(0 0 4px rgba(196, 138, 255, 0.85)) brightness(1.08);
}

.asset-icon span {
  max-width: 100%;
  overflow: hidden;
  padding: 0 2px;
  font-size: 9px;
  font-weight: 800;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
