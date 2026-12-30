<script setup>
import { computed, ref } from 'vue'
import {
  Search,
  Star,
  BadgeCheck,
  Minus,
  Check,
  ArrowUpRight,
  Wrench,
  X,
  Microscope,
  FlaskConical,
  AudioLines,
  Atom,
  TestTubes,
  Info,
  SearchX,
  RotateCcw,
  Clock3,
} from '@lucide/vue'
import WeekPicker from './WeekPicker.vue'
import { states, time, hours, availability, moveFocus } from './common'
const icons = {
  显微成像: Microscope,
  色谱分析: TestTubes,
  光谱分析: AudioLines,
  材料表征: Atom,
  样品制备: FlaskConical,
}
const props = defineProps({ board: Object })
const emit = defineEmits(['date', 'select', 'detail', 'records', 'favorite'])
const search = ref(''),
  category = ref(''),
  favorites = ref(false),
  qualified = ref(false)
function reset() {
  search.value = ''
  category.value = ''
  favorites.value = false
  qualified.value = false
}
function describe(e, h) {
  const stats = availability(props.board, e, h, h + 1)
  const label = stats.past
    ? '已过时'
    : stats.waiting
      ? '我的候补'
      : stats.mine
        ? '我的预约'
        : stats.free
          ? '空闲'
          : props.board.user.admin
            ? '已占用'
            : '已满，可候补'
  return {
    ...stats,
    h,
    label:
      e.name +
      ' ' +
      time(h) +
      ' ' +
      label +
      (stats.maintenance ? '，维护 ' + stats.maintenance + ' 台' : ''),
  }
}
const devices = computed(() =>
  props.board.equipment
    .filter(
      (e) =>
        (!favorites.value || e.favorite) &&
        (!qualified.value || e.level <= e.day_level) &&
        (!category.value || e.category === category.value) &&
        [e.name, e.model, e.room]
          .join(' ')
          .toLowerCase()
          .includes(search.value.trim().toLowerCase()),
    )
    .map((e) => ({ e, cells: hours.map((h) => describe(e, h)) })),
)
</script>
<template>
  <div class="between title">
    <div class="inline">
      <h1>仪器预约</h1>
      <span class="badge yellow">{{ board.user.admin ? '全部院系' : board.user.department }}</span>
    </div>
    <div class="inline filters">
      <label class="search"
        ><Search /><input
          type="search"
          v-model="search"
          placeholder="搜索仪器、型号或房间"
          aria-label="搜索仪器"
      /></label>
      <select aria-label="仪器类别" v-model="category">
        <option value="">全部类别</option>
        <option v-for="item in new Set(board.equipment.map((e) => e.category))" :key="item">
          {{ item }}
        </option>
      </select>
      <button
        v-if="!board.user.admin"
        class="qualified"
        :aria-pressed="qualified"
        @click="qualified = !qualified"
      >
        <BadgeCheck />符合资质
      </button>

      <button class="qualified favorites" :aria-pressed="favorites" @click="favorites = !favorites">
        <Star />常用
      </button>
      <button
        v-if="devices.length && (search || category || qualified || favorites)"
        class="square"
        title="清除筛选"
        aria-label="清除筛选"
        @click="reset"
      >
        <RotateCcw />
      </button>
    </div>
  </div>
  <section class="calendar">
    <WeekPicker :board="board" @date="emit('date', $event)" />
    <div class="gridrow head" aria-hidden="true">
      <strong>仪器信息 · 共 {{ devices.length }} 种</strong>
      <div class="rail">
        <span v-for="h in hours" :key="h">{{ time(h) }}</span>
      </div>
    </div>
    <div v-for="{ e, cells } in devices" :key="e.id" class="gridrow">
      <div class="device-row">
        <button
          class="plain star"
          :aria-label="(e.favorite ? '取消收藏' : '收藏') + e.name"
          :title="e.favorite ? '取消收藏' : '加入常用仪器'"
          :aria-pressed="e.favorite"
          @click="emit('favorite', e)"
        >
          <Star />
        </button>
        <button class="device" @click="emit('detail', e)" :title="'查看 ' + e.name + ' 排期详情'">
          <span class="device-icon"><component :is="icons[e.category] || FlaskConical" /></span>
          <span class="device-copy"
            ><strong>{{ e.name }} <ArrowUpRight /></strong>
            <span
              >{{ e.room }} · L{{ e.level }}{{ e.specialized ? ' 专项' : '' }} ·
              {{ e.category }}</span
            >
          </span>
        </button>
      </div>
      <div
        v-if="e.state === 'online'"
        class="rail"
        @keydown="moveFocus"
        role="group"
        :aria-label="e.name + '，左右键选择时段'"
      >
        <button
          v-for="c in cells"
          :key="c.h"
          class="cell"
          :class="{
            available: c.free && !c.mine && !c.past,
            full: !c.free,
            service: c.maintenance && !c.free,
            mine: c.mine,
            past: c.past,
          }"
          :disabled="c.past"
          :tabindex="c.h === cells.find((item) => !item.past)?.h ? 0 : -1"
          :title="c.label"
          :aria-label="c.label"
          @click="
            board.user.admin
              ? emit('detail', e)
              : c.mine
                ? emit('records', c.bookingId)
                : emit('select', e, c.h)
          "
        >
          <span class="mobile-time">{{ time(c.h) }}</span>
          <X v-if="c.past" /><Clock3 v-else-if="c.waiting" /><Check v-else-if="c.mine" /><Wrench
            v-else-if="c.maintenance && !c.free"
          /><Minus v-else-if="!c.free" />
        </button>
      </div>
      <button v-else class="closed" @click="emit('detail', e)">
        <Wrench />{{ states[e.state] }}
      </button>
    </div>
    <div v-if="!devices.length" class="empty">
      <template v-if="board.equipment.length"
        ><SearchX />{{
          favorites && !board.equipment.some((e) => e.favorite)
            ? '还没有常用仪器，点击仪器旁的星标即可收藏。'
            : '未找到符合条件的仪器'
        }}<button @click="reset">清除筛选</button></template
      >
      <template v-else>所在院系暂未开放可预约仪器，请联系管理员配置权限。</template>
    </div>
    <p v-else class="note">
      <Info />每格 1 小时。{{
        board.user.admin
          ? '选择仪器查看分机排期。'
          : '选择时段查看可用台数并预约，点击仪器名称查看分机排期。'
      }}
    </p>
  </section>
</template>

<style scoped>
.device-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 8px;
}
.device-row .device {
  order: -1;
  min-width: 0;
  padding-right: 0;
}
.star {
  flex: none;
  padding: 0;
  width: 34px;
  min-height: 38px;
  color: var(--ink-subtle);
}
.star[aria-pressed='true'],
.star:hover {
  color: var(--focus);
}
.star[aria-pressed='true'] svg,
.favorites[aria-pressed='true'] svg {
  fill: var(--brand-accent);
}
@media (max-width: 1100px) {
  .device-row {
    padding-right: 2px;
  }
  .device-copy strong svg {
    display: none;
  }
}
@media (max-width: 880px) {
  .star {
    width: 42px;
    min-height: 42px;
  }
}
@media (max-width: 720px) {
  .filters .qualified {
    padding-inline: 8px;
    gap: 4px;
  }
  .filters select {
    min-width: 106px;
  }
}
</style>
