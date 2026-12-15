<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import {
  CalendarDays,
  ClipboardList,
  ShieldCheck,
  Settings2,
  LogOut,
  UserRound,
  X,
  RefreshCw,
  CircleCheck,
  TriangleAlert,
} from 'lucide-vue-next'
import Board from './Board.vue'
import Records from './Records.vue'
import ActionFields from './ActionFields.vue'
import { api, time, hours, states } from './common'
const board = ref(null),
  user = computed(() => board.value?.user),
  records = ref(null)
const page = ref('board'),
  busy = ref(false),
  notice = ref(''),
  error = ref('')
const modal = ref(''),
  form = ref({}),
  selected = ref(null),
  dialog = ref()
const nav = computed(() => [
  ['board', '设备预约', CalendarDays],
  ['bookings', user.value?.admin ? '预约管理' : '我的预约', ClipboardList],
  ['applications', user.value?.admin ? '资质审核' : '资质中心', ShieldCheck],
  ...(user.value?.admin ? [['equipment', '设备管理', Settings2]] : []),
])
let timer,
  toast,
  version = 0
function say(message) {
  notice.value = message
  clearTimeout(toast)
  toast = setTimeout(() => (notice.value = ''), 3400)
}
async function refresh(day = board.value?.day) {
  const seq = ++version
  const data = await api('/board' + (day ? '?date=' + day : '')).catch((err) => {
    if (day && err.status === 400) return api('/board')
    throw err
  })
  if (seq !== version) return
  board.value = data
  if (!data.user) {
    page.value = 'board'
    records.value = null
  } else if (page.value !== 'board') {
    const history = await api('/records')
    if (seq === version) records.value = history
  }
}
async function run(task) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await task()
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
onMounted(() => {
  run(() => refresh())
  timer = setInterval(() => {
    if (!busy.value && !modal.value && !document.hidden && !error.value) run(() => refresh())
  }, 60000)
})
onUnmounted(() => {
  clearInterval(timer)
  clearTimeout(toast)
})
function open(type, data = {}) {
  error.value = ''
  form.value = { ...data }
  modal.value = type
  dialog.value.showModal()
}
function close() {
  dialog.value.close()
  modal.value = ''
  error.value = ''
}
let pending
function login(action) {
  pending = action
  open('登录', { account: 'student', password: '' })
}
function go(to) {
  if (busy.value) return
  if (!user.value && to !== 'board') return login(() => go(to))
  page.value = to
  records.value = null
  run(() => refresh())
}
async function submit() {
  const type = modal.value
  const data = form.value
  await run(async () => {
    if (type === '登录') {
      await api('/login', data)
      close()
      await refresh()
      say('欢迎，' + user.value.name)
      return
    }
    if (data.path) {
      await api(data.path, data.values)
      close()
      say(type + '成功')
      await refresh()
      return
    }
    const result = await api('/bookings', { ...data, queue: conflict.value }).catch(async (err) => {
      if (err.status === 409 || err.status === 401) {
        await refresh(data.date)
        selected.value =
          board.value.equipment.find((e) => e.id === data.equipment) || selected.value
      }
      throw err
    })
    close()
    say(
      result.state === 'waiting'
        ? '已加入候补，空位释放后将自动递补'
        : '预约成功，可在「我的预约」查看',
    )
    await refresh(data.date)
  })
  if (!modal.value && type === '登录' && user.value) pending?.()
}
function select(e, h, end) {
  selected.value = e
  const day = board.value.day
  const first = day === board.value.today ? Math.max(8, board.value.hour + 1) : 8
  const start = h ?? Math.min(first, 21)
  open('预约设备', { equipment: e.id, date: day, start, end: end ?? start + 1, purpose: '' })
}
const slots = computed(
  () =>
    board.value?.slots.filter(
      (s) =>
        s.equipment_id === selected.value?.id &&
        s.start < form.value.end &&
        s.end > form.value.start,
    ) || [],
)
const conflict = computed(() => slots.value.length > 0)
const reason = computed(() => {
  const e = selected.value
  if (e.state !== 'online') return '设备' + states[e.state] + '，暂不可预约'
  if (form.value.date < board.value.today) return '预约日期已过，请重新选择'
  if (form.value.date === board.value.today && form.value.start <= board.value.hour)
    return '该时段已开始，请选择未来的时段'
  if (slots.value.some((s) => s.mine)) return '该时段与您的预约重叠'
  if (user.value?.blocked) return '当前账号处于停权期，请查看违规记录'
  if (user.value && user.value.level < e.level) return '需要 L' + e.level + ' 或更高级操作证'
  return ''
})
function continueLogin() {
  const copy = form.value
  close()
  login(() => open('预约设备', copy))
}
</script>
<template>
  <header>
    <div class="wrap top">
      <button class="brand" @click="go('board')"><img src="/logo.svg" alt="" />WALL·E</button>
      <nav>
        <button
          v-for="[key, label, icon] in nav"
          :key="key"
          :class="{ active: page === key }"
          @click="go(key)"
        >
          <component :is="icon" />{{ label }}
        </button>
      </nav>
      <div class="inline account">
        <template v-if="user"
          ><b>{{ user.name.slice(0, 1) }}</b
          >{{ user.name }}
          <button
            aria-label="退出登录"
            class="plain"
            @click="
              run(async () => {
                await api('/logout', {})
                await refresh()
                say('已退出登录')
              })
            "
          >
            <LogOut /></button
        ></template>
        <button v-else class="primary" @click="login()"><UserRound />登录</button>
      </div>
    </div>
  </header>
  <main class="wrap" :aria-busy="busy">
    <div v-if="error && !modal" class="error">
      <TriangleAlert />{{ error }}<button @click="run(() => refresh())"><RefreshCw />重试</button>
    </div>
    <template v-if="board">
      <Board
        v-if="page === 'board'"
        :board="board"
        @select="select"
        @date="(day) => run(() => refresh(day))"
      />
      <Records
        v-else-if="records"
        :key="page"
        :page="page"
        :board="board"
        :records="records"
        :title="nav.find((n) => n[0] === page)?.[1]"
        @open="open"
        @refresh="run(() => refresh())"
      />
      <footer>WALL·E 精密设备预约系统 <span>北京时间 · 每日 08:00 – 22:00</span></footer>
    </template>
    <div class="empty" v-else-if="!error">正在加载日程…</div>
  </main>
  <dialog ref="dialog" @cancel.prevent="close" @click.self="close">
    <form @submit.prevent="submit">
      <div class="between">
        <h2>{{ modal }}</h2>
        <button type="button" class="plain" aria-label="关闭" @click="close"><X /></button>
      </div>
      <template v-if="modal === '登录'">
        <label>账号<input v-model="form.account" autocomplete="username" required /></label>
        <label
          >密码<input
            v-model="form.password"
            type="password"
            autocomplete="current-password"
            required
        /></label>
        <div class="hint">演示账号 · 学生 student / 管理员 admin<br />演示密码 · Wall-e2026</div>
        <button class="primary" :disabled="busy">登录</button>
      </template>
      <template v-if="modal === '预约设备'">
        <div class="hint">
          <h3>{{ selected.name }} · L{{ selected.level }}</h3>
          {{ selected.model }}　{{ selected.room }}<br />{{ selected.specs }}
        </div>
        <strong>{{ form.date }} · 北京时间</strong>
        <div class="pair">
          <label
            >开始时间<select
              v-model="form.start"
              @change="form.end = Math.max(form.end, form.start + 1)"
            >
              <option v-for="h in hours" :value="h" :key="h">{{ time(h) }}</option>
            </select></label
          >
          <label
            >结束时间<select v-model="form.end">
              <option v-for="h in hours.filter((h) => h >= form.start)" :value="h + 1" :key="h">
                {{ time(h + 1) }}
              </option>
            </select></label
          >
        </div>
        <div v-if="reason" class="error">{{ reason }}</div>
        <div v-else-if="conflict" class="hint">
          该时段已占用。加入候补后，空位释放时将按顺序自动递补。
        </div>
        <template v-if="user">
          <label v-if="!reason"
            >实验用途<textarea
              v-model="form.purpose"
              placeholder="简述实验内容或样品类型"
              required
              maxlength="200"
            ></textarea>
          </label>
          <button
            type="button"
            v-if="reason && user.level < selected.level && !user.admin"
            class="primary"
            @click="
              () => {
                close()
                go('applications')
              }
            "
          >
            申请操作证
          </button>
          <button v-else class="primary" :disabled="busy || !!reason">
            {{ conflict ? '加入候补' : '确认预约' }}
          </button>
        </template>
        <button type="button" v-else class="primary" :disabled="!!reason" @click="continueLogin">
          登录后{{ conflict ? '候补' : '预约' }}
        </button>
      </template>
      <template v-if="form.path && modal">
        <ActionFields :type="modal" :form="form" />
        <button class="primary" :disabled="busy">确认提交</button>
      </template>
      <div v-if="error" class="error" role="alert">{{ error }}</div>
    </form>
  </dialog>
  <div v-if="notice" class="toast" role="status"><CircleCheck />{{ notice }}</div>
</template>
