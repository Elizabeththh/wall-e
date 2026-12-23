<script setup>
import { computed, ref, watch } from 'vue'
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  Check,
  X,
  Wrench,
} from '@lucide/vue'
import { api, shift, weekday, states, time, hours, availability, formatUnits } from './common'

const props = defineProps({
  board: Object,
  device: Object,
  busy: Boolean,
  error: String,
})
const emit = defineEmits(['back', 'date', 'book', 'records', 'profile'])

const start = ref(8)
const end = ref(9)
const quantity = ref(1)
const purpose = ref('')

const options = ref(null)
const finding = ref(false)
const message = ref('')
const criteria = computed(() =>
  new URLSearchParams({
    equipment: props.device.id,
    date: props.board.day,
    start: start.value,
    duration: end.value - start.value,
    quantity: quantity.value,
  }).toString(),
)
watch(criteria, () => {
  options.value = null
  message.value = ''
})
async function findSlots() {
  const query = criteria.value
  finding.value = true
  message.value = ''
  try {
    const rows = await api('/suggestions?' + query)
    if (criteria.value === query) options.value = rows
  } catch (err) {
    if (criteria.value === query) message.value = err.message
  } finally {
    finding.value = false
  }
}
function chooseSlot(slot) {
  start.value = slot.start_hour
  end.value = slot.end_hour
}
function pickDefaultStart() {
  const first = hours.find((h) => {
    const a = availability(props.board, props.device, h, h + 1)
    return a.free && !a.mine && !a.past
  })
  const fallback =
    props.board.day === props.board.today ? Math.min(21, Math.max(8, props.board.hour + 1)) : 8
  start.value = first ?? fallback
  end.value = start.value + 1
  quantity.value = 1
}

watch(
  () => [props.device?.id, props.board?.day],
  () => pickDefaultStart(),
  { immediate: true },
)

const days = computed(() => {
  const { today, day } = props.board
  const offset = day < shift(today, 7) ? 0 : 7
  return Array.from({ length: 7 }, (_, i) => {
    const date = shift(today, i + offset)
    return {
      date,
      label: date === today ? '今天' : date === shift(today, 1) ? '明天' : weekday(date),
    }
  })
})

const unitRows = computed(() => {
  const d = props.device
  if (!d) return []
  const devSlots = props.board.slots.filter((s) => s.equipment_id === d.id)
  return Array.from({ length: d.quantity }, (_, idx) => {
    const unit = idx + 1
    let freeCount = 0
    const cells = hours.map((h) => {
      const past = props.board.today === props.board.day && h <= props.board.hour
      const slot = devSlots.find((s) => s.unit === unit && s.start <= h && s.end > h)
      const mine = Boolean(slot?.mine)
      const taken = Boolean(slot && !mine)
      if (!past && !slot) freeCount++
      const label = past
        ? `${unit} 号机 ${time(h)} 已过时`
        : slot?.maintenance
          ? `${unit} 号机 ${time(h)} 维护中`
          : mine
            ? `${unit} 号机 ${time(h)} 我的预约`
            : taken
              ? `${unit} 号机 ${time(h)} 已被占用`
              : `${unit} 号机 ${time(h)} 空闲可预约`
      return { h, past, mine, taken, maintenance: slot?.maintenance, free: !past && !slot, label }
    })
    return { unit, freeCount, cells }
  })
})

const summary = computed(() => {
  const d = props.device
  if (!d) return { freeHours: 0, totalHours: 0, rate: 0 }
  const totalHours = unitRows.value.reduce(
    (sum, r) => sum + r.cells.filter((c) => !c.past).length,
    0,
  )
  const freeHours = unitRows.value.reduce((sum, r) => sum + r.freeCount, 0)
  const rate = totalHours ? Math.round((freeHours / totalHours) * 100) : 0
  return { freeHours, totalHours, rate }
})

const available = computed(() => availability(props.board, props.device, start.value, end.value))

const enough = computed(() => available.value.free >= quantity.value)

const reason = computed(() => {
  const d = props.device
  if (!d) return '未找到该仪器，请返回重新选择'
  if (d.state !== 'online') return `该仪器目前处于「${states[d.state]}」状态，暂不可预约`
  if (props.board.user.admin) return '管理员账号用于查看排期与管理设备，预约请使用个人账号。'
  if (props.board.day < props.board.today || available.value.past)
    return '所选时段已开始或已过期，请选择未来的整点时段'
  if (available.value.mine) return '你在该时段已有该仪器的预约，请调整起止时间'
  if (props.board.user.blocked)
    return '账号当前处于停权期，暂无法提交新预约，可在「我的预约」查看说明'
  if (d.day_level < d.level)
    return `预约该仪器需持有预约当日有效的 L${d.level} 或更高级${d.specialized ? '专项' : ''}操作证`
  return ''
})

function pickCell(cell) {
  if (cell.past) return
  if (cell.mine) {
    emit('records')
    return
  }
  start.value = cell.h
  if (end.value <= cell.h) end.value = cell.h + 1
}

function submitBooking() {
  if (reason.value || !purpose.value) return
  emit('book', {
    equipment: props.device.id,
    date: props.board.day,
    start: start.value,
    end: end.value,
    quantity: quantity.value,
    purpose: purpose.value,
    queue: !enough.value,
  })
}
</script>
<template>
  <button class="plain breadcrumb" @click="emit('back')"><ArrowLeft />返回仪器预约</button>

  <section v-if="device" class="detail-card">
    <div>
      <div class="inline">
        <h1>{{ device.name }}</h1>
        <span class="badge" :class="device.state">{{ states[device.state] }}</span>
        <span class="badge">L{{ device.level }} {{ device.specialized ? '专项' : '' }}操作证</span>
      </div>
      <div class="detail-meta">
        <span class="pill">{{ device.room }}</span>
        <span class="pill">{{ device.model }}</span>
        <span class="pill units">共 {{ device.quantity }} 台</span>
        <span class="pill" v-if="device.remaining != null"
          >本院所选日期剩余 {{ device.remaining }} 机时</span
        >
        <span class="pill">{{ device.category }}</span>
      </div>
      <p class="detail-specs">{{ device.specs }}</p>
    </div>
    <div class="meter-box">
      <small>{{ board.day }} 可约空闲率</small>
      <strong>{{ device.state === 'online' ? summary.rate + '%' : '—' }}</strong>
      <div class="meter-track" aria-hidden="true">
        <div
          class="meter-fill"
          :style="{ width: (device.state === 'online' ? summary.rate : 0) + '%' }"
        ></div>
      </div>
      <small v-if="device.state === 'online'"
        >剩余 {{ summary.freeHours }} / {{ summary.totalHours }} 机时</small
      >
      <small v-else>当前暂不开放排期</small>
    </div>
  </section>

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

  <section v-if="device" class="machine-section">
    <div class="between legend">
      <h2>分机号排期 · {{ board.day.slice(5).replace('-', '/') }} {{ weekday(board.day) }}</h2>
      <div class="inline keys">
        <span><Plus />空闲</span><span><Minus />已被占用</span><span><Check />我的预约</span>
      </div>
    </div>

    <div v-if="device.state !== 'online'" class="empty">
      <Wrench />该仪器目前处于「{{ states[device.state] }}」状态，暂无法查看或预约时段。
    </div>
    <template v-else>
      <div class="gridrow head" aria-hidden="true">
        <strong>机号 / 共 {{ device.quantity }} 台</strong>
        <div class="rail">
          <span v-for="h in hours" :key="h">{{ time(h) }}</span>
        </div>
      </div>
      <div v-for="row in unitRows" :key="row.unit" class="gridrow">
        <div class="unit-label">
          <span>{{ row.unit }} 号机</span>
          <small>空闲 {{ row.freeCount }}h</small>
        </div>
        <div class="rail" role="group" :aria-label="row.unit + ' 号机排期'">
          <button
            v-for="c in row.cells"
            :key="c.h"
            class="cell"
            :class="{
              full: c.taken,
              mine: c.mine,
              past: c.past,
              picked: !c.past && !c.mine && c.h >= start && c.h < end,
            }"
            :disabled="c.past"
            :title="c.label"
            :aria-label="c.label"
            @click="pickCell(c)"
          >
            <span class="mobile-time">{{ time(c.h) }}</span>
            <X v-if="c.past" /><Check v-else-if="c.mine" /><Wrench
              v-else-if="c.maintenance"
            /><Minus v-else-if="c.taken" /><Plus v-else />
          </button>
        </div>
      </div>
      <p class="note">点击任意时段格即可快速定位开始时间，高亮框表示当前选中的预约区间。</p>
    </template>
  </section>

  <section v-if="device && device.state === 'online'" class="booking-panel">
    <h2>提交预约 · {{ board.day }}（{{ end - start }} 小时）</h2>
    <form @submit.prevent="submitBooking">
      <div :class="device.quantity > 1 ? 'triple' : 'pair'">
        <label
          >开始时间<select v-model="start" @change="end = Math.max(end, start + 1)">
            <option v-for="h in hours" :value="h" :key="h">{{ time(h) }}</option>
          </select></label
        >
        <label
          >结束时间<select v-model="end">
            <option v-for="h in hours.filter((h) => h >= start)" :value="h + 1" :key="h">
              {{ time(h + 1) }}
            </option>
          </select></label
        >
        <label v-if="device.quantity > 1"
          >需要台数<select v-model.number="quantity">
            <option v-for="n in device.quantity" :value="n" :key="n">{{ n }} 台</option>
          </select></label
        >
      </div>

      <div v-if="!board.user.admin" class="inline">
        <button type="button" :disabled="finding" @click="findSlots">查找同日其他空档</button>
        <button
          v-for="o in options"
          type="button"
          :key="o.start_hour"
          @click="chooseSlot(o)"
        >
          {{ time(o.start_hour) }} – {{ time(o.end_hour) }} · {{ formatUnits(o.units) }}
        </button>
        <small v-if="options?.length === 0">当日没有满足台数、时长和准入条件的其他空档。</small>
        <small v-if="message">{{ message }}</small>
      </div>
      <div v-if="reason" class="error">{{ reason }}</div>
      <template v-else>
        <div class="availability-bar" :class="{ warn: !enough }" aria-live="polite">
          <template v-if="enough">
            <strong>全程可用 {{ available.free }} / {{ device.quantity }} 台</strong>
            <span>预计分配：{{ formatUnits(available.freeUnits.slice(0, quantity)) }}</span>
          </template>
          <template v-else>
            <strong>当前时段仅有 {{ available.free }} / {{ device.quantity }} 台全程空闲</strong>
            <span>提交后将整单加入候补（{{ quantity }} 台），空位凑齐后自动为您确认。</span>
          </template>
        </div>
        <label
          >实验用途<textarea
            v-model.trim="purpose"
            placeholder="请简述本次实验内容或样品类型"
            required
            maxlength="200"
          ></textarea>
        </label>
        <div v-if="error" class="error" role="alert">{{ error }}</div>
        <div class="inline">
          <button class="primary" :disabled="busy || !purpose">
            {{ enough ? `确认预约（${quantity} 台）` : `加入候补（${quantity} 台）` }}<ArrowRight />
          </button>
        </div>
      </template>

      <div v-if="reason && device.day_level < device.level && !board.user.admin" class="inline">
        <button type="button" class="primary" @click="emit('profile')">
          前往个人资料申请操作证
        </button>
      </div>
    </form>
  </section>
</template>
