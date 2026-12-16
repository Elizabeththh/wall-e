<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { LogOut, UserRound, X, RefreshCw, Check, ArrowRight, Clock3 } from '@lucide/vue'
import Login from './Login.vue'
import Board from './Board.vue'
import Records from './Records.vue'
import ActionFields from './ActionFields.vue'
import { api, time, hours, states, availability } from './common'
const board = ref(null),
  user = computed(() => board.value?.user),
  records = ref(null)
const page = ref('board'),
  busy = ref(false),
  notice = ref(''),
  error = ref('')
const modal = ref(''),
  form = ref({}),
  dialog = ref(),
  main = ref()
const nav = computed(() =>
  user.value?.admin
    ? {
        board: '仪器预约',
        bookings: '预约管理',
        equipment: '仪器管理',
        users: '用户管理',
        applications: '资质审核',
      }
    : { board: '仪器预约', bookings: '我的预约' },
)
let timer, toast
function say(message) {
  notice.value = message
  clearTimeout(toast)
  toast = setTimeout(() => (notice.value = ''), 3200)
}
function close() {
  dialog.value?.close()
  modal.value = ''
  form.value = {}
  error.value = ''
}
function reset() {
  close()
  page.value = 'board'
  records.value = null
  notice.value = ''
}
async function refresh(day = board.value?.day) {
  const data = await api('/board' + (day ? '?date=' + day : '')).catch((err) => {
    if (day && err.status === 400) return api('/board')
    throw err
  })
  if (!data.user || user.value?.id !== data.user.id) reset()
  board.value = data
  if (!data.user || page.value === 'board') return
  if (page.value === 'equipment') records.value = {}
  else if (page.value === 'users') records.value = { users: await api('/admin/users') }
  else records.value = await api('/records')
}
async function run(task) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await task()
  } catch (e) {
    if (e.status === 401 && user.value) {
      reset()
      board.value = { user: null }
    }
    error.value = e instanceof TypeError ? '网络连接失败，请重试' : e.message
  } finally {
    busy.value = false
  }
}
onMounted(() => {
  run(() => refresh())
  timer = setInterval(() => {
    if (!busy.value && !modal.value && !document.hidden && !error.value && user.value)
      run(() => refresh())
  }, 60000)
})
onUnmounted(() => {
  clearInterval(timer)
  clearTimeout(toast)
})
async function open(type, data) {
  error.value = ''
  form.value = data
  modal.value = type
  await nextTick()
  dialog.value.showModal()
  dialog.value.querySelector('input,select,textarea')?.focus()
}
function login(credentials) {
  run(async () => {
    await api('/login', credentials)
    await refresh()
    window.scrollTo(0, 0)
    main.value.focus({ preventScroll: true })
  })
}
function logout() {
  run(async () => {
    await api('/logout', {})
    reset()
    board.value = { user: null }
  })
}
function go(to) {
  if (busy.value) return
  close()
  page.value = to
  records.value = null
  window.scrollTo(0, 0)
  main.value.focus({ preventScroll: true })
  run(() => refresh())
}
const selected = computed(() => board.value?.equipment?.find((e) => e.id === form.value.equipment))
const available = computed(() =>
  availability(board.value, selected.value, form.value.start, form.value.end),
)
const reason = computed(() => {
  const e = selected.value
  if (!e) return '院系访问权限已变更，请重新选择仪器'
  if (e.state !== 'online') return '仪器' + states[e.state] + '，暂不可预约'
  if (user.value.admin) return '管理账号可查看全部排期，请使用个人账号预约。'
  if (form.value.date < board.value.today || available.value.past)
    return '该时段已开始，请选择未来的时段'
  if (available.value.mine) return '与已有预约重叠，请调整时间'
  if (user.value.blocked) return '当前账号处于停权期，请查看违规记录'
  if (board.value.day_level < e.level) return '预约当天需要有效的 L' + e.level + ' 或更高级操作证'
  return ''
})
function select(e, h) {
  const first = hours.find((t) => {
    const a = availability(board.value, e, t, t + 1)
    return a.free && !a.mine && !a.past
  })
  const start =
    h ??
    first ??
    (board.value.day === board.value.today ? Math.min(21, Math.max(8, board.value.hour + 1)) : 8)
  open('预约仪器', { equipment: e.id, date: board.value.day, start, end: start + 1, purpose: '' })
}
function submit() {
  run(async () => {
    const data = form.value
    if (data.path) {
      await api(data.path, data.values)
      say(modal.value + '成功')
    } else {
      if (reason.value) return
      const result = await api('/bookings', { ...data, queue: !available.value.free }).catch(
        async (err) => {
          if ([403, 409].includes(err.status)) await refresh(data.date)
          throw err
        },
      )
      say(
        result.state === 'waiting'
          ? '已加入候补，空位释放后自动递补'
          : '预约成功，已分配 ' + result.unit + ' 号机',
      )
    }
    close()
    await refresh()
  })
}
</script>
<template>
  <header>
    <div class="wrap top">
      <div class="brand">
        <span class="wordmark">WALL<span>·</span>E</span
        ><strong v-if="!user">精密仪器预约系统</strong>
      </div>
      <template v-if="user">
        <nav>
          <button
            v-for="(label, key) in nav"
            :key="key"
            :aria-current="page === key ? 'page' : undefined"
            class="plain"
            @click="go(key)"
          >
            {{ label }}
          </button>
        </nav>
        <div class="account inline">
          <button
            class="plain"
            aria-label="个人资料"
            title="个人资料"
            :aria-current="page === 'profile' ? 'page' : undefined"
            @click="go('profile')"
          >
            <UserRound /><span>{{ user.name }}</span>
          </button>
          <button aria-label="退出登录" class="plain" title="退出登录" @click="logout">
            <LogOut />
          </button>
        </div>
      </template>
      <span v-else class="inline opening"><Clock3 />开放时间　08:00 – 22:00</span>
    </div>
  </header>
  <main class="wrap" :aria-busy="busy" tabindex="-1" ref="main">
    <div v-if="error && !modal && (user || !board)" class="error between" role="alert">
      {{ error }}<button @click="run(() => refresh())"><RefreshCw />重试</button>
    </div>
    <div v-if="busy" role="status" class="loading">加载中…</div>
    <Login v-if="board && !user" :busy="busy" :error="error" @login="login" />
    <template v-if="user">
      <Board
        v-if="page === 'board'"
        :board="board"
        @select="select"
        @date="(day) => run(() => refresh(day))"
        @records="go('bookings')"
      />
      <Records
        v-else-if="records"
        :key="page"
        :page="page"
        :board="board"
        :records="records"
        :title="nav[page] || '个人资料'"
        @open="open"
        @refresh="run(() => refresh())"
      />
    </template>
  </main>
  <footer class="wrap between">
    <strong>WALL·E</strong><span>精密仪器预约系统　/　北京时间 08:00 – 22:00</span>
  </footer>
  <dialog
    ref="dialog"
    aria-labelledby="dialog-title"
    @cancel.prevent="!busy && close()"
    @click.self="!busy && close()"
  >
    <form @submit.prevent="submit" v-if="modal">
      <div class="between">
        <h2 id="dialog-title">{{ modal }}</h2>
        <button type="button" class="plain" aria-label="关闭" :disabled="busy" @click="close">
          <X />
        </button>
      </div>
      <template v-if="modal === '预约仪器'">
        <template v-if="selected">
          <div class="hint">
            <h3>{{ selected.name }}　L{{ selected.level }}</h3>
            {{ selected.model }}　/　{{ selected.room }}　/　{{ selected.quantity }} 台<br />{{
              selected.specs
            }}
          </div>
          <strong>{{ form.date }}　·　{{ form.end - form.start }} 小时</strong>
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
        </template>
        <div v-if="reason" class="error">{{ reason }}</div>
        <template v-else>
          <div aria-live="polite">
            <strong v-if="available.free"
              >全程可用 {{ available.free }} / {{ selected.quantity }} 台</strong
            >
            <span v-else class="warning">没有机号全程空闲，加入候补后将按顺序自动递补。</span>
          </div>
          <label
            >实验用途<textarea
              v-model.trim="form.purpose"
              placeholder="简述实验内容或样品类型"
              required
              maxlength="200"
            ></textarea>
          </label>
          <button class="primary" :disabled="busy || !form.purpose">
            {{ available.free ? '确认预约' : '加入候补' }}<ArrowRight />
          </button>
        </template>
        <button
          type="button"
          v-if="reason && selected && board.day_level < selected.level && !user.admin"
          class="primary"
          @click="go('profile')"
        >
          前往个人资料申请资质
        </button>
      </template>
      <template v-else>
        <ActionFields :type="modal" :form="form" :departments="board.departments" />
        <button class="primary" :disabled="busy">{{ busy ? '提交中…' : '确认提交' }}</button>
      </template>
      <div v-if="error" class="error" role="alert">{{ error }}</div>
    </form>
  </dialog>
  <div v-if="notice" class="toast" role="status"><Check />{{ notice }}</div>
</template>
