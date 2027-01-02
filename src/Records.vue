<script setup>
import BookingProgress from './BookingProgress.vue'
import ProfileCard from './ProfileCard.vue'
import Activity from './Activity.vue'
import { computed, ref, watch, onUnmounted } from 'vue'
import {
  Award,
  MapPin,
  FlaskConical,
  FileText,
  UserRound,
  CalendarClock,
  Search,
  Plus,
  ShieldCheck,
  RefreshCw,
  Clock3,
  CalendarCheck2,
  CircleCheck,
  TriangleAlert,
  Users,
  Building2,
  UserCog,
  BadgeCheck,
  ClipboardList,
  FileClock,
  CircleX,
  Microscope,
  Layers,
  Wrench,
  CalendarDays,
  RotateCcw,
  PencilLine,
  Timer,
  ListChecks,
  ShieldAlert,
  SearchX,
} from '@lucide/vue'
import { api, hours, time, shift, range, stamp, states, weekday, formatUnits } from './common'
const props = defineProps({ page: String, board: Object, records: Object, title: String })
const emit = defineEmits(['open', 'refresh', 'detail'])
const search = ref(''),
  status = ref(''),
  cases = ref(false)
const admin = computed(() => props.board.user.admin)
const department = ref('')
function grantNames(e) {
  return props.board.departments.filter((d) => e.departments.includes(d.id)).map((d) => d.name)
}

const paged = computed(() => props.page === 'bookings' && admin.value && !cases.value)
const bookings = ref([])
const next = ref(null)
const loadingPage = ref(false)
const loadError = ref('')
let generation = 0
async function loadBookings() {
  const request = generation
  loadingPage.value = true
  loadError.value = ''
  const params = new URLSearchParams({
    view: 'page',
    search: search.value.trim(),
    status: status.value,
  })
  if (next.value) params.set('before', next.value)
  try {
    const data = await api('/records?' + params)
    if (request !== generation) return
    bookings.value.push(...data.bookings)
    next.value = data.next
  } catch (err) {
    if (request === generation) loadError.value = err.message
  } finally {
    if (request === generation) loadingPage.value = false
  }
}
watch(
  [paged, search, status, () => props.records],
  (_, __, cleanup) => {
    generation++
    loadingPage.value = false
    loadError.value = ''
    if (!paged.value) return
    if (!search.value.trim() && !status.value) {
      bookings.value = [...props.records.bookings]
      next.value = props.records.next
      return
    }
    bookings.value = []
    next.value = null
    loadingPage.value = true
    const timer = setTimeout(loadBookings, search.value.trim() ? 220 : 0)
    cleanup(() => clearTimeout(timer))
  },
  { immediate: true },
)
onUnmounted(() => generation++)
const list = computed(() =>
  props.page === 'profile'
    ? props.records.applications.filter((a) => a.user_id === props.board.user.id)
    : props.page === 'equipment'
      ? props.board.equipment
      : cases.value
        ? props.records.violations
        : props.records[props.page],
)
const filtered = computed(() =>
  paged.value
    ? bookings.value
    : list.value.filter(
        (x) =>
          (!status.value ||
            (props.page === 'applications'
              ? (x.decision || 'pending') === status.value
              : props.page === 'equipment'
                ? x.state === status.value
                : x.status === status.value || x.attendance === status.value)) &&
          (!department.value ||
            (props.page === 'equipment'
              ? x.departments.includes(department.value)
              : x.department === department.value)) &&
          [
            x.name,
            x.department,
            x.owner,
            x.account,
            x.device,
            x.day,
            x.model,
            x.room,
            x.id,
            x.scope_name,
            x.proof,
            x.reason,
            x.booking_id,
          ]
            .join(' ')
            .toLowerCase()
            .includes(search.value.trim().toLowerCase()),
      ),
)
const scopes = computed(() =>
  [
    { id: null, name: '通用操作证' },
    ...props.board.equipment
      .filter((e) => e.specialized)
      .map((e) => ({ id: e.id, name: e.name + ' · ' + e.model + ' #' + e.id })),
  ].filter((e) => !props.records.applications?.some((a) => !a.decision && a.equipment_id === e.id)),
)
const pending = computed(() => !scopes.value.length)

const icons = {
  bookings: [CalendarDays, Clock3, CalendarCheck2, TriangleAlert],
  equipment: [Microscope, Layers, CircleCheck, Wrench],
  users: [Users, ShieldCheck, Building2, UserCog],
  applications: [FileClock, BadgeCheck, CircleX, ClipboardList],
}
const kpis = computed(() => {
  if (props.page === 'bookings') {
    const b = props.records.bookings || []
    const v = props.records.violations || []
    const upcoming =
      props.records.totals?.upcoming ??
      b.filter((x) => ['confirmed', 'running'].includes(x.status)).length
    const waiting = props.records.totals?.waiting ?? b.filter((x) => x.status === 'waiting').length
    const completed =
      props.records.totals?.completed ?? b.filter((x) => x.status === 'completed').length
    const activeViolations = v.filter((x) => !x.revoked_at).length
    return [
      { label: '待使用 / 使用中', value: upcoming, tone: 'accent' },
      { label: '候补排队中', value: waiting, tone: waiting ? 'amber' : '' },
      { label: '已完成记录', value: completed, tone: '' },
      { label: '有效违规记录', value: activeViolations, tone: activeViolations ? 'danger' : '' },
    ]
  }
  if (props.page === 'equipment') {
    const eq = props.board.equipment || []
    const units = eq.reduce((s, e) => s + e.quantity, 0)
    const online = eq.filter((e) => e.state === 'online').length
    const closed = eq.length - online
    return [
      { label: '仪器种数', value: eq.length, tone: '' },
      { label: '总机台数', value: units, tone: 'accent' },
      { label: '开放预约中', value: online, tone: '' },
      { label: '维护 / 停用', value: closed, tone: closed ? 'amber' : '' },
    ]
  }
  if (props.page === 'users') {
    const u = props.records.users || []
    const certified = u.filter((x) => x.level > 0).length
    const depts = new Set(u.map((x) => x.department)).size
    const admins = u.filter((x) => x.admin).length
    return [
      { label: '注册用户', value: u.length, tone: '' },
      { label: '持有效通用证', value: certified, tone: 'accent' },
      { label: '覆盖院系', value: depts, tone: '' },
      { label: '管理员账号', value: admins, tone: '' },
    ]
  }
  if (props.page === 'applications') {
    const apps = props.records.applications || []
    const wait = apps.filter((a) => !a.decision).length
    const ok = apps.filter((a) => a.decision === 'approved').length
    const rej = apps.filter((a) => a.decision === 'rejected').length
    return [
      { label: '待审核申请', value: wait, tone: wait ? 'amber' : '' },
      { label: '已通过', value: ok, tone: 'accent' },
      { label: '未通过', value: rej, tone: '' },
      { label: '申请总数', value: apps.length, tone: '' },
    ]
  }
  return []
})

function clearFilters() {
  status.value = ''
  search.value = ''
  department.value = ''
}
function toggle() {
  cases.value = !cases.value
  search.value = ''
  status.value = ''
}
function action(type, row) {
  const id = row?.id
  const paths = {
    预约签到: '/bookings/' + id + '/check-in',
    设置机时配额: '/admin/quota',
    安排维护: '/admin/windows',
    撤销维护: '/admin/windows/' + id + '/cancel',
    取消预约: '/bookings/' + id + '/cancel',
    退出候补: '/bookings/' + id + '/cancel',
    申请操作证: '/applications',
    审核申请: '/admin/applications/' + id,
    登记违规: '/admin/violations',
    撤销违规: '/admin/violations/' + id + '/revoke',
    新增仪器: '/admin/equipment',
    注册账号: '/admin/users',
    编辑仪器: '/admin/equipment/' + id,
  }
  const defaults = {
    退出候补: { expectedState: 'waiting' },
    取消预约: { expectedState: 'confirmed' },
    设置机时配额: {
      equipment: id,
      date: shift(props.board.today, 1),
      department: row?.departments?.[0],
      hours: 1,
    },
    安排维护: { equipment: id, unit: 1, date: shift(props.board.today, 1), start: 8, end: 9 },
    申请操作证: { equipment: scopes.value[0]?.id, level: Math.min(3, props.board.user.level + 1) },
    审核申请: { decision: 'approved' },
    注册账号: { level: 0, department: '' },
    新增仪器: { specialized: false, level: 1, state: 'online', quantity: 1, departments: [] },
    编辑仪器: row ? { ...row, departments: [...(row.departments || [])] } : null,
    登记违规: { booking: id, days: 7 },
  }
  emit('open', type, {
    path: paths[type],
    row,
    scopes: scopes.value,
    values: { ...defaults[type] },
  })
}
function unitBadge(r) {
  const qty = r.quantity || 1
  if (r.units?.length) return `${qty} 台 · ${formatUnits(r.units)}`
  if (r.unit) return `${r.unit} 号机`
  return `${qty} 台`
}
</script>
<template>
  <div class="between title">
    <h1>{{ title }}</h1>
    <button v-if="page === 'users'" class="primary" @click="action('注册账号')">
      <Plus />注册账号
    </button>
    <button v-if="page === 'equipment'" class="primary" @click="action('新增仪器')">
      <Plus />新增仪器
    </button>
    <button
      v-if="page === 'profile' && !admin"
      class="primary"
      :disabled="pending"
      @click="action('申请操作证')"
    >
      <ShieldCheck />{{ pending ? '审核中' : '申请操作证' }}
    </button>
  </div>

  <div v-if="!admin && board.user.blocked" class="error" style="margin-bottom: 24px">
    当前账号预约权限暂停至 {{ stamp(board.user.blocked) }}，可在「我的预约 →
    违规记录」查看具体说明。
  </div>

  <section v-if="kpis.length" class="kpi-strip" aria-label="数据概览">
    <div v-for="(k, i) in kpis" :key="k.label" class="kpi-card" :class="k.tone">
      <div class="metric-icon"><component :is="icons[page][i]" /></div>
      <span>{{ k.label }}</span>
      <strong>{{ k.value }}</strong>
    </div>
  </section>

  <Activity
    v-if="page === 'bookings' && admin"
    :departments="records.departments"
    :events="records.events"
    :monthly="records.monthly"
    @refresh-month="emit('open', '刷新月报', { path: '/admin/monthly/refresh', values: {} })"
  />
  <ProfileCard
    v-if="page === 'profile'"
    :user="board.user"
    @edit="emit('open', '编辑头像', { path: '/avatar', values: {} })"
  />

  <section class="ledger" :class="page === 'bookings' && !cases ? 'tickets' : 'panel'">
    <div class="between legend">
      <div class="inline tabs" v-if="page === 'bookings'">
        <button :aria-pressed="!cases" @click="cases && toggle()"><ListChecks />预约记录</button>
        <button :aria-pressed="cases" @click="!cases && toggle()"><ShieldAlert />违规记录</button>
      </div>
      <h2 v-else>
        {{
          {
            equipment: '仪器目录',
            users: '账号列表',
            profile: '资质记录',
            applications: '申请记录',
          }[page]
        }}
        <small>{{ filtered.length }} 条</small>
      </h2>
      <div class="inline controls" :class="{ single: page === 'profile' }">
        <select
          v-if="['users', 'equipment'].includes(page)"
          v-model="department"
          aria-label="按院系筛选"
        >
          <option value="">全部院系</option>
          <option
            v-for="d in board.departments"
            :key="d.id"
            :value="page === 'equipment' ? d.id : d.name"
          >
            {{ d.name }}
          </option>
        </select>
        <label v-if="page !== 'profile'" class="search"
          ><Search /><input
            aria-label="搜索记录"
            v-model="search"
            :maxlength="paged ? 200 : undefined"
            type="search"
            :placeholder="
              {
                equipment: '搜索仪器、型号或房间',
                users: '搜索姓名、账号或院系',
                applications: '搜索姓名、账号或培训凭证',
              }[page] || (cases ? '搜索仪器、姓名或违规原因' : '搜索仪器、姓名或编号')
            "
        /></label>
        <select v-if="page === 'bookings' && !cases" aria-label="筛选状态" v-model="status">
          <option value="">全部状态</option>
          <option
            v-for="s in [
              'confirmed',
              'waiting',
              'running',
              'open',
              'present',
              'missed',
              'completed',
              'cancelled',
              'expired',
              'invalid',
            ]"
            :key="s"
            :value="s"
          >
            {{ states[s] }}
          </option>
        </select>
        <select v-if="page === 'applications'" aria-label="审核状态" v-model="status">
          <option value="">全部状态</option>
          <option value="pending">待审核</option>
          <option value="approved">已通过</option>
          <option value="rejected">未通过</option>
        </select>
        <select v-if="page === 'equipment'" aria-label="开放状态" v-model="status">
          <option value="">全部状态</option>
          <option v-for="state in ['online', 'maintenance', 'offline']" :key="state" :value="state">
            {{ states[state] }}
          </option>
        </select>
        <button
          v-if="filtered.length && (search || status || department)"
          class="square"
          title="清除筛选"
          aria-label="清除筛选"
          @click="clearFilters"
        >
          <RotateCcw />
        </button>
        <button class="square" title="刷新" aria-label="刷新" @click="emit('refresh')">
          <RefreshCw />
        </button>
      </div>
    </div>

    <div class="empty" v-if="!filtered.length && !loadingPage && !loadError">
      <SearchX />
      {{ page === 'profile' && !list.length ? '还没有提交过资质申请记录。' : '暂无匹配的记录' }}
      <button v-if="search || department || status" @click="clearFilters">清除筛选</button>
    </div>

    <article
      v-for="r in filtered"
      :key="r.id"
      :id="page === 'bookings' && !cases ? 'booking-' + r.id : undefined"
      :class="{ certificate: page === 'profile' || page === 'applications' }"
      tabindex="-1"
    >
      <template v-if="page === 'users'">
        <div class="time-anchor">
          <UserRound />
          <strong>{{ r.level ? 'L' + r.level + ' 操作证' : '暂无通用证' }}</strong>
          <small>{{ r.admin ? '系统管理员' : '实验室成员' }}</small>
        </div>
        <div class="record-main">
          <div class="record-head">
            <strong>{{ r.name }}</strong>
            <span class="pill">{{ r.account }}</span>
            <span class="pill units">{{ r.department }}</span>
          </div>
        </div>
        <div class="record-side">
          <span class="badge" :class="r.admin ? 'yellow' : ''">{{
            r.admin ? '管理员' : '普通用户'
          }}</span>
        </div>
      </template>

      <template v-else-if="cases">
        <div class="time-anchor">
          <ShieldAlert />
          <strong>预约 #{{ r.booking_id }}</strong>
          <small>{{ stamp(r.issued_at) }}</small>
        </div>
        <div class="record-main">
          <div class="record-head">
            <strong>{{ r.device }}</strong>
            <span class="pill">{{ r.name }} · {{ r.account }}</span>
          </div>
          <div class="record-sub">{{ r.reason }}</div>
          <small>
            {{
              r.revoked_at
                ? '已于 ' + stamp(r.revoked_at) + ' 撤销'
                : '限制至 ' + stamp(r.blocked_until)
            }}
            · 登记人：{{ r.issuer }}
          </small>
        </div>
        <div class="record-side">
          <span class="badge" :class="r.revoked_at ? 'dim' : 'rejected'">{{
            r.revoked_at ? '已撤销' : '已登记'
          }}</span>
          <button v-if="admin && !r.revoked_at" @click="action('撤销违规', r)">撤销违规</button>
        </div>
      </template>

      <template v-else-if="page === 'bookings'">
        <div class="stub" :class="r.status">
          <time
            :datetime="r.day"
            class="date-leaf"
            :title="r.day"
            :aria-label="r.day + weekday(r.day)"
          >
            <strong>{{ r.day.slice(8) }}</strong>
            <span>{{ Number(r.day.slice(5, 7)) }} 月</span>
            <span>{{ weekday(r.day) }}</span>
          </time>
          <div class="slot">
            <strong>{{ range(r) }}</strong>
            <div class="timeline" title="全天开放时间 08:00 – 22:00" aria-hidden="true">
              <i v-for="h in hours" :key="h" :class="{ reserved: h >= r.start && h < r.end }" />
            </div>
            <small
              >{{ r.end - r.start }} 小时 <span>#{{ r.id }}</span></small
            >
          </div>
        </div>
        <div class="record-main">
          <div class="record-head">
            <strong>{{ r.name }}</strong>
            <span class="room"><MapPin />{{ r.room }}</span>
          </div>
          <div class="record-meta">
            <span><Microscope />{{ unitBadge(r) }}</span>
            <span><FlaskConical />用途：{{ r.purpose }}</span>
            <span v-if="admin"><UserRound />{{ r.owner }}（{{ r.account }}）</span>
          </div>
          <div v-if="r.attendance" class="attendance" :class="r.attendance">
            <component
              :is="r.attendance === 'missed' ? TriangleAlert : r.checked_at ? CircleCheck : Clock3"
            />
            <b>{{ states[r.attendance] }}</b>
            <span v-if="r.checked_at">{{ stamp(r.checked_at) }}</span>
            <span v-else-if="r.attendance === 'upcoming' || r.attendance === 'open'"
              >{{ time(r.start) }} – {{ String(r.start).padStart(2, '0') }}:15 签到</span
            >
            <span v-else>待人工核实，不自动停权</span>
          </div>
          <div v-if="r.status === 'invalid'" class="reason-note">
            <span>{{
              r.invalid_reason || '原候补条件已变更，未能自动生效，可重新查看排期。'
            }}</span>
            <button
              v-if="!admin && board.equipment.some((e) => e.id === r.equipment_id)"
              type="button"
              @click="emit('detail', r.equipment_id)"
            >
              重新预约
            </button>
          </div>
          <BookingProgress :key="r.status" :booking="r" />
        </div>
        <div class="record-side">
          <button
            v-if="r.attendance === 'open' && !admin"
            class="primary"
            @click="action('预约签到', r)"
          >
            <CalendarCheck2 />签到
          </button>
          <span class="badge" :class="r.status">{{ states[r.status] }}</span>
          <button
            v-if="['confirmed', 'waiting'].includes(r.status)"
            @click="action(r.status === 'waiting' ? '退出候补' : '取消预约', r)"
          >
            {{ r.status === 'waiting' ? '退出候补' : '取消预约' }}
          </button>
          <button
            v-else-if="
              admin &&
              ['running', 'completed'].includes(r.status) &&
              !records.violations.some((v) => v.booking_id === r.id && !v.revoked_at)
            "
            @click="action('登记违规', r)"
          >
            登记违规
          </button>
        </div>
      </template>

      <template v-else-if="page === 'applications' || page === 'profile'">
        <div class="ribbon" :class="r.decision"><Award />L{{ r.level }}</div>
        <div class="record-main">
          <div class="record-head">
            <strong
              >{{
                r.scope_name ? r.scope_name + ' #' + r.equipment_id + ' · 专项' : '通用'
              }}操作证</strong
            >
            <span v-if="page === 'applications'" class="applicant"
              >{{ r.name }} · {{ r.account }}</span
            >
            <span v-if="r.expiry" class="expiry"><CalendarClock />有效期至 {{ r.expiry }}</span>
          </div>
          <div class="record-meta">
            <span><FileText />培训凭证：{{ r.proof }}</span>
            <span v-if="r.decision"><UserRound />审核人：{{ r.reviewer_name }}</span>
          </div>
          <p v-if="r.feedback" class="feedback">{{ r.feedback }}</p>
        </div>
        <div class="record-side">
          <div class="decision">
            <span class="badge" :class="r.decision || 'waiting'">{{
              states[r.decision] || '待审核'
            }}</span><small>申请于 {{ stamp(r.submitted_at) }}</small>
          </div>
          <button
            v-if="page === 'applications' && admin && !r.decision"
            @click="action('审核申请', r)"
          >
            审核申请
          </button>
        </div>
      </template>

      <template v-else>
        <div class="time-anchor">
          <Microscope />
          <strong>共 {{ r.quantity }} 台</strong>
          <span>L{{ r.level }} {{ r.specialized ? '专项' : '通用' }}资质</span>
          <small>{{ r.category }}</small>
        </div>
        <div class="record-main">
          <div class="record-head">
            <strong>{{ r.name }}</strong>
            <span class="pill">{{ r.room }}</span>
            <span class="pill">{{ r.model }}</span>
          </div>
          <div class="record-head">
            <span v-for="d in grantNames(r)" :key="d" class="pill units">{{ d }}</span>
            <span v-if="!grantNames(r).length" class="pill amber">暂未对院系开放</span>
          </div>
          <div class="record-sub">{{ r.specs }}</div>
          <details class="capacity">
            <summary>机时统计与维护计划</summary>
            <button v-if="r.departments.length" @click="action('设置机时配额', r)">
              <Timer />设置机时配额
            </button>
            <p
              v-for="q in records.quotas.filter((x) => x.equipment_id === r.id)"
              :key="q.department_id + '-' + q.day"
            >
              {{ q.day }} · {{ q.name }} · 已用 {{ q.used }} / {{ q.hour_limit ?? '不限' }} 机时
            </p>
            <button v-if="r.state === 'online'" @click="action('安排维护', r)">
              <Wrench />安排维护
            </button>
            <div
              class="record-head"
              v-for="w in records.windows.filter((x) => x.equipment_id === r.id)"
              :key="w.id"
            >
              <span>{{ w.day }} · {{ w.unit }} 号机 · {{ range(w) }} · {{ w.reason }}</span>
              <button v-if="w.cancellable" @click="action('撤销维护', w)">撤销维护</button>
              <span v-else>维护中</span>
            </div>
            <p>仅统计尚未开始的整点机时。预约率为已预约机时占扣除维护后开放机时的比例。</p>
            <table>
              <thead>
                <tr>
                  <th>日期</th>
                  <th>维护</th>
                  <th>预约 / 开放</th>
                  <th>预约率</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="d in records.daily.filter((x) => x.equipment_id === r.id)" :key="d.day">
                  <td>{{ d.day.slice(5) }}</td>
                  <td>{{ d.service }}</td>
                  <td>{{ d.booked }} / {{ d.capacity }}</td>
                  <td>{{ d.rate === null ? '—' : d.rate + '%' }}</td>
                </tr>
              </tbody>
            </table>
          </details>
        </div>
        <div class="record-side">
          <span class="badge" :class="r.state">{{ states[r.state] }}</span>
          <button @click="action('编辑仪器', r)"><PencilLine />编辑与授权</button>
        </div>
      </template>
    </article>
    <div
      class="record-pages"
      v-if="paged && (filtered.length || loadingPage || loadError)"
      aria-live="polite"
    >
      <span v-if="loadingPage" role="status">正在读取预约…</span>
      <template v-else-if="loadError">
        <span role="alert">{{ loadError }}</span>
        <button @click="loadBookings">重新加载</button>
      </template>
      <template v-else>
        <small>{{ next ? '已显示' : '共' }} {{ filtered.length }} 条预约</small>
        <button v-if="next" @click="loadBookings">加载更多预约</button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.tickets .legend {
  padding: 0;
  margin: 24px 0 14px;
}
.tickets article {
  margin-top: 12px;
  grid-template-columns: 239px minmax(0, 1fr) auto;
  padding: 20px 24px;
  background: var(--bg);
  border: var(--rule);
  border-radius: 16px;
  transition:
    box-shadow 0.18s,
    border-color 0.18s;
  box-shadow: var(--shadow);
}
.tickets article:hover {
  border-color: var(--amber-border);
  box-shadow: 0 4px 15px #7147000d;
}
.tickets article[id]:focus {
  outline-color: var(--brand-accent);
  background: var(--bg);
}
.stub {
  display: flex;
  align-items: center;
  gap: 14px;
  align-self: stretch;
  position: relative;
  border-right: 1px dashed var(--rule-strong);
}
.stub:before,
.stub:after {
  content: '';
  position: absolute;
  right: -8px;
  background: var(--surface);
  width: 14px;
  height: 8px;
  border: var(--rule);
}
.stub:before {
  top: -21px;
  border-radius: 0 0 10px 10px;
  border-top: none;
}
.stub:after {
  bottom: -21px;
  border-radius: 10px 10px 0 0;
  border-bottom: none;
}
.date-leaf {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 2px 7px;
  line-height: 1.25;
}
.date-leaf strong {
  grid-row: span 2;
  font-size: 36px;
  font-weight: 650;
  letter-spacing: -0.055em;
  min-width: 44px;
}
.date-leaf span {
  font-size: 12px;
  white-space: nowrap;
  color: var(--ink-muted);
}
.slot {
  width: 126px;
  display: grid;
  gap: 8px;
}
.slot strong {
  font-size: 16px;
  font-weight: 650;
  white-space: nowrap;
}
.slot small {
  font-size: 12px;
  display: flex;
  justify-content: space-between;
}
.timeline {
  display: flex;
  gap: 2px;
}
.timeline i {
  height: 7px;
  border-radius: 2px;
  background: var(--line);
  flex: 1;
}
.timeline .reserved {
  background: var(--brand-accent);
}
.stub:is(.completed, .cancelled, .invalid, .expired) .reserved {
  background: var(--ink-muted);
}
.room,
.attendance {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-muted);
  font-size: 13px;
}
.room {
  border-left: var(--rule);
  padding-left: 12px;
  margin-left: 4px;
}
.room svg,
.attendance svg {
  width: 15px;
  height: 15px;
}
.attendance {
  font-size: 12px;
  flex-wrap: wrap;
}
.attendance.open,
.attendance.present {
  color: var(--green-ink);
}
.attendance.missed {
  color: var(--red-ink);
}
.attendance.upcoming {
  color: var(--amber-ink);
}
.tickets .badge {
  border: none;
  padding: 5px 10px;
  gap: 6px;
}
.tickets .badge:before {
  content: '';
  width: 6px;
  height: 6px;
  background: currentColor;
  border-radius: 50%;
}

.tickets .badge.confirmed {
  color: var(--amber-ink);
  background: var(--amber-soft);
}
@media (max-width: 1060px) {
  .tickets article {
    grid-template-columns: 234px minmax(0, 1fr) auto;
    padding-inline: 16px;
    gap: 16px;
  }
  .stub {
    gap: 12px;
  }
  .tickets .record-side {
    max-width: 144px;
  }
}
@media (max-width: 880px) {
  .tickets article {
    grid-template-columns: 1fr;
    padding: 16px;
  }
  .tickets .record-side {
    max-width: none;
  }
  .stub {
    border-right: 0;
    border-bottom: 1px dashed var(--rule-strong);
    padding-bottom: 14px;
    gap: 18px;
  }
  .stub:before,
  .stub:after {
    top: auto;
    bottom: -8px;
    width: 8px;
    height: 14px;
    border: var(--rule);
  }
  .stub:before {
    right: auto;
    left: -17px;
    border-radius: 0 10px 10px 0;
    border-left: none;
  }
  .stub:after {
    right: -17px;
    border-radius: 10px 0 0 10px;
    border-right: none;
  }
  .slot {
    flex: 1;
    gap: 5px;
  }

  .tickets .tabs {
    background: var(--line);
  }
}

.ledger article.certificate {
  grid-template-columns: 58px minmax(0, 1fr) auto;
  gap: 18px;
  padding-block: 22px;
}
.ribbon {
  display: grid;
  place-items: center;
  padding: 8px 0 16px;
  clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 86%, 0 100%);
  border-radius: 9px 9px 0 0;
  background: var(--surface-muted);
  color: var(--ink-muted);
  font-size: 17px;
  font-weight: 750;
}
.ribbon svg {
  width: 25px;
  height: 25px;
}
.ribbon.approved {
  background: linear-gradient(140deg, #ffdf86, #ffb213);
  color: #513001;
}
.ribbon.rejected {
  color: var(--red-ink);
  background: var(--red-soft);
}
.decision {
  display: grid;
  justify-items: end;
  gap: 7px;
}
.decision small {
  font-size: 12px;
}
.expiry,
.applicant,
.record-meta,
.record-meta span {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-muted);
  font-size: 13px;
  min-width: 0;
}
.record-meta {
  flex-wrap: wrap;
  gap: 7px 24px;
}
.record-meta svg,
.expiry svg {
  width: 16px;
  height: 16px;
  color: var(--ink-subtle);
}
.expiry {
  margin-left: 6px;
}
.feedback {
  border-left: 3px solid var(--amber-border);
  padding-left: 10px;
  color: var(--ink-muted);
  font-size: 13px;
}
@media (max-width: 880px) {
  .ledger article.certificate {
    grid-template-columns: 44px minmax(0, 1fr);
    align-items: start;
    gap: 12px;
  }
  .certificate .record-side {
    grid-column: 1/-1;
  }
  .decision {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .expiry {
    margin: 0;
  }
  .ribbon {
    font-size: 14px;
  }
}
.record-pages {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding: 20px;
  flex-wrap: wrap;
}
</style>
