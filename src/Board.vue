<script setup>
import { computed, ref } from 'vue'
import {
  ChevronLeft,
  ChevronRight,
  Search,
  Plus,
  Minus,
  Check,
  ArrowUpRight,
  Wrench,
  X,
} from '@lucide/vue'
import { shift, weekday, states, time, hours, availability } from './common'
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
const days = computed(() => {
  const { today, day } = props.board
  const start = day < shift(today, 7) ? 0 : 7
  return Array.from({ length: 7 }, (_, i) => {
    const date = shift(today, i + start)
    return {
      date,
      label: date === today ? '今天' : date === shift(today, 1) ? '明天' : weekday(date),
    }
  })
})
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
  <section class="hero-banner">
    <div class="hero-copy">
      <div class="inline">
        <h1>仪器预约</h1>
        <span class="badge yellow">{{
          board.user.admin ? '全部院系' : board.user.department
        }}</span>
      </div>
      <p>点击任意时段格即可快捷预约（支持选多台），点击仪器名称查看分机号排期与参数详情。</p>
    </div>
    <img class="hero-mascot" src="/walle-3d.svg" width="112" height="112" alt="WALL-E 实验室助手" />
  </section>

  <div class="between toolbar-row">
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
        class="compact"
        :aria-pressed="qualified"
        @click="qualified = !qualified"
      >
        <Check v-if="qualified" />符合资质
      </button>
    </div>
  </div>

  <div class="week" aria-label="选择预约日期">
    <button
      aria-label="前七天"
      :disabled="days[0].date === board.today"
      @click="emit('date', shift(board.day, -7))"
    >
      <ChevronLeft />
    </button>
    <button
      v-for="d in days"
      :key="d.date"
      :aria-label="d.date"
      :aria-pressed="board.day === d.date"
      @click="emit('date', d.date)"
    >
      <span>{{ d.label }}</span><strong>{{ d.date.slice(5).replace('-', '/') }}</strong>
    </button>
    <button
      aria-label="后七天"
      :disabled="days[0].date !== board.today"
      @click="emit('date', shift(board.day, 7))"
    >
      <ChevronRight />
    </button>
  </div>

  <section class="calendar">
    <div class="between legend">
      <h2>
        {{ board.day.slice(0, 4) }} 年 {{ Number(board.day.slice(5, 7)) }} 月
        {{ Number(board.day.slice(8)) }} 日
      </h2>
      <div class="inline keys">
        <span><Plus />可预约</span><span><Minus />已满可候补</span><span><Check />我的预约</span>
      </div>
    </div>
    <div class="gridrow head" aria-hidden="true">
      <strong>仪器信息 · 共 {{ devices.length }} 种</strong>
      <div class="rail">
        <span v-for="h in hours" :key="h">{{ time(h) }}</span>
      </div>
    </div>
    <div v-for="{ e, cells } in devices" :key="e.id" class="gridrow">
      <button class="device" @click="emit('detail', e)" :title="'查看 ' + e.name + ' 排期详情'">
        <strong>{{ e.name }} <ArrowUpRight /></strong>
        <span
          >{{ e.room }} · L{{ e.level }}{{ e.specialized ? ' 专项' : '' }} ·
          {{ e.quantity }} 台</span
        >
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
          :class="{ full: !c.free && !c.past, mine: c.mine, past: c.past }"
          :disabled="c.past"
          :tabindex="c.h === cells.find((item) => !item.past)?.h ? 0 : -1"
          :title="c.label"
          :aria-label="c.label"
          @click="c.mine ? emit('records') : emit('select', e, c.h)"
        >
          <span class="mobile-time">{{ time(c.h) }}</span>
          <X v-if="c.past" /><Check v-else-if="c.mine" /><Wrench
            v-else-if="c.maintenance && !c.free"
          /><Minus v-else-if="!c.free" />
          <strong v-else-if="e.quantity > 1">{{ c.free }}</strong><Plus v-else />
        </button>
      </div>
      <button v-else class="closed" @click="emit('detail', e)">
        <Wrench />{{ states[e.state] }}
      </button>
    </div>
    <div v-if="!devices.length" class="empty">
      <template v-if="board.equipment.length"
        >未找到符合条件的仪器<button @click="reset">清除筛选</button></template
      >
      <template v-else>所在院系暂未开放可预约仪器，请联系管理员配置权限。</template>
    </div>
    <p v-else class="note">每格 1 小时，数字表示该时段剩余台数；点击仪器名称可查看各机号排期。</p>
  </section>
</template>
