<script setup>
import { computed } from 'vue'
import { ChevronLeft, ChevronRight, CalendarDays } from '@lucide/vue'
import { shift, weekday, moveFocus } from './common'
const props = defineProps({ board: Object })
const emit = defineEmits(['date'])
const nextWeek = computed(() => props.board.day >= shift(props.board.today, 7))
const month = (date) => Number(date.slice(5, 7))
const dayNumber = (date) => date.slice(8)
const days = computed(() => {
  const { today } = props.board
  return Array.from({ length: 7 }, (_, i) => {
    const date = shift(today, i + (nextWeek.value ? 7 : 0))
    return {
      date,
      boundary: (i === 0 || dayNumber(date) === '01') && month(date) !== month(props.board.day),
      label: date === today ? '今天' : date === shift(today, 1) ? '明天' : weekday(date),
    }
  })
})
</script>
<template>
  <div class="date-strip">
    <svg class="contour" aria-hidden="true" viewBox="0 0 400 140" preserveAspectRatio="none">
      <path
        v-for="n in 24"
        :key="n"
        :d="`M -10 ${n * 5 + 64} C 75 ${n * 10 - 130} 155 ${n * 3 + 170} 345 ${n * 7 - 88}`"
      />
    </svg>
    <div class="month">
      <h2>
        <small>{{ board.day.slice(0, 4) }} 年</small>{{ month(board.day) }} 月
      </h2>
      <button
        class="today"
        :disabled="board.today === board.day"
        @click="emit('date', board.today)"
      >
        今天
      </button>
    </div>
    <div class="paging">
      <button
        aria-label="前七天"
        title="前七天"
        :disabled="!nextWeek"
        @click="emit('date', shift(board.day, -7))"
      >
        <ChevronLeft />
      </button>
      <button
        aria-label="后七天"
        title="后七天"
        :disabled="nextWeek"
        @click="emit('date', shift(board.day, 7))"
      >
        <ChevronRight />
      </button>
    </div>
    <div class="week" @keydown="moveFocus" role="group" aria-label="选择预约日期">
      <button
        v-for="d in days"
        :key="d.date"
        :tabindex="board.day === d.date ? 0 : -1"
        :title="d.date + ' ' + weekday(d.date)"
        :aria-label="d.date"
        :aria-pressed="board.day === d.date"
        @click="emit('date', d.date)"
      >
        <span v-if="d.boundary" class="boundary">{{ month(d.date) }} 月</span>
        <span v-else>{{ d.label }}</span>
        <strong>{{ dayNumber(d.date) }}</strong>
      </button>
    </div>
  </div>
  <div class="between date-row">
    <h3 aria-live="polite">
      <CalendarDays />{{ month(board.day) }} 月 {{ Number(dayNumber(board.day)) }} 日 ·
      {{ weekday(board.day) }}
    </h3>
    <div class="inline keys">
      <span class="free-key">{{ board.user.admin ? '空闲' : '可预约' }}</span>
      <span class="full-key">{{ board.user.admin ? '已占用' : '已满可候补' }}</span>
      <span v-if="!board.user.admin" class="mine-key">我的预约</span>
      <span v-if="!board.user.admin && board.waiting?.length">时钟表示我的候补</span>
      <span class="service-key">维护中</span>
    </div>
  </div>
</template>
<style scoped>
.date-strip {
  display: grid;
  grid-template-columns: clamp(185px, 19vw, 260px) 1fr auto;
  align-items: center;
  gap: 22px;
  background: linear-gradient(105deg, #39332b, #202022 32%, #29292c);
  color: #fff;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border-radius: 17px 17px 0 0;
  margin: -1px calc(-1px - var(--calendar-pad)) 0;
  padding: 18px var(--calendar-pad);
}
.contour {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  width: 38%;
  z-index: -1;
  fill: none;
  stroke: #ffca62;
  opacity: 0.23;
  stroke-width: 0.8;
  mask-image: linear-gradient(90deg, black, transparent);
}
.month,
.paging,
.date-row h3 {
  display: flex;
  align-items: center;
  gap: 16px;
}
.month {
  justify-content: space-between;
  padding: 0 24px 0 6px;
  border-right: 1px solid #ffffff26;
}
.month h2 {
  font-size: 30px;
  font-weight: 650;
  line-height: 1.2;
  white-space: nowrap;
}
.month h2 small {
  display: block;
  color: #ffda8a;
  letter-spacing: 0.08em;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 5px;
}
.paging {
  order: 3;
  gap: 8px;
}
.date-strip button {
  background: transparent;
  border: 0;
  padding: 0;
}
.paging button,
.date-strip button.today {
  border: 1px solid #ffffff35;
  color: #f5f5f3;
  min-height: 36px;
  width: 36px;
  border-radius: 50%;
}
.date-strip button.today {
  border-radius: 18px;
  width: 58px;
  font-size: 13px;
}
.date-strip button:disabled {
  opacity: 0.36;
}
.date-strip button:enabled:hover {
  background: #ffffff1c;
  border-color: #ffffff66;
}
.date-strip button:focus-visible {
  outline-color: #ffce70;
}
.week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
}
.week button {
  justify-self: center;
  position: relative;
  width: min(100%, 70px);
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 78px;
  border-radius: 17px;
  line-height: 1.1;
}
.week button span {
  font-size: 13px;
  color: #c6c6c9;
  font-weight: 450;
}
.week button strong {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.04em;
}
.week button .boundary {
  color: #ffcf66;
  font-weight: 650;
}
.week button[aria-pressed='true'],
.date-strip .week button[aria-pressed='true']:enabled:hover {
  background: linear-gradient(160deg, #ffdb79, var(--brand-accent) 74%);
  color: var(--on-accent);
  box-shadow:
    inset 0 1px 0 #ffffff85,
    0 4px 14px #0003;
}
.week button[aria-pressed='true'] span {
  color: inherit;
  font-weight: 650;
}
.date-row h3 {
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
}
@media (max-width: 880px) {
  .date-strip {
    grid-template-columns: 1fr auto;
    gap: 12px;
    padding-top: 14px;
  }
  .month {
    border: 0;
    justify-content: flex-start;
    padding: 0;
    gap: 12px;
  }
  .month h2 {
    font-size: 21px;
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  .month h2 small {
    font-size: 13px;
    letter-spacing: 0;
    margin: 0;
  }
  .paging {
    order: 0;
  }
  .week {
    grid-column: 1/-1;
    gap: 4px;
  }
  .week button {
    min-height: 64px;
    border-radius: 13px;
  }
  .week button strong {
    font-size: 20px;
  }
  .week button span {
    font-size: 12px;
  }
  .contour {
    width: 75%;
  }
}
@media (max-width: 600px) {
  .date-row h3 {
    position: absolute;
    clip-path: inset(50%);
    width: 1px;
    height: 1px;
    overflow: hidden;
  }
  .week button {
    min-height: 58px;
  }
  .week button strong {
    font-size: 18px;
  }
  .month {
    gap: 7px;
  }
  .month h2 {
    font-size: 18px;
  }
  .date-strip button.today {
    width: 46px;
    min-height: 30px;
    font-size: 12px;
  }
}
</style>
