<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue"
import { activeSkin, wallpaperConfig } from "../skins/skinEngine"

interface Ripple {
  id: number
  x: number
  y: number
}

const ripples = ref<Ripple[]>([])
const pointerX = ref(-999)
const pointerY = ref(-999)
let rippleSeq = 1

const hasWallpaper = computed(
  () => wallpaperConfig.value.enabled && Boolean(wallpaperConfig.value.mediaUrl),
)
const showAmbientAura = computed(() => Boolean(activeSkin.value.effects.ambientAura))
const showClickRipple = computed(() => Boolean(activeSkin.value.effects.clickRipple))

const mediaStyle = computed(() => ({
  opacity: String(wallpaperConfig.value.opacity),
  filter: wallpaperConfig.value.blurPx > 0 ? `blur(${wallpaperConfig.value.blurPx}px) scale(1.03)` : "none",
}))

const scrimStyle = computed(() => {
  const isDark = activeSkin.value.mode === "dark"
  const alpha = wallpaperConfig.value.scrim
  return {
    background: isDark
      ? `radial-gradient(circle at 50% 25%, rgba(8,10,16,${(alpha * 0.65).toFixed(2)}), rgba(6,8,12,${Math.min(0.92, alpha + 0.18).toFixed(2)}))`
      : `radial-gradient(circle at 50% 25%, rgba(248,251,255,${(alpha * 0.72).toFixed(2)}), rgba(236,243,252,${Math.min(0.9, alpha + 0.14).toFixed(2)}))`,
  }
})

const cursorGlowStyle = computed(() => ({
  transform: `translate3d(${pointerX.value - 220}px, ${pointerY.value - 220}px, 0)`,
}))

function onPointerMove(e: PointerEvent) {
  if (!showAmbientAura.value) return
  pointerX.value = e.clientX
  pointerY.value = e.clientY
}

function onPointerDown(e: PointerEvent) {
  if (!showClickRipple.value || e.button !== 0) return
  const id = rippleSeq++
  ripples.value.push({ id, x: e.clientX, y: e.clientY })
  window.setTimeout(() => {
    ripples.value = ripples.value.filter((r) => r.id !== id)
  }, 520)
}

onMounted(() => {
  window.addEventListener("pointermove", onPointerMove, { passive: true })
  window.addEventListener("pointerdown", onPointerDown, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener("pointermove", onPointerMove)
  window.removeEventListener("pointerdown", onPointerDown)
})
</script>

<template>
  <!-- Wallpaper Backdrop (behind .app-shell) -->
  <div v-if="hasWallpaper" class="wp-backdrop" aria-hidden="true">
    <video
      v-if="wallpaperConfig.playableKind === 'video'"
      :key="wallpaperConfig.mediaUrl"
      class="wp-media"
      :src="wallpaperConfig.mediaUrl"
      :style="mediaStyle"
      autoplay
      loop
      muted
      playsinline
    />
    <img
      v-else
      class="wp-media"
      :src="wallpaperConfig.mediaUrl"
      :style="mediaStyle"
      alt=""
    />
    <div class="wp-scrim" :style="scrimStyle" />
  </div>

  <!-- Obsidian Prism Ambient Aura -->
  <div v-if="showAmbientAura" class="prism-aura-layer" aria-hidden="true">
    <div class="prism-orb orb-1" />
    <div class="prism-orb orb-2" />
    <div v-if="pointerX > 0" class="prism-cursor-glow" :style="cursorGlowStyle" />
  </div>

  <!-- Click Ripple Layer -->
  <div v-if="showClickRipple && ripples.length" class="prism-ripple-layer" aria-hidden="true">
    <span
      v-for="r in ripples"
      :key="r.id"
      class="prism-ripple"
      :style="{ left: `${r.x}px`, top: `${r.y}px` }"
    />
  </div>
</template>

<style scoped>
.wp-backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}

.wp-media {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.wp-scrim {
  position: fixed;
  inset: 0;
  pointer-events: none;
}

.prism-aura-layer {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}

.prism-orb {
  position: absolute;
  border-radius: 999px;
  filter: blur(88px);
  opacity: 0.19;
  will-change: transform;
}

.prism-orb.orb-1 {
  width: 460px;
  height: 460px;
  top: -150px;
  right: -90px;
  background: radial-gradient(circle, var(--lol-prism-a, #4285f4), var(--lol-prism-b, #9b72cb) 65%, transparent);
}

.prism-orb.orb-2 {
  width: 380px;
  height: 380px;
  bottom: -140px;
  left: 80px;
  background: radial-gradient(circle, var(--lol-prism-c, #ea4335), var(--lol-prism-d, #fbbc04) 65%, transparent);
  opacity: 0.13;
}

.prism-cursor-glow {
  position: fixed;
  top: 0;
  left: 0;
  width: 440px;
  height: 440px;
  border-radius: 999px;
  background: radial-gradient(
    circle,
    color-mix(in srgb, var(--lol-prism-a, #4285f4) 16%, transparent) 0%,
    color-mix(in srgb, var(--lol-prism-b, #9b72cb) 8%, transparent) 42%,
    transparent 70%
  );
  pointer-events: none;
  transition: transform 0.08s linear;
}

.prism-ripple-layer {
  position: fixed;
  inset: 0;
  z-index: 9998;
  pointer-events: none;
  overflow: hidden;
}

.prism-ripple {
  position: fixed;
  width: 14px;
  height: 14px;
  margin-left: -7px;
  margin-top: -7px;
  border-radius: 999px;
  border: 1.5px solid var(--lol-prism-a, #669df6);
  box-shadow: 0 0 12px color-mix(in srgb, var(--lol-prism-b, #9b72cb) 60%, transparent);
  animation: prismRippleOut 0.5s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

@keyframes prismRippleOut {
  0% {
    transform: scale(0.8);
    opacity: 0.85;
  }
  100% {
    transform: scale(5.6);
    opacity: 0;
  }
}
</style>
