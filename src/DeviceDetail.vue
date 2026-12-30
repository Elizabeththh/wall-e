<script setup>
import { computed, ref, watch, nextTick } from 'vue'
import {
  ArrowLeft,
  ArrowRight,
  CalendarSearch,
  CalendarRange,
  Info,
  Minus,
  Check,
  X,
  Wrench,
} from '@lucide/vue'
import SlotPlanner from './SlotPlanner.vue'
import WeekPicker from './WeekPicker.vue'
import TimeFields from './TimeFields.vue'
import {
  api,
  bookingIssue,
  states,
  time,
  hours,
  availability,
  moveFocus,
  formatUnits,
} from './common'

const props = defineProps({
  board: Object,
  device: Object,
  busy: Boolean,
  error: String,
})
const emit = defineEmits(['back', 'date', 'book', 'records', 'profile', 'plan'])

const panel = ref()
const planner = ref(false)
const plannerToggle = ref()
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

watch([() => props.device?.id, () => props.board?.day], () => pickDefaultStart(), {
  immediate: true,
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
      return {
        h,
        past,
        mine,
        bookingId: slot?.booking_id,
        taken,
        maintenance: slot?.maintenance,
        free: !past && !slot,
        label,
      }
    })
    return { unit, freeCount, cells }
  })
})

const summary = computed(() => {
  const d = props.device
  if (!d) return { freeHours: 0, totalHours: 0, rate: 0 }
  const totalHours = unitRows.value.reduce(
    (sum, r) => sum + r.cells.filter((c) => !c.past && !c.maintenance).length,
    0,
  )
  const freeHours = unitRows.value.reduce((sum, r) => sum + r.freeCount, 0)
  const rate = totalHours ? Math.round((freeHours / totalHours) * 100) : 0
  return { freeHours, totalHours, rate }
})

const available = computed(() => availability(props.board, props.device, start.value, end.value))

const enough = computed(() => available.value.free >= quantity.value)

const reason = computed(() =>
  bookingIssue(props.board, props.device, available.value, start.value, end.value, quantity.value),
)

function pickCell(cell) {
  if (cell.past) return
  if (cell.mine) {
    emit('records', cell.bookingId)
    return
  }
  if (props.board.user.admin) return
  end.value = Math.min(22, cell.h + end.value - start.value)
  start.value = cell.h
  panel.value?.scrollIntoView({ block: 'nearest' })
}

function usePlan(slot) {
  if (props.busy || slot.status !== 'open') return
  const duration = end.value - start.value
  const qty = quantity.value
  // Re-read the selected day before offering an actual reservation.
  emit('plan', slot.day, () => {
    start.value = slot.start_hour
    end.value = slot.start_hour + duration
    quantity.value = qty
    planner.value = false
    options.value = null
    nextTick(() => {
      plannerToggle.value?.focus({ preventScroll: true })
      panel.value?.scrollIntoView({ block: 'nearest' })
    })
  })
}
function submitBooking() {
  if (props.busy || reason.value || !purpose.value || finding.value) return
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
      <strong>{{
        device.state === 'online' && summary.totalHours ? summary.rate + '%' : '—'
      }}</strong>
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

  <section v-if="device" class="machine-section">
    <WeekPicker :board="board" @date="emit('date', $event)" />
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
        <div class="rail" @keydown="moveFocus" role="group" :aria-label="row.unit + ' 号机排期'">
          <button
            v-for="c in row.cells"
            :key="c.h"
            class="cell"
            :class="{
              available: c.free,
              full: c.taken,
              service: c.maintenance,
              mine: c.mine,
              past: c.past,
              picked: !board.user.admin && !c.past && !c.mine && c.h >= start && c.h < end,
            }"
            :disabled="c.past || board.user.admin"
            :tabindex="c.h === row.cells.find((item) => !item.past)?.h ? 0 : -1"
            :title="c.label"
            :aria-label="c.label"
            @click="pickCell(c)"
          >
            <span class="mobile-time">{{ time(c.h) }}</span>
            <X v-if="c.past" /><Check v-else-if="c.mine" /><Wrench
              v-else-if="c.maintenance"
            /><Minus v-else-if="c.taken" />
          </button>
        </div>
      </div>
      <p v-if="!board.user.admin" class="note">
        <Info />选择时段设置开始时间，机号由系统按全程空闲情况分配。
      </p>
    </template>
  </section>

  <div v-if="error" class="error" role="alert">{{ error }}</div>
  <section
    ref="panel"
    v-if="!board.user.admin && device && device.state === 'online'"
    class="booking-panel"
  >
    <h2>提交预约 · {{ board.day }}（{{ end - start }} 小时）</h2>
    <form @submit.prevent="submitBooking" :inert="busy && planner">
      <TimeFields
        :device="device"
        v-model:start="start"
        v-model:end="end"
        v-model:quantity="quantity"
      />
      <div class="inline options">
        <button type="button" :disabled="finding" @click="findSlots">
          <CalendarSearch />{{ finding ? '查找中…' : '查找同日其他空档' }}
        </button>
        <button
          type="button"
          class="planner-toggle"
          :aria-expanded="planner"
          ref="plannerToggle"
          @click="planner = !planner"
          :disabled="busy || finding"
        >
          <CalendarRange />{{ planner ? '收起空档图' : '查看 14 天空档' }}
        </button>
        <button v-for="o in options" type="button" :key="o.start_hour" @click="chooseSlot(o)">
          {{ time(o.start_hour) }} – {{ time(o.end_hour) }} · {{ formatUnits(o.units) }}
        </button>
        <small v-if="options?.length === 0">当日没有满足台数、时长和准入条件的其他空档。</small>
        <small v-if="message">{{ message }}</small>
      </div>
      <SlotPlanner
        v-if="planner"
        :board="board"
        :device="device"
        :quantity="quantity"
        :start="start"
        :duration="end - start"
        :busy="busy"
        @choose="usePlan"
      />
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

        <div class="inline">
          <button class="primary" :disabled="busy || finding || !purpose">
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
