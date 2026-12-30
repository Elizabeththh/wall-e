<script setup>
import { ref } from 'vue'
import { shift, hours, time, range, states, formatUnits } from './common'
const props = defineProps({ type: String, form: Object, departments: Array, board: Object })
const data = props.form.values
const row = props.form.row
const custom = ref(false)
function changeDepartment(event) {
  custom.value = event.target.value === 'new'
  data.department = custom.value ? '' : event.target.value
}
</script>
<template>
  <template v-if="type === '注册账号'">
    <label>姓名<input v-model.trim="data.name" autocomplete="off" required maxlength="40" /></label>
    <label
      >账号<input
        v-model.trim="data.account"
        autocomplete="off"
        required
        maxlength="32"
        pattern="[a-zA-Z0-9_.\-]{3,32}"
        title="3 至 32 位，可用英文字母、数字、点、下划线或短横线"
        placeholder="3–32 位，字母、数字、点、下划线或短横线"
    /></label>
    <label
      >初始密码<input
        type="password"
        autocomplete="new-password"
        v-model="data.password"
        required
        minlength="8"
        maxlength="64"
        placeholder="至少 8 位，最长 72 字节"
    /></label>
    <label
      >所在院系<select required @change="changeDepartment">
        <option value="">选择院系</option>
        <option v-for="d in departments" :key="d.id" :value="d.name">{{ d.name }}</option>
        <option value="new">＋ 新建院系</option>
      </select></label
    >
    <label v-if="custom"
      >新院系名称<input v-model.trim="data.department" maxlength="50" required
    /></label>
    <label
      >初始资质<select v-model="data.level">
        <option :value="0">暂无操作证</option>
        <option v-for="l in 3" :key="l" :value="l">L{{ l }} 操作证</option>
      </select></label
    >
    <small
      >{{ custom ? '新院系默认无仪器权限，开户后请到仪器管理授权。' : '' }}
      {{
        data.level
          ? '请先核实培训凭证。开户后立即生效，有效期 365 天。'
          : '用户登录后可在个人资料中申请操作证。'
      }}</small
    >
  </template>
  <div v-else-if="type === '刷新月报'" class="hint">
    重新汇总截至昨天的历史预约。刷新期间其他人可以继续读取上一版月报。
  </div>
  <template v-else-if="type === '设置机时配额'">
    <strong>{{ row.name }}</strong>
    <label
      >配额院系<select required v-model="data.department">
        <option
          v-for="d in departments.filter((x) => row.departments.includes(x.id))"
          :key="d.id"
          :value="d.id"
        >
          {{ d.name }}
        </option>
      </select></label
    >
    <label
      >配额日期<input
        required
        type="date"
        v-model="data.date"
        :min="board.today"
        :max="shift(board.today, 13)"
    /></label>
    <label
      >机时上限<input
        type="number"
        min="0"
        max="1386"
        v-model.number="data.hours"
        required
        :disabled="data.hours === null"
    /></label>
    <div class="choices">
      <label
        ><input
          type="checkbox"
          :checked="data.hours === null"
          @change="data.hours = $event.target.checked ? null : 1"
        />取消上限</label
      >
    </div>
    <small>每天按台数乘时长计量，候补转正时扣减。上限不能低于已用机时。</small>
  </template>
  <template v-else-if="type === '安排维护'">
    <strong>{{ row.name }}</strong>
    <label
      >维护日期<input
        type="date"
        v-model="data.date"
        :min="board.today"
        :max="shift(board.today, 13)"
        required
    /></label>
    <label
      >维护机号<select v-model="data.unit">
        <option v-for="n in row.quantity" :key="n" :value="n">{{ n }} 号机</option>
      </select></label
    >
    <div class="pair">
      <label
        >维护开始<select
          v-model="data.start"
          @change="data.end = Math.max(data.end, data.start + 1)"
        >
          <option v-for="h in hours" :key="h" :value="h">{{ time(h) }}</option>
        </select></label
      >
      <label
        >维护结束<select v-model="data.end">
          <option v-for="h in hours.filter((n) => n >= data.start)" :key="h" :value="h + 1">
            {{ time(h + 1) }}
          </option>
        </select></label
      >
    </div>
    <label>维护原因<textarea v-model.trim="data.reason" maxlength="200" required></textarea></label>
  </template>
  <div v-else-if="type === '撤销维护'" class="hint">
    {{ row.day }} · {{ row.unit }} 号机 · {{ range(row) }} ·
    {{ row.reason }}。撤销后会自动检查候补。
  </div>
  <template v-else-if="type === '申请操作证'">
    <label
      >适用范围<select v-model="data.equipment">
        <option v-for="s in form.scopes" :key="s.id" :value="s.id">{{ s.name }}</option>
      </select></label
    >
    <label
      >操作证等级<select v-model="data.level">
        <option v-for="l in 3" :key="l" :value="l">L{{ l }}</option>
      </select></label
    >
    <label
      >培训凭证<textarea
        v-model="data.proof"
        required
        maxlength="300"
        placeholder="填写培训名称、合格证编号等核验信息"
      ></textarea>
    </label>
  </template>
  <template v-else-if="type === '审核申请'">
    <div class="hint">
      {{ row.name }} · L{{ row.level }} ·
      {{ row.scope_name ? row.scope_name + ' #' + row.equipment_id : '通用操作证' }}<br />{{
        row.proof
      }}
    </div>
    <label
      >审核结果<select v-model="data.decision">
        <option value="approved">通过</option>
        <option value="rejected">驳回</option>
      </select></label
    >
    <label>审核意见<textarea v-model="data.feedback" maxlength="200" required></textarea></label>
  </template>
  <template v-else-if="type === '登记违规'">
    <div class="hint">
      {{ row.owner }} · {{ row.name }} #{{ row.id }}<br />{{ row.day }}　{{ range(row) }}
    </div>
    <label>违规原因<textarea v-model="data.reason" maxlength="200" required></textarea></label>
    <label
      >停权天数（0 表示仅记录）<input
        v-model.number="data.days"
        type="number"
        min="0"
        max="90"
        required
    /></label>
  </template>
  <div class="hint" v-else-if="type === '撤销违规'">
    确认撤销 {{ row.name }} 的违规记录「{{ row.reason }}」？本条记录引起的限制将解除。
  </div>
  <template v-else-if="type.endsWith('仪器')">
    <fieldset>
      <legend>开放院系 · 已选 {{ data.departments.length }}</legend>
      <div class="choices">
        <label v-for="d in departments" :key="d.id"
          ><input type="checkbox" v-model="data.departments" :value="d.id" />{{ d.name }}</label
        >
      </div>
      <small v-if="!data.departments.length" class="warning"
        >未选院系，只有管理员能看到此仪器。</small
      >
      <small v-else-if="row">撤权会使该院系的候补失效，保留已确认的预约。</small>
    </fieldset>
    <label>仪器名称<input v-model="data.name" maxlength="60" required /></label>
    <div class="pair">
      <label>型号<input v-model="data.model" maxlength="60" required /></label>
      <label>房间<input v-model="data.room" maxlength="50" required /></label>
      <label>类别<input v-model="data.category" maxlength="30" required /></label>
      <label
        >要求等级<select v-model="data.level">
          <option v-for="l in 3" :key="l" :value="l">L{{ l }}</option>
        </select></label
      >
    </div>
    <label
      >证书类型<select v-model="data.specialized">
        <option :value="false">通用操作证</option>
        <option :value="true">本组仪器专项操作证</option>
      </select></label
    >
    <label>技术参数<textarea v-model="data.specs" maxlength="500" required></textarea></label>
    <div class="pair">
      <label
        >台数<input type="number" min="1" max="99" required v-model.number="data.quantity" /></label
      ><label
        >仪器状态<select v-model="data.state">
          <option v-for="s in ['online', 'maintenance', 'offline']" :key="s" :value="s">
            {{ states[s] }}
          </option>
        </select></label
      >
    </div>
    <small>同组共用型号、房间、状态与权限，按机号分配。扩容后会立即检查候补。</small>
  </template>
  <div v-else-if="type === '预约签到'" class="hint">
    确认已到达 {{ row.room }}，为 {{ row.name }} 的预约 #{{ row.id }} 签到？
  </div>
  <div v-else class="hint">
    <strong>{{ row.name }}</strong> · #{{ row.id }}（{{ row.quantity || 1 }} 台{{
      row.units?.length ? ' · ' + formatUnits(row.units) : ''
    }}）<br />{{ row.day }}　{{ range(row) }} · {{ row.owner }}<br />确认{{ type }}？{{
      type === '退出候补' ? '退出后再次申请需重新排队。' : '释放的时段会自动分配给符合条件的候补。'
    }}
  </div>
</template>
