<script setup lang="ts">
import { invoke } from "@tauri-apps/api/core"
import { openUrl } from "@tauri-apps/plugin-opener"
import { computed, inject, nextTick, ref, watch } from "vue"
import { ArrowLeft, ExternalLink } from "lucide-vue-next"
import { notifyKey } from "../notifications"
import type { ChampionSummaryItem } from "../types"
import { championName } from "../utils"
import ChampionAvatar from "./ChampionAvatar.vue"
import FriendsTool from "./FriendsTool.vue"
import ReservedTools from "./ReservedTools.vue"

type ToolTab = "liveChampion" | "aramhex" | "aramkit" | "friends" | "reserved"

const props = defineProps<{
  champions: Record<number, ChampionSummaryItem>
  liveChampionId?: number | null
}>()
const emit = defineEmits<{
  openFriend: [payload: { puuid: string; label: string }]
}>()

const ARAMHEX_URL = "https://aramhex.com/"
const ARAMKIT_URL = "https://aramkit.com/zh-CN"

const activeTab = ref<ToolTab>("aramhex")
const visitedTabs = ref<Set<ToolTab>>(new Set(["aramhex"]))
const aramhexFrameRef = ref<HTMLIFrameElement | null>(null)
const aramkitFrameRef = ref<HTMLIFrameElement | null>(null)
const aramkitLiveFrameRef = ref<HTMLIFrameElement | null>(null)
const notify = inject(notifyKey, () => 0)

const liveChampion = computed(() =>
  props.liveChampionId ? props.champions[props.liveChampionId] || null : null,
)
const liveChampionUrl = computed(() => {
  if (!liveChampion.value) return ""
  return aramkitChampionUrl(liveChampion.value)
})
const isExternalWebActive = computed(
  () =>
    activeTab.value === "aramhex" ||
    activeTab.value === "aramkit" ||
    activeTab.value === "liveChampion",
)
const activeExternalUrl = computed(() => {
  if (activeTab.value === "aramhex") return ARAMHEX_URL
  if (activeTab.value === "liveChampion" && liveChampionUrl.value) return liveChampionUrl.value
  return ARAMKIT_URL
})

watch(
  () => liveChampionUrl.value,
  (url) => {
    if (!url && activeTab.value === "liveChampion") {
      activeTab.value = "aramhex"
    }
  },
)

function activateTab(tab: ToolTab) {
  if (tab === "liveChampion" && !liveChampionUrl.value) return
  activeTab.value = tab
  if (!visitedTabs.value.has(tab)) {
    visitedTabs.value = new Set([...visitedTabs.value, tab])
  }
}

async function openExternalInBrowser() {
  try {
    await openUrl(activeExternalUrl.value)
  } catch (error) {
    notify({
      kind: "error",
      title: "打开浏览器失败",
      message: error instanceof Error ? error.message : String(error),
      duration: 7000,
    })
  }
}

function wait(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms))
}

async function goBackActiveFrame() {
  const frame =
    activeTab.value === "aramhex"
      ? aramhexFrameRef.value
      : activeTab.value === "liveChampion"
        ? aramkitLiveFrameRef.value
        : aramkitFrameRef.value
  if (!frame) {
    notify({
      kind: "info",
      title: "内嵌页面未就绪",
      message: "请稍后再试，或在页面内使用 Alt + 左方向键。",
      duration: 5000,
    })
    return
  }

  try {
    frame.focus()
    frame.contentWindow?.focus()
  } catch {
    frame.focus()
  }

  try {
    await nextTick()
    await wait(80)
    await invoke("send_alt_left_shortcut")
  } catch (error) {
    notify({
      kind: "info",
      title: "后退快捷键发送失败",
      message: error instanceof Error ? error.message : String(error),
      duration: 7000,
    })
  }
}

function aramkitChampionUrl(champion: ChampionSummaryItem) {
  const slug = (champion.alias || String(champion.id)).toLowerCase()
  return `${ARAMKIT_URL}/champions/${slug}`
}
</script>

<template>
  <section class="tools-panel">
    <header class="tools-header">
      <div class="tool-tabs" aria-label="工具标签页">
        <button
          v-if="liveChampion"
          class="live-champion-tab"
          :class="{ active: activeTab === 'liveChampion' }"
          :title="`打开 ${championName(champions, liveChampion.id)} 的 AramKit 页面`"
          @click="activateTab('liveChampion')"
        >
          <ChampionAvatar :champion-id="liveChampion.id" :champions="champions" :size="20" />
          {{ championName(champions, liveChampion.id) }}
        </button>
        <button :class="{ active: activeTab === 'aramhex' }" @click="activateTab('aramhex')">
          AramHex
        </button>
        <button :class="{ active: activeTab === 'aramkit' }" @click="activateTab('aramkit')">
          AramKit
        </button>
        <button :class="{ active: activeTab === 'friends' }" @click="activateTab('friends')">
          好友
        </button>
        <button :class="{ active: activeTab === 'reserved' }" @click="activateTab('reserved')">
          快捷工具
        </button>
      </div>

      <div class="tier-actions external-actions" v-show="isExternalWebActive">
        <span class="external-url">{{ activeExternalUrl }}</span>
        <button @click="openExternalInBrowser">
          <ExternalLink :size="15" />
          默认浏览器打开
        </button>
        <button @click="goBackActiveFrame">
          <ArrowLeft :size="15" />
          返回
        </button>
      </div>
    </header>

    <section class="aramkit-tool" v-show="activeTab === 'aramhex'">
      <iframe
        v-if="visitedTabs.has('aramhex')"
        ref="aramhexFrameRef"
        class="aramkit-frame"
        :src="ARAMHEX_URL"
        title="AramHex 海克斯大乱斗数据站"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
        referrerpolicy="no-referrer-when-downgrade"
      ></iframe>
    </section>

    <section class="aramkit-tool" v-show="activeTab === 'aramkit'">
      <iframe
        v-if="visitedTabs.has('aramkit')"
        ref="aramkitFrameRef"
        class="aramkit-frame"
        :src="ARAMKIT_URL"
        title="ARAMKit 第三方页面"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
        referrerpolicy="no-referrer-when-downgrade"
      ></iframe>
    </section>

    <section class="aramkit-tool" v-show="activeTab === 'liveChampion' && liveChampionUrl">
      <iframe
        v-if="visitedTabs.has('liveChampion') && liveChampionUrl"
        ref="aramkitLiveFrameRef"
        class="aramkit-frame"
        :src="liveChampionUrl"
        title="ARAMKit 实时英雄页面"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
        referrerpolicy="no-referrer-when-downgrade"
      ></iframe>
    </section>

    <FriendsTool
      v-show="activeTab === 'friends'"
      :active="activeTab === 'friends'"
      @open-friend="emit('openFriend', $event)"
    />

    <ReservedTools v-show="activeTab === 'reserved'" :active="activeTab === 'reserved'" />
  </section>
</template>

<style scoped>
.tools-panel {
  display: flex;
  min-height: calc(100vh - 52px);
  flex-direction: column;
  gap: 8px;
  padding: 8px 10px 10px;
}

.tools-header,
.tool-tabs,
.tier-actions {
  display: flex;
  align-items: center;
}

.tools-header {
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.tool-tabs {
  gap: 8px;
  flex-wrap: wrap;
}

.tool-tabs button,
.tier-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px solid #d9e5e2;
  border-radius: 8px;
  color: #30454a;
  background: #f8fbfa;
  font-size: 13px;
  font-weight: 900;
  line-height: 1;
  padding: 9px 12px;
  cursor: pointer;
}

.tool-tabs button.active,
.tier-actions button:hover {
  border-color: #1f6f62;
  color: #f7fffc;
  background: #1f6f62;
}

.tool-tabs .live-champion-tab {
  border-color: #c7d8d4;
  background: linear-gradient(180deg, #ffffff 0%, #eef6f4 100%);
}

.tool-tabs .live-champion-tab.active {
  border-color: #1f6f62;
  background: linear-gradient(180deg, #2b8a78 0%, #1f6f62 100%);
}

.aramkit-tool {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
}

.aramkit-frame {
  width: 100%;
  min-height: 0;
  flex: 1;
  border: 1px solid #dce8e5;
  border-radius: 8px;
  background: #ffffff;
}

.tier-actions {
  justify-content: flex-end;
  gap: 8px;
}

.external-actions {
  min-width: 0;
}

.external-url {
  overflow: hidden;
  min-width: 0;
  color: #52666b;
  font-size: 12px;
  font-weight: 900;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
