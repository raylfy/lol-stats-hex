<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { ArrowLeft, X } from "lucide-vue-next"
import type {
  ChampionSummaryItem,
  GameAssetBundle,
  OpenMatchPayload,
  RecentGame,
} from "../../types"
import { championName } from "../../utils"
import ChampionAvatar from "../../components/ChampionAvatar.vue"
import GameRecordList from "../../components/GameRecordList.vue"
import type { DrilldownHeroRow, DrilldownRequest } from "../types"
import { pct, wrTone } from "../shared/matchUtils"

const props = defineProps<{
  request: DrilldownRequest | null
  champions: Record<number, ChampionSummaryItem>
  gameAssets: GameAssetBundle
  sgpServerId?: string
  ownerLabel: string
  ownerPuuid?: string
}>()

const emit = defineEmits<{
  close: []
  openMatch: [payload: OpenMatchPayload]
}>()

const selectedFriendHero = ref<DrilldownHeroRow | null>(null)

watch(
  () => props.request,
  () => {
    selectedFriendHero.value = null
  },
)

const activeMatches = computed<RecentGame[]>(() => {
  if (selectedFriendHero.value) return selectedFriendHero.value.matches
  return props.request?.matches || []
})

const sortedMatches = computed<RecentGame[]>(() =>
  [...activeMatches.value].sort((a, b) => b.gameCreation - a.gameCreation),
)

const activeHeading = computed(() => {
  if (selectedFriendHero.value && props.request?.friendTopHeroes) {
    const hName = championName(props.champions, selectedFriendHero.value.championId)
    return `${props.request.friendTopHeroes.friendName} · ${hName}（${selectedFriendHero.value.games} 局）`
  }
  return props.request?.title || ""
})

function openFriendHero(hero: DrilldownHeroRow) {
  selectedFriendHero.value = hero
}

function handleOpenMatch(payload: OpenMatchPayload) {
  emit("close")
  emit("openMatch", payload)
}
</script>

<template>
  <Teleport to="body">
    <div v-if="props.request" class="drill-backdrop" @click.self="emit('close')">
      <section class="drill-dialog" role="dialog" aria-modal="true">
        <header class="drill-head">
          <div class="drill-head-left">
            <button
              v-if="selectedFriendHero"
              type="button"
              class="drill-back"
              @click="selectedFriendHero = null"
            >
              <ArrowLeft :size="15" />
              返回前 10 英雄
            </button>
            <div>
              <h3>{{ activeHeading }}</h3>
              <p v-if="props.request.subtitle && !selectedFriendHero">
                {{ props.request.subtitle }}
              </p>
              <p v-else>点击任意对局行，直接打开 lol-stats 原生十人详细战绩页</p>
            </div>
          </div>
          <button type="button" class="drill-close" aria-label="关闭" @click="emit('close')">
            <X :size="16" />
          </button>
        </header>

        <div class="drill-body">
          <div
            v-if="props.request.friendTopHeroes && !selectedFriendHero"
            class="friend-hero-grid"
          >
            <button
              v-for="(hero, idx) in props.request.friendTopHeroes.heroes"
              :key="hero.championId"
              type="button"
              class="friend-hero-card"
              @click="openFriendHero(hero)"
            >
              <span class="fh-rank">{{ idx + 1 }}</span>
              <ChampionAvatar
                :champion-id="hero.championId"
                :champions="props.champions"
                :size="38"
              />
              <div class="fh-info">
                <strong>{{ championName(props.champions, hero.championId) }}</strong>
                <span>{{ hero.games }} 局 · 赢 {{ hero.wins }} 局</span>
              </div>
              <div class="fh-wr" :class="`tone-${wrTone(hero.wins / Math.max(1, hero.games))}`">
                {{ pct(hero.wins / Math.max(1, hero.games)) }}
              </div>
            </button>
          </div>

          <GameRecordList
            v-else
            :games="sortedMatches"
            :champions="props.champions"
            :game-assets="props.gameAssets"
            :sgp-server-id="props.sgpServerId"
            :owner-label="props.ownerLabel"
            :owner-puuid="props.ownerPuuid"
            external-detail
            @open-match="handleOpenMatch"
          />
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.drill-backdrop {
  position: fixed;
  inset: 0;
  z-index: 900;
  display: grid;
  place-items: center;
  padding: 28px;
  background: rgba(18, 28, 34, 0.48);
  backdrop-filter: blur(4px);
}

.drill-dialog {
  width: min(1040px, 94vw);
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid #d4dde6;
  border-radius: 10px;
  background: #f4f7f6;
  box-shadow: 0 22px 60px rgba(18, 32, 42, 0.25);
}

.drill-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid #d8dee8;
  background: #fff;
}

.drill-head-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.drill-head h3 {
  margin: 0;
  font-size: 16px;
  color: #172033;
}

.drill-head p {
  margin: 2px 0 0;
  font-size: 12px;
  color: #6c7a89;
}

.drill-back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 6px;
  background: #d9e9e5;
  color: #1f4f48;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.drill-close {
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  border-radius: 7px;
  background: #eef3f5;
  color: #3a4c54;
  cursor: pointer;
}

.drill-close:hover {
  background: #dfe9ec;
}

.drill-body {
  overflow: auto;
  padding: 14px 16px 18px;
}

.friend-hero-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.friend-hero-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 14px;
  border: 1px solid #d8dee8;
  border-radius: 8px;
  background: #fff;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.12s ease;
}

.friend-hero-card:hover {
  border-color: #2e7d6b;
  transform: translateY(-1px);
}

.fh-rank {
  width: 22px;
  text-align: center;
  font-size: 13px;
  font-weight: 800;
  color: #2e7d6b;
}

.fh-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.fh-info strong {
  font-size: 14px;
  color: #172033;
}

.fh-info span {
  font-size: 12px;
  color: #788397;
}

.fh-wr {
  font-size: 15px;
  font-weight: 800;
}

.tone-green {
  color: #1f8a5e;
}
.tone-red {
  color: #c24b45;
}
.tone-accent {
  color: #24685a;
}
</style>
