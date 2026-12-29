<script setup>
import { hours, time } from './common'
defineProps({ device: Object })
const start = defineModel('start')
const end = defineModel('end')
const quantity = defineModel('quantity')
function changeStart(event) {
  const value = Number(event.target.value)
  end.value = Math.min(22, value + end.value - start.value)
  start.value = value
}
</script>
<template>
  <div :class="device.quantity > 1 ? 'triple' : 'pair'">
    <label
      >开始时间<select :value="start" @change="changeStart">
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
</template>
