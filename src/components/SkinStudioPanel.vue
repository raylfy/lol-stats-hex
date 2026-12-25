<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue"
import {
  Check,
  Copy,
  Film,
  FolderOpen,
  Image as ImageIcon,
  LoaderCircle,
  Palette,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-vue-next"
import {
  openSkinsDirectory,
  registerWallpaperFile,
  scanSteamWallpapers,
} from "../api"
import { AI_SKIN_PROMPT_TEMPLATE } from "../skins/builtinSkins"
import {
  activeSkin,
  activeSkinId,
  allSkins,
  importCustomSkinJson,
  removeCustomSkin,
  selectSkin,
  updateWallpaperConfig,
  wallpaperConfig,
} from "../skins/skinEngine"
import type { SteamWallpaperItem } from "../types"

const skinJsonDraft = ref("")
const skinImportBusy = ref(false)
const skinFeedback = ref("")
const skinFeedbackKind = ref<"ok" | "err">("ok")
const promptCopied = ref(false)
const showImportBox = ref(false)

const steamLoading = ref(false)
const steamRoots = ref<string[]>([])
const steamItems = ref<SteamWallpaperItem[]>([])
const steamCustomDir = ref(wallpaperConfig.value.customWorkshopDir || "")
const steamSearch = ref("")
const steamKindFilter = ref<"all" | "video" | "image">("all")
const localWallpaperPath = ref("")
const wpBusy = ref(false)
const wpFeedback = ref("")
const wpFeedbackKind = ref<"ok" | "err">("ok")
let promptCopyTimer: number | null = null
let wallpaperApplySeq = 0

const filteredSteamItems = computed(() => {
  const kw = steamSearch.value.trim().toLowerCase()
  return steamItems.value.filter((item) => {
    if (steamKindFilter.value === "video" && item.playableKind !== "video") return false
    if (steamKindFilter.value === "image" && item.playableKind !== "image") return false
    if (!kw) return true
    return item.title.toLowerCase().includes(kw) || item.id.includes(kw)
  })
})

async function copyAiSkinPrompt() {
  try {
    await navigator.clipboard.writeText(AI_SKIN_PROMPT_TEMPLATE)
    promptCopied.value = true
    skinFeedbackKind.value = "ok"
    skinFeedback.value = "已复制 AI 做皮肤提示词！直接发给任意 AI，把返回的 JSON 粘贴到下方即可导入。"
    if (promptCopyTimer !== null) window.clearTimeout(promptCopyTimer)
    promptCopyTimer = window.setTimeout(() => {
      promptCopyTimer = null
      promptCopied.value = false
    }, 2500)
  } catch (error) {
    skinFeedbackKind.value = "err"
    skinFeedback.value = error instanceof Error ? error.message : String(error)
  }
}

async function handleImportSkin() {
  const raw = skinJsonDraft.value.trim()
  if (!raw || skinImportBusy.value) return
  skinImportBusy.value = true
  skinFeedback.value = ""
  try {
    // 兼容 AI 带 ```json ... ``` 代码块包裹的情况
    const stripped = raw
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim()
    const saved = await importCustomSkinJson(stripped)
    skinFeedbackKind.value = "ok"
    skinFeedback.value = `皮肤包「${saved.name}」已保存并立即生效！`
    skinJsonDraft.value = ""
    showImportBox.value = false
  } catch (error) {
    skinFeedbackKind.value = "err"
    skinFeedback.value = error instanceof Error ? error.message : String(error)
  } finally {
    skinImportBusy.value = false
  }
}

async function handleDeleteSkin(id: string, name: string) {
  try {
    await removeCustomSkin(id)
    skinFeedbackKind.value = "ok"
    skinFeedback.value = `已移除自定义皮肤「${name}」`
  } catch (error) {
    skinFeedbackKind.value = "err"
    skinFeedback.value = error instanceof Error ? error.message : String(error)
  }
}

async function openSkinFolder() {
  try {
    await openSkinsDirectory()
  } catch (error) {
    skinFeedbackKind.value = "err"
    skinFeedback.value = error instanceof Error ? error.message : String(error)
  }
}

async function scanSteam() {
  if (steamLoading.value) return
  steamLoading.value = true
  wpFeedback.value = ""
  try {
    const trimmedDir = steamCustomDir.value.trim()
    if (trimmedDir !== (wallpaperConfig.value.customWorkshopDir || "")) {
      updateWallpaperConfig({ customWorkshopDir: trimmedDir })
    }
    const res = await scanSteamWallpapers(trimmedDir || undefined)
    steamRoots.value = res.workshopRoots
    steamItems.value = res.items
    if (!res.items.length) {
      wpFeedbackKind.value = "err"
      wpFeedback.value = res.workshopRoots.length
        ? "已定位 Steam 创意工坊目录，但未找到可用壁纸。"
        : "未自动检测到 Steam Wallpaper Engine（431960）目录，可在下方手动粘贴创意工坊路径。"
    } else {
      const vids = res.items.filter((x) => x.playableKind === "video").length
      wpFeedbackKind.value = "ok"
      wpFeedback.value = `扫描完成：发现 ${res.items.length} 个 Steam 壁纸（含 ${vids} 个动态视频壁纸）`
    }
  } catch (error) {
    wpFeedbackKind.value = "err"
    wpFeedback.value = error instanceof Error ? error.message : String(error)
  } finally {
    steamLoading.value = false
  }
}

function applySteamWallpaper(item: SteamWallpaperItem) {
  if (!item.mediaUrl) return
  wallpaperApplySeq += 1
  updateWallpaperConfig({
    enabled: true,
    sourceType: "steam",
    steamId: item.id,
    title: item.title,
    filePath: item.filePath,
    mediaUrl: item.mediaUrl,
    playableKind: item.playableKind === "video" ? "video" : "image",
  })
  wpFeedbackKind.value = "ok"
  wpFeedback.value = `已应用壁纸：${item.title}（${item.playableKind === "video" ? "动态视频" : "静态/预览"}）`
}

async function applyLocalWallpaper() {
  const path = localWallpaperPath.value.trim()
  if (!path || wpBusy.value) return
  const seq = ++wallpaperApplySeq
  wpBusy.value = true
  wpFeedback.value = ""
  try {
    const reg = await registerWallpaperFile(path)
    if (seq !== wallpaperApplySeq) return
    updateWallpaperConfig({
      enabled: true,
      sourceType: "local",
      steamId: undefined,
      title: reg.fileName,
      filePath: reg.filePath,
      mediaUrl: reg.mediaUrl,
      playableKind: reg.playableKind === "video" ? "video" : "image",
    })
    wpFeedbackKind.value = "ok"
    wpFeedback.value = `已应用本地壁纸：${reg.fileName}`
    localWallpaperPath.value = ""
  } catch (error) {
    if (seq === wallpaperApplySeq) {
      wpFeedbackKind.value = "err"
      wpFeedback.value = error instanceof Error ? error.message : String(error)
    }
  } finally {
    wpBusy.value = false
  }
}

function disableWallpaper() {
  wallpaperApplySeq += 1
  updateWallpaperConfig({ enabled: false })
  wpFeedbackKind.value = "ok"
  wpFeedback.value = "已关闭背景壁纸"
}

onMounted(() => {
  void scanSteam()
})

onBeforeUnmount(() => {
  if (promptCopyTimer !== null) {
    window.clearTimeout(promptCopyTimer)
    promptCopyTimer = null
  }
})
</script>

<template>
  <section class="skin-studio">
    <header class="page-header">
      <div>
        <div class="eyebrow">Appearance & Skins</div>
        <h2>皮肤与壁纸</h2>
      </div>
      <span class="active-skin-pill">
        <Palette :size="14" />
        当前：{{ activeSkin.name }}
      </span>
    </header>

    <!-- 皮肤包选择 -->
    <section class="settings-section studio-section">
      <div class="studio-head">
        <div class="settings-section-title">
          <span>内置反重力 Obsidian Prism 风格皮肤包，并支持 JSON 自由扩展</span>
          <strong><Sparkles :size="15" /> 选择皮肤包</strong>
        </div>
        <div class="studio-actions">
          <button type="button" class="studio-btn primary" @click="copyAiSkinPrompt">
            <Check v-if="promptCopied" :size="14" />
            <Copy v-else :size="14" />
            {{ promptCopied ? "已复制提示词" : "复制 AI 做皮肤提示词" }}
          </button>
          <button type="button" class="studio-btn" @click="showImportBox = !showImportBox">
            <Upload :size="14" />
            {{ showImportBox ? "收起导入" : "导入皮肤 JSON" }}
          </button>
          <button type="button" class="studio-btn" @click="openSkinFolder">
            <FolderOpen :size="14" />
            皮肤包目录
          </button>
        </div>
      </div>

      <div class="skin-grid">
        <article
          v-for="skin in allSkins"
          :key="skin.id"
          class="skin-card"
          :class="{ active: activeSkinId === skin.id }"
          @click="selectSkin(skin.id)"
        >
          <div class="skin-swatches">
            <span
              v-for="(col, idx) in skin.previewColors"
              :key="idx"
              class="swatch"
              :style="{ background: col }"
            />
            <span class="skin-mode-badge">{{ skin.mode === "dark" ? "暗色" : "浅色" }}</span>
          </div>
          <div class="skin-meta">
            <strong>
              {{ skin.name }}
              <em v-if="activeSkinId === skin.id" class="used-tag">使用中</em>
            </strong>
            <p>{{ skin.description }}</p>
            <div class="skin-tags">
              <span v-if="skin.effects.prismRim">棱镜光边</span>
              <span v-if="skin.effects.ambientAura">柔光光晕</span>
              <span v-if="skin.effects.clickRipple">点击水波纹</span>
              <span v-if="skin.effects.cardSheen">晶面高光</span>
              <span v-if="!skin.builtin" class="custom-tag">自定义包</span>
            </div>
          </div>
          <button
            v-if="!skin.builtin"
            type="button"
            class="skin-delete"
            title="删除该自定义皮肤包"
            @click.stop="handleDeleteSkin(skin.id, skin.name)"
          >
            <Trash2 :size="13" />
          </button>
        </article>
      </div>

      <div v-if="showImportBox" class="import-skin-box">
        <div class="import-tip">
          把你或 AI 生成的皮肤包 JSON 粘贴在下方（自动兼容 ```json 代码块），保存后会存入本机 <code>skins/</code> 目录并立即启用。
        </div>
        <textarea
          v-model="skinJsonDraft"
          rows="7"
          placeholder='粘贴皮肤包 JSON，例如 { "id": "cyber-neon", "name": "赛博霓虹", "mode": "dark", "tokens": { ... } }'
          spellcheck="false"
        />
        <div class="import-actions">
          <button
            type="button"
            class="studio-btn primary"
            :disabled="skinImportBusy || !skinJsonDraft.trim()"
            @click="handleImportSkin"
          >
            <LoaderCircle v-if="skinImportBusy" class="spin" :size="14" />
            保存并立即启用
          </button>
        </div>
      </div>

      <p v-if="skinFeedback" class="studio-feedback" :class="skinFeedbackKind">{{ skinFeedback }}</p>
    </section>

    <!-- Steam Wallpaper Engine & 本地壁纸 -->
    <section class="settings-section studio-section">
      <div class="studio-head">
        <div class="settings-section-title">
          <span>自动扫描本机 Steam Wallpaper Engine（431960）订阅壁纸，支持动态视频与毛玻璃叠加</span>
          <strong><Film :size="15" /> Steam 壁纸与背景</strong>
        </div>
        <div class="studio-actions">
          <button type="button" class="studio-btn primary" :disabled="steamLoading" @click="scanSteam">
            <LoaderCircle v-if="steamLoading" class="spin" :size="14" />
            <RefreshCw v-else :size="14" />
            {{ steamLoading ? "扫描中..." : "重新扫描 Steam 壁纸" }}
          </button>
          <button
            v-if="wallpaperConfig.enabled"
            type="button"
            class="studio-btn danger"
            @click="disableWallpaper"
          >
            <X :size="14" />
            关闭壁纸
          </button>
        </div>
      </div>

      <!-- 壁纸显示调节条 -->
      <div class="wp-controls">
        <label class="wp-slider">
          <span>壁纸显示强度 <b>{{ Math.round(wallpaperConfig.opacity * 100) }}%</b></span>
          <input
            type="range"
            min="0.15"
            max="1"
            step="0.05"
            :value="wallpaperConfig.opacity"
            @input="updateWallpaperConfig({ opacity: Number(($event.target as HTMLInputElement).value) })"
          />
        </label>
        <label class="wp-slider">
          <span>壁纸模糊 <b>{{ wallpaperConfig.blurPx }}px</b></span>
          <input
            type="range"
            min="0"
            max="20"
            step="1"
            :value="wallpaperConfig.blurPx"
            @input="updateWallpaperConfig({ blurPx: Number(($event.target as HTMLInputElement).value) })"
          />
        </label>
        <label class="wp-slider">
          <span>卡片不透明度 <b>{{ Math.round(wallpaperConfig.surfaceGlass * 100) }}%</b></span>
          <input
            type="range"
            min="0.48"
            max="0.96"
            step="0.02"
            :value="wallpaperConfig.surfaceGlass"
            @input="updateWallpaperConfig({ surfaceGlass: Number(($event.target as HTMLInputElement).value) })"
          />
        </label>
        <label class="wp-slider">
          <span>护眼遮罩 <b>{{ Math.round(wallpaperConfig.scrim * 100) }}%</b></span>
          <input
            type="range"
            min="0"
            max="0.8"
            step="0.04"
            :value="wallpaperConfig.scrim"
            @input="updateWallpaperConfig({ scrim: Number(($event.target as HTMLInputElement).value) })"
          />
        </label>
      </div>

      <label class="wp-toggle-bar">
        <div class="wp-toggle-copy">
          <strong>使用其他软件时自动暂停动态壁纸</strong>
          <span>切换至其他窗口或最小化时暂停视频解码与背景动态特效，降低 CPU / GPU 占用</span>
        </div>
        <input
          type="checkbox"
          :checked="wallpaperConfig.pauseOnInactive"
          @change="updateWallpaperConfig({ pauseOnInactive: ($event.target as HTMLInputElement).checked })"
        />
      </label>

      <!-- 自定义 Steam 目录 / 本地文件 -->
      <div class="wp-path-grid">
        <div class="wp-input-row">
          <input
            v-model="steamCustomDir"
            type="text"
            placeholder="可选：手动指定 Steam 目录或 workshop\content\431960 路径"
            @keyup.enter="scanSteam"
          />
          <button type="button" class="studio-btn" :disabled="steamLoading" @click="scanSteam">
            扫描此目录
          </button>
        </div>
        <div class="wp-input-row">
          <input
            v-model="localWallpaperPath"
            type="text"
            placeholder="或直接粘贴本地壁纸路径（支持 .mp4 / .webm / .jpg / .png / .gif）"
            @keyup.enter="applyLocalWallpaper"
          />
          <button
            type="button"
            class="studio-btn"
            :disabled="wpBusy || !localWallpaperPath.trim()"
            @click="applyLocalWallpaper"
          >
            使用本地文件
          </button>
        </div>
      </div>

      <p v-if="wpFeedback" class="studio-feedback" :class="wpFeedbackKind">{{ wpFeedback }}</p>
      <p v-if="steamRoots.length" class="wp-roots">
        已识别 Steam 创意工坊：{{ steamRoots.join(" | ") }}
      </p>

      <!-- Steam 壁纸画廊筛选 -->
      <div v-if="steamItems.length" class="wp-filter-row">
        <label class="wp-search">
          <Search :size="14" />
          <input v-model="steamSearch" type="search" placeholder="搜索壁纸名称或工坊 ID" />
        </label>
        <div class="wp-kind-pills">
          <button
            type="button"
            :class="{ active: steamKindFilter === 'all' }"
            @click="steamKindFilter = 'all'"
          >
            全部 ({{ steamItems.length }})
          </button>
          <button
            type="button"
            :class="{ active: steamKindFilter === 'video' }"
            @click="steamKindFilter = 'video'"
          >
            动态视频 ({{ steamItems.filter((x) => x.playableKind === "video").length }})
          </button>
          <button
            type="button"
            :class="{ active: steamKindFilter === 'image' }"
            @click="steamKindFilter = 'image'"
          >
            图片/场景预览 ({{ steamItems.filter((x) => x.playableKind === "image").length }})
          </button>
        </div>
      </div>

      <div v-if="filteredSteamItems.length" class="wp-gallery">
        <article
          v-for="item in filteredSteamItems"
          :key="item.id"
          class="wp-tile"
          :class="{ active: wallpaperConfig.enabled && wallpaperConfig.steamId === item.id }"
          @click="applySteamWallpaper(item)"
        >
          <div class="wp-thumb">
            <img v-if="item.previewUrl" :src="item.previewUrl" :alt="item.title" loading="lazy" />
            <div v-else class="wp-thumb-empty">
              <ImageIcon :size="22" />
            </div>
            <span class="wp-kind-badge" :class="item.playableKind">
              {{ item.playableKind === "video" ? "视频" : item.kind === "scene" ? "场景图" : "图片" }}
            </span>
          </div>
          <div class="wp-tile-title" :title="item.title">{{ item.title }}</div>
        </article>
      </div>
    </section>
  </section>
</template>

<style scoped>
.skin-studio {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.eyebrow {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #5b7470;
}

.page-header h2 {
  margin: 2px 0 0;
  font-size: 22px;
  font-weight: 900;
}

.active-skin-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid #cce0db;
  background: #eff7f5;
  color: #1c5a4f;
  font-size: 12px;
  font-weight: 800;
}

.studio-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid #d5e2df;
  border-radius: 12px;
  background: #ffffff;
}

.studio-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.studio-head strong {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.studio-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.studio-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border: 1px solid #cad6df;
  border-radius: 7px;
  background: #f5f9f8;
  color: #214e46;
  font-size: 12px;
  font-weight: 750;
  cursor: pointer;
  white-space: nowrap;
}

.studio-btn.primary {
  border-color: #1f5f56;
  background: #1f5f56;
  color: #ffffff;
}

.studio-btn.danger {
  border-color: #e4b5b5;
  background: #fff5f5;
  color: #b83232;
}

.studio-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.skin-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 12px;
}

.skin-card {
  position: relative;
  padding: 13px;
  border: 1.5px solid #dbe7e3;
  border-radius: 12px;
  background: #ffffff;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 9px;
  transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}

.skin-card:hover {
  transform: translateY(-2px);
}

.skin-card.active {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.22);
}

.skin-swatches {
  display: flex;
  align-items: center;
  gap: 6px;
}

.swatch {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  border: 1px solid rgba(128, 128, 148, 0.35);
}

.skin-mode-badge {
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 800;
  background: rgba(128, 145, 170, 0.16);
}

.skin-meta strong {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 850;
}

.skin-meta p {
  margin: 4px 0 0;
  font-size: 11.5px;
  opacity: 0.78;
  line-height: 1.45;
}

.used-tag {
  padding: 1px 7px;
  border-radius: 999px;
  background: #2563eb;
  color: #ffffff;
  font-size: 10px;
  font-style: normal;
  font-weight: 800;
}

.skin-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 8px;
}

.skin-tags span {
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 10.5px;
  font-weight: 700;
  background: rgba(102, 157, 246, 0.14);
}

.skin-delete {
  position: absolute;
  top: 10px;
  right: 10px;
  padding: 4px;
  border: 0;
  border-radius: 6px;
  background: rgba(220, 60, 60, 0.14);
  color: #e05a5a;
  cursor: pointer;
}

.import-skin-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px dashed #9fb8c9;
  border-radius: 10px;
}

.import-tip {
  font-size: 12px;
  opacity: 0.85;
}

.import-skin-box textarea {
  width: 100%;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid #cbd7e0;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 12px;
  resize: vertical;
}

.import-actions {
  display: flex;
  justify-content: flex-end;
}

.wp-controls {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.wp-slider {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(130, 150, 170, 0.22);
  font-size: 11.5px;
  font-weight: 700;
}

.wp-slider span {
  display: flex;
  justify-content: space-between;
}

.wp-slider input {
  width: 100%;
  accent-color: #669df6;
}

.wp-toggle-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  border-radius: 8px;
  border: 1px solid rgba(130, 150, 170, 0.24);
  background: rgba(130, 150, 170, 0.06);
  cursor: pointer;
}

.wp-toggle-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.wp-toggle-copy strong {
  font-size: 12px;
  font-weight: 800;
}

.wp-toggle-copy span {
  font-size: 11px;
  opacity: 0.74;
}

.wp-toggle-bar input[type="checkbox"] {
  width: 17px;
  height: 17px;
  flex-shrink: 0;
  accent-color: #2563eb;
  cursor: pointer;
}

.wp-path-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.wp-input-row {
  display: flex;
  gap: 6px;
}

.wp-input-row input {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  border: 1px solid #cfd9e2;
  border-radius: 7px;
  font-size: 12px;
}

.wp-roots {
  margin: 0;
  font-size: 11px;
  opacity: 0.72;
  word-break: break-all;
}

.wp-filter-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.wp-search {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  border: 1px solid #cfd9e2;
  border-radius: 7px;
  min-width: 240px;
}

.wp-search input {
  border: 0;
  height: 30px;
  background: transparent;
  outline: none;
  font-size: 12px;
  flex: 1;
}

.wp-kind-pills {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.wp-kind-pills button {
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid #cfdce0;
  background: transparent;
  font-size: 11.5px;
  font-weight: 750;
  cursor: pointer;
}

.wp-kind-pills button.active {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
}

.wp-gallery {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 10px;
  max-height: 440px;
  overflow-y: auto;
  padding-right: 4px;
}

.wp-tile {
  border: 1.5px solid rgba(130, 150, 170, 0.24);
  border-radius: 10px;
  overflow: hidden;
  cursor: pointer;
  transition: transform 0.14s ease, border-color 0.14s ease;
}

.wp-tile:hover {
  transform: translateY(-2px);
  border-color: #669df6;
}

.wp-tile.active {
  border-color: #669df6;
  box-shadow: 0 0 0 2px rgba(102, 157, 246, 0.35);
}

.wp-thumb {
  position: relative;
  aspect-ratio: 16 / 9;
  background: #12151e;
  overflow: hidden;
}

.wp-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.wp-thumb-empty {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  color: #6a778a;
}

.wp-kind-badge {
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 2px 6px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 800;
  background: rgba(10, 12, 18, 0.78);
  color: #f2f5ff;
}

.wp-kind-badge.video {
  background: rgba(37, 99, 235, 0.88);
}

.wp-tile-title {
  padding: 7px 8px;
  font-size: 11.5px;
  font-weight: 750;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.studio-feedback {
  margin: 0;
  font-size: 12px;
  font-weight: 700;
}

.studio-feedback.ok {
  color: #27a874;
}

.studio-feedback.err {
  color: #e05252;
}

@media (max-width: 960px) {
  .wp-controls,
  .wp-path-grid {
    grid-template-columns: 1fr;
  }
}
</style>
