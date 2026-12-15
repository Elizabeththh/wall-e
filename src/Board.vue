<script setup>
import { computed, ref } from 'vue'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  Microscope,
  FlaskConical,
  ChartNoAxesCombined,
  Atom,
  Orbit,
  Box,
  MapPin,
  Wrench,
  Plus,
  ChevronDown,
} from 'lucide-vue-next'
import { range, shift, states, time, hours } from './common'
const props = defineProps({ board: Object })
const emit = defineEmits(['date', 'select'])
const icons = {
  显微成像: Microscope,
  色谱分析: FlaskConical,
  光谱分析: ChartNoAxesCombined,
  样品制备: Orbit,
  材料表征: Atom,
}
const search = ref(''),
  category = ref('')
const devices = computed(() =>
  props.board.equipment.filter(
    (e) =>
      (!category.value || e.category === category.value) &&
      [e.name, e.model, e.room].join(' ').toLowerCase().includes(search.value.trim().toLowerCase()),
  ),
)
const formatted = computed(() =>
  new Date(props.board.day + 'T00:00Z').toLocaleDateString('zh-CN', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    weekday: 'short',
    timeZone: 'Asia/Shanghai',
  }),
)
const past = (h) => props.board.day === props.board.today && h <= props.board.hour
</script>
<template>
  <section class="hero">
    <h1>设备预约</h1>
    <p>选择空闲时段预约设备，已占用时段可加入候补。</p>
    <img src="/lab.svg" alt="实验台旁的 WALL-E" />
  </section>
  <div class="toolbar">
    <div class="inline datebar">
      <button
        class="square"
        aria-label="上一天"
        :disabled="board.day === board.today"
        @click="emit('date', shift(board.day, -1))"
      >
        <ChevronLeft />
      </button>
      <label class="day"
        ><CalendarDays />{{ formatted
        }}<input
          aria-label="选择日期"
          type="date"
          :min="board.today"
          :max="shift(board.today, 13)"
          :value="board.day"
          @input="$event.target.value && emit('date', $event.target.value)"
          @click="$event.target.showPicker?.()"
      /></label>
      <button
        class="square"
        aria-label="下一天"
        :disabled="board.day === shift(board.today, 13)"
        @click="emit('date', shift(board.day, 1))"
      >
        <ChevronRight />
      </button>
      <button class="today" @click="emit('date', board.today)">今天</button>
    </div>
    <div class="inline filters">
      <label class="search"
        ><Search /><input
          type="search"
          v-model="search"
          placeholder="搜索设备、型号或房间"
          aria-label="搜索设备"
      /></label>
      <label class="filter"
        ><SlidersHorizontal /><select aria-label="设备类别" v-model="category">
          <option value="">全部类别</option>
          <option v-for="item in new Set(board.equipment.map((e) => e.category))" :key="item">
            {{ item }}
          </option></select
        ><ChevronDown
      /></label>
    </div>
  </div>
  <section class="panel calendar">
    <div class="legend">
      <h2>
        预约日程 <small>{{ devices.length }} 台设备</small>
      </h2>
      <div class="inline keys">
        <span>空闲</span><span>已占用</span><span>我的预约</span><span>维护 / 停用</span>
      </div>
    </div>
    <div class="scroll">
      <div class="gridrow head">
        <div class="fixed">设备信息</div>
        <div class="rail">
          <span v-for="h in hours" :key="h">{{ time(h) }}</span><span class="last">22:00</span>
        </div>
      </div>
      <div v-for="e in devices" :key="e.id" class="gridrow">
        <button class="fixed device" @click="emit('select', e)">
          <span class="icon" :class="'color' + ((e.id - 1) % 6)"
            ><component :is="icons[e.category] || Box"
          /></span>
          <span
            ><strong>{{ e.name }}</strong
            ><small><MapPin />{{ e.room }}<i />L{{ e.level }}</small></span
          >
        </button>
        <div v-if="e.state === 'online'" class="rail">
          <button
            class="cell"
            v-for="h in hours"
            :key="h"
            :disabled="past(h)"
            :aria-label="e.name + ' ' + time(h)"
            @click="emit('select', e, h)"
          >
            <Plus />
          </button>
          <button
            v-for="s in board.slots.filter((s) => s.equipment_id === e.id)"
            :key="s.start"
            class="slot"
            :class="{ mine: s.mine, ended: past(s.start) }"
            :style="{
              left: ((s.start - 8) * 100) / 14 + '%',
              width: 'calc(' + ((s.end - s.start) * 100) / 14 + '% - 8px)',
            }"
            :title="range(s)"
            @click="emit('select', e, s.start, s.end)"
          >
            {{ s.end - s.start === 1 ? '1h' : range(s) }}
          </button>
        </div>
        <button v-else class="closed" @click="emit('select', e)">
          <Wrench />{{ states[e.state] }}
        </button>
      </div>
    </div>
    <div v-if="!devices.length" class="empty">
      未找到匹配的设备
      <button
        @click="
          () => {
            search = ''
            category = ''
          }
        "
      >
        清除筛选
      </button>
    </div>
  </section>
</template>
