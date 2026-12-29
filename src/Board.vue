<script setup>
import { computed, ref } from 'vue'
import {
  Search,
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
} from '@lucide/vue'
import WeekPicker from './WeekPicker.vue'
import { states, time, hours, availability } from './common'
const icons = {
  显微成像: Microscope,
  色谱分析: TestTubes,
  光谱分析: AudioLines,
  材料表征: Atom,
  样品制备: FlaskConical,
}
const props = defineProps({ board: Object })
const emit = defineEmits(['date', 'select', 'detail', 'records'])
const search = ref(''),
  category = ref(''),
  qualified = ref(false)
function reset() {
  search.value = ''
  category.value = ''
  qualified.value = false
}
function moveHour(event) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (!step) return
  event.preventDefault()
  const items = [...event.currentTarget.querySelectorAll('button:enabled')]
  items[items.indexOf(event.target) + step]?.focus()
}
function describe(e, h) {
  const stats = availability(props.board, e, h, h + 1)
  const label = stats.past
    ? '已过时'
    : stats.mine
      ? '我的预约'
      : stats.free
        ? '剩余 ' + stats.free + ' 台'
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

      <button
        v-if="devices.length && (search || category || qualified)"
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
      <button class="device" @click="emit('detail', e)" :title="'查看 ' + e.name + ' 排期详情'">
        <span class="device-icon" :data-category="e.category"
          ><component :is="icons[e.category] || FlaskConical"
        /></span>
        <span class="device-copy"
          ><strong>{{ e.name }} <ArrowUpRight /></strong>
          <span
            >{{ e.room }} · L{{ e.level }}{{ e.specialized ? ' 专项' : '' }} ·
            {{ e.quantity }} 台</span
          >
        </span>
      </button>
      <div
        v-if="e.state === 'online'"
        class="rail"
        @keydown="moveHour"
        role="group"
        :aria-label="e.name + '，左右键选择时段'"
      >
        <button
          v-for="c in cells"
          :key="c.h"
          class="cell"
          :class="{ full: !c.free, service: c.maintenance && !c.free, mine: c.mine, past: c.past }"
          :disabled="c.past"
          :tabindex="c.h === cells.find((item) => !item.past)?.h ? 0 : -1"
          :title="c.label"
          :aria-label="c.label"
          @click="
            board.user.admin ? emit('detail', e) : c.mine ? emit('records') : emit('select', e, c.h)
          "
        >
          <span class="mobile-time">{{ time(c.h) }}</span>
          <X v-if="c.past" /><Check v-else-if="c.mine" /><Wrench
            v-else-if="c.maintenance && !c.free"
          /><Minus v-else-if="!c.free" /> <strong v-else-if="e.quantity > 1">{{ c.free }}</strong><i
            v-else
            class="free-dot"
          />
        </button>
      </div>
      <button v-else class="closed" @click="emit('detail', e)">
        <Wrench />{{ states[e.state] }}
      </button>
    </div>
    <div v-if="!devices.length" class="empty">
      <template v-if="board.equipment.length"
        ><SearchX />未找到符合条件的仪器<button @click="reset">清除筛选</button></template
      >
      <template v-else>所在院系暂未开放可预约仪器，请联系管理员配置权限。</template>
    </div>
    <p v-else class="note">
      <Info />每格 1 小时，数字表示剩余台数。{{
        board.user.admin ? '选择仪器查看分机排期。' : '选择时段快捷预约，点击仪器名称查看分机排期。'
      }}
    </p>
  </section>
</template>
