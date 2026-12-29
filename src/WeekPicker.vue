<script setup>
import { computed } from 'vue'
import { CalendarDays, ChevronLeft, ChevronRight } from '@lucide/vue'
import { shift, weekday } from './common'
const props = defineProps({ board: Object })
const emit = defineEmits(['date'])
const nextWeek = computed(() => props.board.day >= shift(props.board.today, 7))
const days = computed(() => {
  const { today } = props.board
  return Array.from({ length: 7 }, (_, i) => {
    const date = shift(today, i + (nextWeek.value ? 7 : 0))
    return {
      date,
      label: date === today ? '今天' : date === shift(today, 1) ? '明天' : weekday(date),
    }
  })
})
</script>
<template>
  <div class="between date-row">
    <div class="inline">
      <h2 class="inline" aria-live="polite">
        <CalendarDays />{{ board.day.slice(0, 4) }} 年 {{ Number(board.day.slice(5, 7)) }} 月
        {{ Number(board.day.slice(8)) }} 日
      </h2>
      <button v-if="board.today !== board.day" class="today" @click="emit('date', board.today)">
        今天
      </button>
    </div>
    <div class="inline keys">
      <span class="free-key">{{ board.user.admin ? '空闲' : '可预约' }}</span>
      <span class="full-key">{{ board.user.admin ? '已占用' : '已满可候补' }}</span>
      <span v-if="!board.user.admin" class="mine-key">我的预约</span>
      <span class="service-key">维护中</span>
    </div>
  </div>
  <div class="week" role="group" aria-label="选择预约日期">
    <button
      class="plain"
      aria-label="前七天"
      title="前七天"
      :disabled="!nextWeek"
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
      class="plain"
      aria-label="后七天"
      title="后七天"
      :disabled="nextWeek"
      @click="emit('date', shift(board.day, 7))"
    >
      <ChevronRight />
    </button>
  </div>
</template>
