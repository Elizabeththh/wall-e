<script setup>
import { computed, ref } from 'vue'
import { api, stamp, states } from './common'

const props = defineProps({ booking: { type: Object, required: true } })
const queue = computed(() => props.booking.waitlist)
const hours = computed(() => (props.booking.end - props.booking.start) * props.booking.quantity)
const events = ref([])
const loading = ref(false)
const error = ref('')

async function loadHistory(event) {
  if (!event.target.open || events.value.length || loading.value) return
  loading.value = true
  error.value = ''
  try {
    events.value = await api('/bookings/' + props.booking.id + '/history')
  } catch {
    error.value = '暂时无法读取进度，请收起后重试。'
  } finally {
    loading.value = false
  }
}

function describe(event) {
  if (event.baseline) return '迁移时状态 · ' + states[event.state]
  if (event.state === 'waiting') return '加入候补'
  if (event.previous_state === 'waiting' && event.state === 'confirmed') return '候补转正'
  if (event.previous_state === 'waiting' && event.state === 'cancelled') return '退出候补'
  return states[event.state]
}
</script>

<template>
  <div v-if="queue" class="queue-info">
    <div class="counts">
      <b>全程空闲 {{ queue.available }} 台，申请 {{ booking.quantity }} 台</b>
      <span>前方有 {{ queue.earlier }} 笔时段重叠的候补</span>
    </div>
    <p v-if="!queue.eligible">当前未通过院系、资质或停权检查，递补时将重新核验。</p>
    <p v-else-if="queue.remaining != null && queue.remaining < hours">
      本单需 {{ hours }} 机时，申请院系当天仅剩 {{ queue.remaining }} 机时，暂无法转正。
    </p>
    <p v-else>按申请顺序检查，整单满足条件后自动转正。</p>
  </div>
  <details class="progress" @toggle="loadHistory">
    <summary>查看预约历程</summary>
    <p v-if="loading" role="status">正在读取…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <ol v-else>
      <li v-for="(event, i) in events" :key="i">
        <time :datetime="event.recorded_at">{{ stamp(event.recorded_at) }}</time>
        <span>{{ describe(event) }}</span>
      </li>
    </ol>
    <p v-if="booking.status === 'expired'">开始时间已过，候补自动过期。</p>
  </details>
</template>

<style scoped>
.queue-info,
.progress {
  font-size: 13px;
  color: var(--ink-muted);
}
.queue-info {
  background: var(--amber-soft);
  color: var(--amber-ink);
  padding: 9px 12px;
  border-radius: 8px;
}
.counts,
li {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 16px;
}
.counts {
  margin-bottom: 3px;
}
summary {
  width: fit-content;
  padding: 3px 0;
}
summary:hover,
.progress[open] summary {
  color: var(--ink);
}
ol {
  list-style: none;
  margin: 4px 0;
  padding: 0;
}
li {
  position: relative;
  padding: 3px 0 3px 17px;
}
li::before {
  content: '';
  position: absolute;
  left: 1px;
  top: 10px;
  width: 6px;
  height: 6px;
  background: var(--ink-subtle);
  border-radius: 50%;
}
li:last-child::before {
  background: var(--brand-accent);
}
li span {
  color: var(--ink);
  font-weight: 550;
}
</style>
