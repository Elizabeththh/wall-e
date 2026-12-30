<script setup>
import { Camera, Building2, Radio, BadgeCheck, Check } from '@lucide/vue'
import Avatar from './Avatar.vue'
import Brand from './Brand.vue'
defineProps({ user: Object })
defineEmits(['edit'])
</script>
<template>
  <section class="passes" aria-label="实验室身份与资质">
    <div class="pass">
      <svg class="engraving" viewBox="0 0 600 240" preserveAspectRatio="none" aria-hidden="true">
        <path
          v-for="n in 42"
          :key="n"
          :d="`M 60 ${350 - n * 4} C 350 ${200 + n * 6} 360 ${-115 + n * 10} 660 ${80 - n * 5}`"
        />
      </svg>
      <div class="between pass-header">
        <Brand /><span>LAB ID <Radio /></span>
      </div>
      <div class="owner">
        <button class="edit-avatar" aria-label="编辑头像" title="编辑头像" @click="$emit('edit')">
          <Avatar :user="user" /><Camera />
        </button>
        <div>
          <h2>{{ user.name }}</h2>
          <span>{{ user.admin ? '系统管理员' : '实验室成员' }}</span>
        </div>
      </div>
      <div class="between pass-meta">
        <span><Building2 />{{ user.department }}</span>
        <span
          >账号 <b>{{ user.account }}</b></span
        >
      </div>
    </div>
    <div class="panel certification">
      <div class="cert-top">
        <div>
          <span>通用资质</span>
          <h2>{{ user.level ? 'L' + user.level + ' 操作证' : '暂无有效操作证' }}</h2>
          <p>
            {{
              user.level
                ? '可操作授权范围内 L' + user.level + ' 及以下通用仪器'
                : '完成培训后可申请通用操作证'
            }}
          </p>
        </div>
        <div v-if="user.level" class="seal" aria-hidden="true"><BadgeCheck /></div>
      </div>
      <div class="steps" aria-hidden="true">
        <span v-for="n in 3" :key="n" :class="{ active: user.level >= n }"
          ><Check v-if="user.level >= n" />L{{ n }}</span
        >
      </div>
    </div>
  </section>
</template>
<style scoped>
.passes {
  display: grid;
  grid-template-columns: 1.1fr 1fr;
  gap: 20px;
  margin-bottom: 24px;
}
.pass,
.certification {
  padding: 24px 30px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 24px;
  overflow-wrap: anywhere;
  min-width: 0;
}
.pass {
  isolation: isolate;
  position: relative;
  overflow: hidden;
  border-radius: 18px;
  background:
    radial-gradient(ellipse at 104% 85%, #b57916aa, transparent 54%),
    linear-gradient(120deg, #1d1d20, #302f2c 62%, #50432b);
  color: white;
  box-shadow: 0 6px 18px #231b0c14;
}
.engraving {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: #ffd36e;
  stroke-width: 0.85;
  mask-image: linear-gradient(105deg, transparent 30%, black 65%, #0005);
  opacity: 0.56;
  z-index: -1;
}
.pass-header :deep(.brand) {
  font-size: 18px;
  gap: 7px;
  letter-spacing: -0.5px;
}
.pass-header :deep(img) {
  width: 26px;
  height: 26px;
}
.pass-header > span:last-child,
.pass-meta span,
.owner {
  display: flex;
  gap: 9px;
  align-items: center;
}
.pass-header > span:last-child {
  font-size: 11px;
  letter-spacing: 0.18em;
  color: #ffda89;
  font-weight: 650;
}
.owner {
  gap: 20px;
}
.owner h2 {
  font-size: 26px;
  letter-spacing: 0.035em;
  margin-bottom: 4px;
}
.owner span {
  color: #e2dfd7;
  font-size: 13px;
}
.edit-avatar {
  position: relative;
  flex: none;
  border-radius: 50%;
  border: 3px solid #ffffff8c;
  padding: 0;
  background: #fff2;
}
.edit-avatar .avatar {
  width: 76px;
  height: 76px;
  font-size: 30px;
  color: #432b01;
  background: linear-gradient(145deg, #fff2c1, #ffbf32);
}
.edit-avatar svg {
  position: absolute;
  bottom: -2px;
  right: -3px;
  width: 30px;
  height: 30px;
  background: var(--brand-accent);
  color: var(--on-accent);
  padding: 5px;
  border: 2px solid #292826;
  border-radius: 50%;
}
.edit-avatar:hover {
  box-shadow: 0 0 0 3px var(--brand-accent);
}
.pass-meta {
  border-top: 1px solid #fff3;
  padding-top: 16px;
  color: #eeeae0;
}
.pass-meta b {
  font-weight: 600;
  color: white;
  letter-spacing: 0.04em;
  overflow-wrap: anywhere;
  min-width: 0;
}
.pass-meta span {
  min-width: 0;
}
.certification {
  background: radial-gradient(circle at 89% 24%, var(--amber-soft), transparent 45%), var(--bg);
  justify-content: space-evenly;
}
.cert-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  color: var(--ink-muted);
  font-size: 14px;
}
.cert-top h2 {
  font-size: 26px;
  color: var(--ink);
  margin: 7px 0;
}
.seal {
  display: grid;
  place-items: center;
  width: 92px;
  aspect-ratio: 1;
  flex: none;
  border-radius: 50%;
  background: linear-gradient(135deg, #fff5ba, #ffc541 45%, #ffaf19 70%, #ffe5a1);
  border: 3px solid #ffe5a1;
  outline: 1px dashed #df9f29;
  outline-offset: 5px;
  box-shadow: 0 8px 18px #a86a0026;
  transform: rotate(10deg);
  color: #754408;
}
.seal svg {
  width: 60%;
  height: 60%;
  stroke-width: 1.5;
}
.steps {
  display: flex;
  gap: 8px;
}
.steps span {
  flex: 1;
  display: flex;
  gap: 4px;
  justify-content: center;
  align-items: center;
  color: var(--ink-subtle);
  padding: 10px 0 0;
  border-top: 5px solid var(--surface-muted);
  font-size: 13px;
  font-weight: 650;
}
.steps .active {
  border-color: var(--brand-accent);
  color: var(--amber-ink);
}
.steps svg {
  width: 15px;
  height: 15px;
  stroke-width: 2.5;
}
@media (max-width: 940px) {
  .pass,
  .certification {
    padding: 20px;
    gap: 18px;
  }
  .seal {
    width: 64px;
  }
  .cert-top h2 {
    font-size: 21px;
  }
}
@media (max-width: 740px) {
  .passes {
    grid-template-columns: 1fr;
    gap: 14px;
    margin-bottom: 16px;
  }
  .edit-avatar .avatar {
    width: 60px;
    height: 60px;
  }
  .owner h2 {
    font-size: 22px;
  }
  .cert-top p,
  .pass-meta {
    font-size: 13px;
  }
  .steps span {
    padding-top: 5px;
  }
}
</style>
