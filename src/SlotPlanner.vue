<script setup>
import { computed, ref, watch } from 'vue'
import { ArrowRight, RotateCw } from '@lucide/vue'
import { api, time, weekday, hours } from './common'

const props = defineProps({
  board: Object,
  device: Object,
  quantity: Number,
  duration: Number,
  start: Number,
  busy: Boolean,
})
defineEmits(['choose'])
const rows = ref([])
const loading = ref(true)
const error = ref('')
const retry = ref(0)
const later = ref(false)
let previousDay
const codes = {
  past: ['·', '时段已开始'],
  mine: ['我', '已有预约或候补'],
  quota: ['额', '院系机时不足'],
  insufficient: ['—', '连续空闲台数不足'],
  ineligible: ['证', '资质或停权限制'],
}
const query = computed(() =>
  new URLSearchParams({
    equipment: props.device.id,
    duration: props.duration,
    quantity: props.quantity,
  }).toString(),
)

watch(
  [query, () => props.board, retry],
  async ([params], _, onCleanup) => {
    let active = true
    onCleanup(() => {
      active = false
    })
    loading.value = true
    error.value = ''
    rows.value = []
    try {
      const data = await api('/planner?' + params)
      if (!active) return
      rows.value = data
      if (!previousDay || previousDay !== props.board.day)
        later.value = data.findIndex((r) => r.day === props.board.day) >= data.length / 2
      previousDay = props.board.day
    } catch (err) {
      if (active) error.value = err instanceof TypeError ? '无法连接服务器' : err.message
    } finally {
      if (active) loading.value = false
    }
  },
  { immediate: true },
)

const days = computed(() => [...new Set(rows.value.map((r) => r.day))])
const available = computed(() => rows.value.filter((r) => r.status === 'open'))
const sameTime = computed(() =>
  available.value.find((r) => r.day > props.board.day && r.start_hour === props.start),
)
const options = computed(() =>
  [
    { title: '最早', slot: available.value[0] },
    { title: '下次同一时刻', slot: sameTime.value },
  ].filter((o, i) => o.slot && (!i || o.slot !== available.value[0])),
)
const lines = computed(() =>
  hours.slice(0, 15 - props.duration).map((h) => {
    const cells = rows.value.filter((r) => r.start_hour === h)
    // One Tab stop per week per row. Arrow keys reach the other open cells.
    const open = (r) => r.status === 'open'
    const stops = [cells.slice(0, 7).find(open), cells.slice(7).find(open)]
    return { hour: h, cells, stops }
  }),
)
function label(r) {
  return (
    r.day +
    ' ' +
    time(r.start_hour) +
    ' – ' +
    time(r.start_hour + props.duration) +
    ' · ' +
    (codes[r.status]?.[1] ?? '可选') +
    '，全程空闲 ' +
    r.available +
    ' 台'
  )
}
const short = (day) => Number(day.slice(5, 7)) + '/' + Number(day.slice(8))
function navigate(event) {
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    const direction = event.key === 'ArrowUp' ? 'previousElementSibling' : 'nextElementSibling'
    const index = [...event.currentTarget.children].indexOf(event.target)
    let row = event.currentTarget[direction]
    while (row) {
      const next = row.children[index]
      if (next?.matches('button:enabled')) {
        next.focus()
        break
      }
      row = row[direction]
    }
    return
  }
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
  const items = [...event.currentTarget.querySelectorAll('button:enabled')].filter(
    (b) => b.offsetWidth,
  )
  const index = items.indexOf(event.target)
  if (index < 0) return
  event.preventDefault()
  items[index + (event.key === 'ArrowLeft' ? -1 : 1)]?.focus()
}
</script>
<template>
  <section class="planner" aria-label="14 天空档图" :aria-busy="loading">
    <div class="between">
      <h3>
        14 天空档图 <span>{{ quantity }} 台 × {{ duration }} 小时</span>
      </h3>
      <button type="button" class="plain" :disabled="busy || loading" @click="retry++">
        <RotateCw />更新空档
      </button>
    </div>
    <p v-if="loading" role="status">正在核对连续空闲机号和准入条件…</p>
    <p v-else-if="error" role="alert">{{ error }}，可点击「更新空档」重试。</p>
    <template v-else>
      <div class="inline picks">
        <strong role="status">{{ available.length }} 个可选开始时间</strong>
        <button
          v-for="o in options"
          :key="o.title"
          type="button"
          :disabled="busy"
          @click="$emit('choose', o.slot)"
        >
          {{ o.title }} · {{ short(o.slot.day) }} {{ time(o.slot.start_hour) }}<ArrowRight />
        </button>
      </div>
      <p class="guide">点击绿色数字填入时间，数字为全程空闲台数。提交时会重新核验。</p>
      <div class="period">
        <button type="button" :aria-pressed="!later" @click="later = false">前 7 天</button>
        <button type="button" :aria-pressed="later" @click="later = true">后 7 天</button>
      </div>
      <div class="matrix" :class="{ later }">
        <div class="line dates">
          <span>开始</span>
          <span v-for="d in days" :key="d" :class="{ target: d === board.day }">
            {{ d === board.today ? '今天' : weekday(d) }}<b>{{ short(d) }}</b>
          </span>
        </div>
        <div
          v-for="line in lines"
          :key="line.hour"
          class="line"
          role="group"
          :aria-label="time(line.hour) + ' 开始'"
          @keydown="navigate"
        >
          <span :class="{ target: line.hour === start }">{{ time(line.hour) }}</span>
          <button
            v-for="r in line.cells"
            :key="r.day"
            type="button"
            :disabled="busy || r.status !== 'open'"
            :tabindex="line.stops.includes(r) ? 0 : -1"
            :title="label(r)"
            :aria-label="label(r)"
            :class="[
              'slot-' + r.status,
              {
                spare: r.status === 'open' && r.available > quantity,
                chosen: r.day === board.day && line.hour === start,
              },
            ]"
            @click="$emit('choose', r)"
          >
            {{ codes[r.status]?.[0] ?? r.available }}
          </button>
        </div>
      </div>
      <div class="inline legend">
        <span v-for="([icon, text], code) in codes" :key="code"
          ><b>{{ icon }}</b
          >{{ text }}</span
        >
      </div>
    </template>
  </section>
</template>
<style scoped>
.planner {
  scroll-margin-top: 116px;
  border: var(--rule);
  background: var(--bg);
  padding: 14px 18px 16px;
  border-radius: 14px;
  min-width: 0;
  font-size: 13px;
}
h3 span {
  font-size: 13px;
  color: var(--ink-muted);
  margin-left: 8px;
  font-weight: 500;
}
.planner button {
  font-size: 13px;
  min-height: 32px;
  padding: 5px 10px;
}
.planner svg {
  width: 15px;
  height: 15px;
}
.picks {
  margin: 8px 0;
}
.picks strong {
  color: var(--green-ink);
}
.guide,
.legend,
.dates,
.line > span {
  color: var(--ink-muted);
  font-size: 12px;
}
.matrix {
  margin: 12px 0;
  display: grid;
  gap: 4px;
}
.line {
  display: grid;
  grid-template-columns: 50px repeat(14, minmax(0, 1fr));
  gap: 4px;
  text-align: center;
  align-items: center;
}
.dates b {
  display: block;
  color: var(--ink);
}
.dates {
  margin-bottom: 4px;
}
.line .target,
.line .target b {
  font-weight: 700;
  color: var(--amber-ink);
}
.line button {
  scroll-margin-top: 116px;
  min-height: 27px;
  border-radius: 5px;
  padding: 0;
  background: var(--surface-muted);
  border: 1px solid transparent;
  color: var(--ink-muted);
  opacity: 1;
  font-size: 12px;
}
.line .slot-open {
  color: var(--green-ink);
  background: var(--green-soft);
}
.line .spare {
  background: color-mix(in srgb, var(--green-soft), var(--green-ink) 14%);
}
.line .slot-past {
  background: var(--surface);
}
.line .slot-mine {
  background: var(--amber-soft);
  color: var(--amber-ink);
}
.line .chosen {
  border-color: var(--focus);
  box-shadow: inset 0 0 0 1px var(--focus);
}
.line button:enabled:is(:hover, :focus-visible) {
  background: var(--brand-accent);
  color: var(--on-accent);
  border-color: var(--focus);
}
.legend {
  gap: 6px 16px;
}
.legend b {
  display: inline-block;
  text-align: center;
  width: 20px;
  background: var(--surface-muted);
  margin-right: 4px;
  border-radius: 4px;
}
.period {
  display: none;
}
@media (max-width: 840px) {
  .planner {
    padding: 10px;
  }
  .line {
    grid-template-columns: 38px repeat(7, minmax(0, 1fr));
    gap: 3px;
  }
  .line button {
    min-height: 33px;
  }
  .period {
    display: flex;
    gap: 4px;
    margin-top: 12px;
  }
  .period button {
    flex: 1;
  }
  .period button[aria-pressed='true'] {
    color: var(--on-accent);
    background: var(--brand-accent);
    border-color: transparent;
  }
  .matrix:not(.later) .line > :nth-child(n + 9),
  .matrix.later .line > :nth-child(n + 2):nth-child(-n + 8) {
    display: none;
  }
  .dates,
  .line > span {
    font-size: 11px;
  }
  .picks strong {
    width: 100%;
  }
}
@media (max-width: 400px) {
  .planner {
    margin-inline: -10px;
    padding: 8px;
  }
  .line {
    gap: 2px;
  }
  .dates b {
    font-size: 10px;
  }
}
</style>
