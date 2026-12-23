<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { LogOut, UserRound, X, RefreshCw, Check, ArrowRight, Clock3 } from '@lucide/vue'
import Login from './Login.vue'
import Board from './Board.vue'
import DeviceDetail from './DeviceDetail.vue'
import Records from './Records.vue'
import ActionFields from './ActionFields.vue'
import { api, time, hours, states, availability, formatUnits } from './common'
const board = ref(null),
  user = computed(() => board.value?.user),
  records = ref(null)
const page = ref('board'),
  activeDeviceId = ref(null),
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
const activeDevice = computed(() =>
  board.value?.equipment?.find((e) => e.id === activeDeviceId.value),
)
let timer, toast
function say(message) {
  notice.value = message
  clearTimeout(toast)
  toast = setTimeout(() => (notice.value = ''), 3400)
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
  activeDeviceId.value = null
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
  if (!data.user || page.value === 'board' || page.value === 'device') {
    if (page.value === 'device' && !data.equipment.some((e) => e.id === activeDeviceId.value)) {
      page.value = 'board'
      activeDeviceId.value = null
    }
    return
  }
  if (page.value === 'equipment') records.value = await api('/admin/operations')
  else if (page.value === 'users') records.value = { users: await api('/admin/users') }
  else if (page.value === 'bookings' && data.user.admin) {
    const [rows, departments, events, monthly] = await Promise.all([
      api('/records'),
      api('/admin/departments'),
      api('/admin/audit'),
      api('/admin/monthly'),
    ])
    records.value = { ...rows, departments, events, monthly }
  } else records.value = await api('/records')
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
    error.value = e instanceof TypeError ? '网络连接失败，请稍后重试' : e.message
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
  if (to !== 'device') activeDeviceId.value = null
  records.value = null
  window.scrollTo(0, 0)
  main.value.focus({ preventScroll: true })
  run(() => refresh())
}
function openDetail(e) {
  if (busy.value) return
  close()
  activeDeviceId.value = typeof e === 'number' ? e : e.id
  page.value = 'device'
  window.scrollTo(0, 0)
  main.value.focus({ preventScroll: true })
  if (!board.value?.equipment?.some((item) => item.id === activeDeviceId.value)) {
    run(() => refresh())
  }
}
const selected = computed(() => board.value?.equipment?.find((e) => e.id === form.value.equipment))
const available = computed(() =>
  availability(board.value, selected.value, form.value.start, form.value.end),
)
const enough = computed(() => available.value.free >= (form.value.quantity || 1))
const reason = computed(() => {
  const e = selected.value
  if (!e) return '该仪器的访问权限已变更，请重新选择'
  if (e.state !== 'online') return `该仪器目前处于「${states[e.state]}」状态，暂不可预约`
  if (user.value.admin) return '管理员账号用于查看排期与管理设备，预约请使用个人账号。'
  if (form.value.date < board.value.today || available.value.past)
    return '所选时段已开始或已过期，请选择未来的整点时段'
  if (available.value.mine) return '你在该时段已有该仪器的预约，请调整起止时间'
  if (user.value.blocked) return '账号当前处于停权期，可在「我的预约」中查看违规说明'
  if (e.day_level < e.level)
    return `预约该仪器需持有预约当日有效的 L${e.level} 或更高级${e.specialized ? '专项' : ''}操作证`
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
  open('预约仪器', {
    equipment: e.id,
    date: board.value.day,
    start,
    end: start + 1,
    quantity: 1,
    purpose: '',
  })
}
async function createBooking(payload) {
  const result = await api('/bookings', payload).catch(async (err) => {
    if ([403, 409].includes(err.status)) await refresh(payload.date)
    throw err
  })
  const qty = result.quantity || 1
  if (result.state === 'waiting') {
    say(
      qty > 1
        ? `已加入候补（${qty} 台），空位凑齐后将自动为您确认`
        : '已加入候补，空位释放后将自动为您确认',
    )
  } else {
    const unitText = formatUnits(result.units?.length ? result.units : [result.unit])
    say(`预约成功，已分配 ${unitText}`)
  }
}
function submitFromDetail(payload) {
  run(async () => {
    await createBooking(payload)
    await refresh(payload.date)
  })
}
function submit() {
  run(async () => {
    const data = form.value
    if (data.path) {
      await api(data.path, data.values)
      say(modal.value + '成功')
    } else {
      if (reason.value) return
      await createBooking({
        ...data,
        quantity: data.quantity || 1,
        queue: !enough.value,
      })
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
        <button
          v-if="user"
          type="button"
          class="brand-btn"
          aria-label="返回仪器预约首页"
          @click="go('board')"
        >
          <img class="brand-logo" src="/logo.svg" width="30" height="30" alt="" />
          <span class="wordmark">WALL<span>·</span>E</span>
        </button>
        <template v-else>
          <img class="brand-logo" src="/logo.svg" width="30" height="30" alt="" />
          <span class="wordmark">WALL<span>·</span>E</span>
          <strong>精密仪器预约系统</strong>
        </template>
      </div>
      <template v-if="user">
        <nav>
          <button
            v-for="(label, key) in nav"
            :key="key"
            :aria-current="
              page === key || (page === 'device' && key === 'board') ? 'page' : undefined
            "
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
      <span v-else class="inline opening"><Clock3 />开放时间 08:00 – 22:00</span>
    </div>
  </header>
  <main class="wrap" :aria-busy="busy" tabindex="-1" ref="main">
    <div
      v-if="error && !modal && page !== 'device' && (user || !board)"
      class="error between"
      role="alert"
    >
      {{ error }}<button @click="run(() => refresh())"><RefreshCw />重试</button>
    </div>
    <div v-if="busy" role="status" class="loading">加载中…</div>
    <Login v-if="board && !user" :busy="busy" :error="error" @login="login" />
    <template v-if="user">
      <Board
        v-if="page === 'board'"
        :board="board"
        @select="select"
        @detail="openDetail"
        @date="(day) => run(() => refresh(day))"
        @records="go('bookings')"
      />
      <DeviceDetail
        v-else-if="page === 'device' && activeDevice"
        :board="board"
        :device="activeDevice"
        :busy="busy"
        :error="error"
        @back="go('board')"
        @date="(day) => run(() => refresh(day))"
        @book="submitFromDetail"
        @records="go('bookings')"
        @profile="go('profile')"
      />
      <Records
        v-else-if="records"
        :key="page"
        :page="page"
        :board="board"
        :records="records"
        :title="nav[page] || '个人资料'"
        @open="open"
        @detail="openDetail"
        @refresh="run(() => refresh())"
      />
    </template>
  </main>
  <footer class="wrap between">
    <strong>WALL·E</strong><span>精密仪器预约系统 · 北京时间 08:00 – 22:00</span>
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
            <h3>{{ selected.name }} · L{{ selected.level }}</h3>
            {{ selected.model }} · {{ selected.room }} · 共 {{ selected.quantity }} 台<br />{{
              selected.specs
            }}
          </div>
          <small v-if="selected?.remaining != null"
            >本院当日剩余 {{ selected.remaining }} 机时</small
          >
          <strong>{{ form.date }} · {{ form.end - form.start }} 小时</strong>
          <div :class="selected.quantity > 1 ? 'triple' : 'pair'">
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
            <label v-if="selected.quantity > 1"
              >需要台数<select v-model.number="form.quantity">
                <option v-for="n in selected.quantity" :value="n" :key="n">{{ n }} 台</option>
              </select></label
            >
          </div>
        </template>
        <div v-if="reason" class="error">{{ reason }}</div>
        <template v-else>
          <div class="availability-bar" :class="{ warn: !enough }" aria-live="polite">
            <template v-if="enough">
              <strong>全程可用 {{ available.free }} / {{ selected.quantity }} 台</strong>
              <span
                >预计分配 {{ formatUnits(available.freeUnits.slice(0, form.quantity || 1)) }}</span
              >
            </template>
            <template v-else>
              <strong v-if="available.free"
                >当前仅 {{ available.free }} / {{ selected.quantity }} 台全程空闲</strong
              >
              <strong v-else>当前时段无空闲机号</strong>
              <span>提交后将整单加入候补，空位凑齐后自动为您确认。</span>
            </template>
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
            {{ enough ? '确认预约' : '加入候补' }}<ArrowRight />
          </button>
        </template>
        <button
          type="button"
          v-if="reason && selected && selected.day_level < selected.level && !user.admin"
          class="primary"
          @click="go('profile')"
        >
          前往个人资料申请操作证
        </button>
      </template>
      <template v-else>
        <ActionFields :type="modal" :form="form" :board="board" :departments="board.departments" />
        <button class="primary" :disabled="busy">{{ busy ? '提交中…' : '确认提交' }}</button>
      </template>
      <div v-if="error" class="error" role="alert">{{ error }}</div>
    </form>
  </dialog>
  <div v-if="notice" class="toast" role="status"><Check />{{ notice }}</div>
</template>
