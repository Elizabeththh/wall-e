<script setup>
import { range, states } from './common'
const props = defineProps({ type: String, form: Object })
const data = props.form.values
const row = props.form.row
</script>
<template>
  <template v-if="type === '申请操作证'">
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
    <div class="hint">{{ row.name }} · L{{ row.level }} 操作证<br />{{ row.proof }}</div>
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
  <template v-else-if="type.endsWith('设备')">
    <label>设备名称<input v-model="data.name" maxlength="60" required /></label>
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
    <label>技术参数<textarea v-model="data.specs" maxlength="500" required></textarea></label>
    <label
      >设备状态<select v-model="data.state">
        <option v-for="s in ['online', 'maintenance', 'offline']" :key="s" :value="s">
          {{ states[s] }}
        </option>
      </select></label
    >
  </template>
  <div v-else class="hint">
    {{ row.owner }} · {{ row.name }} #{{ row.id }}<br />{{ row.day }}　{{ range(row) }}<br />确认{{
      type
    }}？释放的时段会自动分配给符合条件的候补。
  </div>
</template>
