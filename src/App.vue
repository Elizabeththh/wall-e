<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import {
  LogOut,
  X,
  RefreshCw,
  Check,
  ArrowRight,
  CalendarDays,
  CalendarCheck2,
  Microscope,
  Users,
  BadgeCheck,
} from '@lucide/vue'
import ThemeToggle from './ThemeToggle.vue'
import Avatar from './Avatar.vue'
import AvatarEditor from './AvatarEditor.vue'
import Brand from './Brand.vue'
import Login from './Login.vue'
import TimeFields from './TimeFields.vue'
import Board from './Board.vue'
import DeviceDetail from './DeviceDetail.vue'
import Records from './Records.vue'
import ActionFields from './ActionFields.vue'
import { api, bookingIssue, availability, formatUnits } from './common'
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
const destructive = computed(
  () =>
    ['取消预约', '退出候补', '登记违规', '撤销违规', '撤销维护'].includes(modal.value) ||
    (modal.value === '编辑头像' && form.value.values.image === null) ||
    form.value.values?.decision === 'rejected',
)
const navIcons = {
  board: CalendarDays,
  bookings: CalendarCheck2,
  equipment: Microscope,
  users: Users,
  applications: BadgeCheck,
}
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
  previousFocus = null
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
      api('/records?view=admin'),
      api('/admin/departments'),
      api('/admin/audit'),
      api('/admin/monthly'),
    ])
    records.value = { ...rows, departments, events, monthly }
  } else
    records.value = await api(page.value === 'bookings' ? '/records' : '/records?view=applications')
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
  const target = type === '预约仪器' ? 'textarea' : 'input,select,textarea'
  if (window.matchMedia('(pointer:fine)').matches) dialog.value.querySelector(target)?.focus()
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
  return run(() => refresh())
}
async function showBooking(id) {
  if (busy.value) return
  await go('bookings')
  await nextTick()
  const row = document.getElementById('booking-' + id)
  row?.scrollIntoView({ block: 'center' })
  row?.focus({ preventScroll: true })
}
let previousFocus, previousScroll
async function backToBoard() {
  if (busy.value) return
  go('board')
  await nextTick()
  window.scrollTo(0, previousScroll)
  previousFocus?.focus({ preventScroll: true })
}
function openDetail(e) {
  previousScroll = page.value === 'board' ? window.scrollY : 0
  previousFocus = page.value === 'board' ? document.activeElement : null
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
  const { start, end, quantity } = form.value
  return bookingIssue(board.value, selected.value, available.value, start, end, quantity)
})
function select(e, start) {
  if (busy.value) return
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
function toggleFavorite(device) {
  run(async () => {
    const { favorite } = await api('/favorites', {
      equipment: device.id,
      favorite: !device.favorite,
    })
    device.favorite = favorite
    say(favorite ? '已加入常用仪器' : '已移出常用仪器')
  })
}
function loadPlanDay(day, apply) {
  run(async () => {
    await refresh(day)
    await nextTick()
    if (page.value !== 'device') return
    if (board.value.day !== day) throw new Error('日期已超出预约窗口，请重新选择')
    apply()
  })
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
    if (modal.value === '编辑头像' && data.values.image === undefined) return
    if (data.path) {
      try {
        const result = await api(data.path, data.values)
        say(
          data.values.expectedState === 'confirmed'
            ? `预约已取消，本次有 ${result.promoted} 笔候补转正`
            : modal.value + '成功',
        )
      } catch (err) {
        if (data.values.expectedState && err.status === 409) {
          close()
          await refresh()
        }
        throw err
      }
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
  <header v-if="user">
    <div class="wrap top">
      <button type="button" class="brand-btn" aria-label="返回仪器预约首页" @click="go('board')">
        <Brand />
      </button>
      <nav :class="{ admin: user.admin }" aria-label="主导航">
        <button
          v-for="(label, key) in nav"
          :key="key"
          :aria-current="
            page === key || (page === 'device' && key === 'board') ? 'page' : undefined
          "
          class="plain"
          @click="go(key)"
        >
          <component :is="navIcons[key]" />{{ label }}
        </button>
      </nav>
      <div class="account inline">
        <ThemeToggle />
        <button
          class="plain"
          aria-label="个人资料"
          title="个人资料"
          :aria-current="page === 'profile' ? 'page' : undefined"
          @click="go('profile')"
        >
          <Avatar :user="user" /><span class="identity"
            >{{ user.name }}<small>{{ user.admin ? '系统管理员' : user.department }}</small></span
          >
        </button>
        <button aria-label="退出登录" class="plain square" title="退出登录" @click="logout">
          <LogOut />
        </button>
      </div>
    </div>
  </header>
  <main :class="{ wrap: user }" :aria-busy="busy" tabindex="-1" ref="main">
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
      <KeepAlive>
        <Board
          v-if="page === 'board'"
          :board="board"
          @select="select"
          @favorite="toggleFavorite"
          @detail="openDetail"
          @date="(day) => run(() => refresh(day))"
          @records="showBooking"
        />
      </KeepAlive>
      <DeviceDetail
        v-if="page === 'device' && activeDevice"
        :board="board"
        :device="activeDevice"
        :busy="busy"
        :error="error"
        @back="backToBoard"
        @date="(day) => run(() => refresh(day))"
        @book="submitFromDetail"
        @plan="loadPlanDay"
        @records="showBooking"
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
  <footer v-if="user" class="wrap between">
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
        <button
          type="button"
          class="plain square"
          aria-label="关闭"
          :disabled="busy"
          @click="close"
        >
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
          <TimeFields
            :device="selected"
            v-model:start="form.start"
            v-model:end="form.end"
            v-model:quantity="form.quantity"
          />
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
        <AvatarEditor v-if="modal === '编辑头像'" :form="form" :user="user" :busy="busy" />
        <ActionFields
          v-else
          :type="modal"
          :form="form"
          :board="board"
          :departments="board.departments"
        />
        <div class="dialog-actions">
          <button type="button" :disabled="busy" @click="close">返回</button>
          <button
            :class="destructive ? 'danger' : 'primary'"
            :disabled="busy || (modal === '编辑头像' && form.values.image === undefined)"
          >
            {{
              busy
                ? '提交中…'
                : modal === '编辑头像'
                  ? destructive
                    ? '确认移除'
                    : '保存头像'
                  : '确认提交'
            }}
          </button>
        </div>
      </template>
      <div v-if="error" class="error" role="alert">{{ error }}</div>
    </form>
  </dialog>
  <div v-if="notice" class="toast" role="status"><Check />{{ notice }}</div>
</template>
