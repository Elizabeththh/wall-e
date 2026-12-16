<script setup>
import { computed, ref } from 'vue'
import { Search, Plus, ShieldCheck, RefreshCw } from '@lucide/vue'
import { range, stamp, states } from './common'
const props = defineProps({ page: String, board: Object, records: Object, title: String })
const emit = defineEmits(['open', 'refresh'])
const search = ref(''),
  status = ref(''),
  cases = ref(false)
const admin = computed(() => props.board.user.admin)
const department = ref('')
function grants(e) {
  return (
    props.board.departments
      .filter((d) => e.departments.includes(d.id))
      .map((d) => d.name)
      .join('、') || '未开放'
  )
}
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
  list.value.filter(
    (x) =>
      (!status.value || x.status === status.value) &&
      (!department.value ||
        (props.page === 'equipment'
          ? x.departments.includes(department.value)
          : x.department === department.value)) &&
      [x.name, x.department, x.owner, x.account, x.device, x.day, x.model, x.room, x.id]
        .join(' ')
        .toLowerCase()
        .includes(search.value.trim().toLowerCase()),
  ),
)
const pending = computed(() => props.records.applications.some((a) => !a.decision))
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
    申请操作证: { level: Math.min(3, props.board.user.level + 1) },
    审核申请: { decision: 'approved' },
    注册账号: { level: 0, department: '' },
    新增仪器: { level: 1, state: 'online', quantity: 1, departments: [] },
    编辑仪器: row ? { ...row, departments: [...(row.departments || [])] } : null,
    登记违规: { booking: id, days: 7 },
  }
  emit('open', type, { path: paths[type], row, values: { ...defaults[type] } })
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
  <div v-if="!admin && board.user.blocked" class="error">
    预约权限暂停至 {{ stamp(board.user.blocked) }}，详情见「我的预约」中的违规记录。
  </div>
  <dl v-if="page === 'profile'" class="profile">
    <div>
      <dt>姓名</dt>
      <dd>{{ board.user.name }}</dd>
    </div>
    <div>
      <dt>账号</dt>
      <dd>{{ board.user.account }}</dd>
    </div>
    <div>
      <dt>所在院系</dt>
      <dd>{{ board.user.department }}</dd>
    </div>
    <div>
      <dt>当前资质</dt>
      <dd>{{ board.user.level ? 'L' + board.user.level + ' 操作证' : '暂无有效操作证' }}</dd>
    </div>
  </dl>
  <section class="panel ledger">
    <div class="between legend">
      <div class="inline" v-if="page === 'bookings'">
        <button :class="{ primary: !cases }" @click="cases && toggle()">预约记录</button>
        <button :class="{ primary: cases }" @click="!cases && toggle()">违规记录</button>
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
            type="search"
            :placeholder="page === 'equipment' ? '搜索仪器、型号或房间' : '搜索姓名、账号或编号'"
        /></label>
        <select v-if="page === 'bookings' && !cases" aria-label="筛选状态" v-model="status">
          <option value="">全部状态</option>
          <option
            v-for="s in [
              'confirmed',
              'waiting',
              'running',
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
        <button class="square" aria-label="刷新" @click="emit('refresh')"><RefreshCw /></button>
      </div>
    </div>
    <div class="empty" v-if="!filtered.length">
      {{ page === 'profile' && !list.length ? '尚无资质申请记录。' : '暂无匹配记录' }}
      <button v-if="search || department || status" @click="clearFilters">清除筛选</button>
    </div>
    <article v-for="r in filtered" :key="r.id">
      <template v-if="page === 'users'">
        <div>
          <strong>{{ r.name }}</strong><small>{{ r.account }}</small>
        </div>
        <div>{{ r.department }}</div>
        <span class="badge">{{ r.admin ? '管理员' : '普通用户' }}</span>
        <strong>{{ r.level ? 'L' + r.level : '无资质' }}</strong>
      </template>
      <template v-else-if="cases">
        <div>
          <strong>{{ r.device }} · 预约 #{{ r.booking_id }}</strong
          ><small>{{ r.name }} · {{ r.account }}　{{ stamp(r.issued_at) }} 登记</small>
        </div>
        <div>
          {{ r.reason
          }}<small
            >{{
              r.revoked_at ? '撤销时间 ' + stamp(r.revoked_at) : '限制至 ' + stamp(r.blocked_until)
            }}
            · {{ r.issuer }}</small
          >
        </div>
        <span class="badge" :class="{ dim: r.revoked_at }">{{
          r.revoked_at ? '已撤销' : '已登记'
        }}</span>
        <button v-if="admin && !r.revoked_at" @click="action('撤销违规', r)">撤销违规</button>
      </template>
      <template v-else-if="page === 'bookings'">
        <div>
          <strong>{{ r.name }} · #{{ r.id }} {{ r.unit ? ' / ' + r.unit + ' 号机' : '' }}</strong
          ><small>{{ r.day }}　{{ range(r) }}　{{ r.room }}</small>
        </div>
        <div>
          {{ r.purpose }}<small>{{ r.owner }} · {{ r.account }}</small>
        </div>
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
      </template>
      <template v-else-if="page === 'applications' || page === 'profile'">
        <div>
          <strong>L{{ r.level }} 操作证 · {{ r.name }} ({{ r.account }})</strong
          ><small>{{ stamp(r.submitted_at) }} 提交</small>
        </div>
        <div>
          {{ r.proof
          }}<small v-if="r.decision"
            >{{ r.reviewer_name }} · {{ r.feedback }}
            {{ r.expiry ? ' · 有效至 ' + r.expiry : '' }}</small
          >
        </div>
        <span class="badge" :class="r.decision || 'waiting'">{{
          states[r.decision] || '待审核'
        }}</span>
        <button
          v-if="page === 'applications' && admin && !r.decision"
          @click="action('审核申请', r)"
        >
          审核申请
        </button>
      </template>
      <template v-else>
        <div>
          <strong>{{ r.name }} · L{{ r.level }}　{{ r.quantity }} 台</strong
          ><small>{{ r.model }} · {{ r.room }}</small>
        </div>
        <div>
          <strong>{{ grants(r) }}</strong><small>{{ r.category }} · {{ r.specs }}</small>
        </div>
        <span class="badge" :class="r.state">{{ states[r.state] }}</span>
        <button @click="action('编辑仪器', r)">编辑与授权</button>
      </template>
    </article>
  </section>
</template>
