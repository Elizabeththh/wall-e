<script setup>
import { ChartColumn, CalendarRange, History, RefreshCw } from '@lucide/vue'
import { stamp, states } from './common'
defineProps({ departments: Array, events: Array, monthly: Array })
defineEmits(['refresh-month'])
const names = {
  quota_days: '机时配额',
  users: '账号',
  user_avatars: '用户头像',
  bookings: '预约',
  applications: '资质',
  equipment: '仪器',
  equipment_access: '院系授权',
  maintenance_windows: '维护',
  violations: '违规',
  attendance: '签到',
}
const operations = { INSERT: '新增', UPDATE: '更新', DELETE: '删除' }
function describe(data) {
  if (!data) return '—'
  return (
    Object.entries(data)
      .filter(([, v]) => v != null)
      .map(([key, v]) => key + ' = ' + (states[v] || v))
      .join(' · ') || '—'
  )
}
</script>
<template>
  <section class="panel activity capacity">
    <details>
      <summary><ChartColumn />院系预约与签到 · 近 30 天</summary>
      <p>按用户当前院系统计已开始的正式预约。签到率只计算已签到与超时未签到的预约。</p>
      <table>
        <thead>
          <tr>
            <th>院系</th>
            <th>预约</th>
            <th>机时</th>
            <th>签到</th>
            <th>漏签</th>
            <th>签到率</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="d in departments" :key="d.id">
            <td>{{ d.name }}</td>
            <td>{{ d.bookings }}</td>
            <td>{{ d.hours }}</td>
            <td>{{ d.present }}</td>
            <td>{{ d.missed }}</td>
            <td>{{ d.attendance_rate === null ? '—' : d.attendance_rate + '%' }}</td>
          </tr>
        </tbody>
      </table>
    </details>
    <details>
      <summary><CalendarRange />院系机时月报 · 近 12 个月</summary>
      <p>按申请时院系统计截至昨日的正式预约机时，计算同月同院系内各仪器组的排名和占比。</p>
      <p v-if="monthly.length">
        统计至 {{ monthly[0].through_day }} · 刷新于 {{ stamp(monthly[0].refreshed_at) }}
      </p>
      <p v-else>暂无已汇总的历史记录。</p>
      <button @click="$emit('refresh-month')"><RefreshCw />刷新月报</button>
      <table v-if="monthly.length">
        <thead>
          <tr>
            <th>月份与院系</th>
            <th>仪器</th>
            <th>机时</th>
            <th>占比</th>
            <th>排名</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in monthly" :key="r.period + r.department + '-' + r.equipment_id">
            <td>{{ r.period }} · {{ r.department }}</td>
            <td>{{ r.device }} #{{ r.equipment_id }}</td>
            <td>{{ r.hours }}</td>
            <td>{{ r.percent }}%</td>
            <td>{{ r.position }}</td>
          </tr>
        </tbody>
      </table>
    </details>
    <details>
      <summary><History />操作审计 · 最近 50 条</summary>
      <p v-if="!events.length">暂无操作记录</p>
      <details v-for="e in events" :key="e.id">
        <summary>
          {{ stamp(e.happened_at) }} · {{ e.account || '未标注账号' }} · {{ operations[e.operation]
          }}{{ names[e.entity] }} #{{ e.object_id }} · 事务 {{ e.transaction_id }}
        </summary>
        <p>变更前　{{ describe(e.before_data) }}</p>
        <p>变更后　{{ describe(e.after_data) }}</p>
      </details>
    </details>
  </section>
</template>
<style scoped>
.activity {
  padding: 0 18px;
  margin-bottom: 18px;
}
.activity details {
  padding: 14px 0;
}
.activity details + details {
  border-top: var(--rule);
}
.activity details details {
  color: var(--ink-muted);
  padding: 9px 0;
}
.activity p {
  line-height: 1.65;
}
</style>
