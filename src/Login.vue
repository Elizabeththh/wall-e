<script setup>
import { ref } from 'vue'
import {
  Eye,
  EyeOff,
  ArrowRight,
  UserRound,
  LockKeyhole,
  CircleHelp,
  Clock3,
  CalendarDays,
  X,
  LoaderCircle,
  ArrowBigUp,
  Info,
} from '@lucide/vue'
import ThemeToggle from './ThemeToggle.vue'
import Brand from './Brand.vue'
defineProps({ busy: Boolean, error: String })
const emit = defineEmits(['login'])
const key = 'walle.account'
const account = ref('')
try {
  account.value = localStorage.getItem(key) || ''
} catch {}
const remember = ref(!!account.value)
const password = ref(''),
  reveal = ref(false),
  caps = ref(false),
  help = ref()
function login() {
  try {
    if (remember.value) localStorage.setItem(key, account.value)
    else localStorage.removeItem(key)
  } catch {}
  emit('login', { account: account.value, password: password.value })
}
function detectCaps(event) {
  caps.value = event.getModifierState('CapsLock')
}
</script>
<template>
  <section class="login">
    <div class="login-visual">
      <img class="hero-photo" src="/walle.webp" fetchpriority="high" alt="WALL-E 实验室预约助手" />
      <Brand />
      <div class="hero-text">
        <div class="eyebrow">LABORATORY BOOKING</div>
        <h1>精密仪器预约系统</h1>
        <div class="inline opening">
          <span><Clock3 />08:00 – 22:00 开放</span><span><CalendarDays />可预约未来 14 天</span>
        </div>
      </div>
    </div>
    <div class="login-side">
      <div class="login-tools">
        <ThemeToggle /><button class="plain help" type="button" @click="help.showModal()">
          <CircleHelp />登录帮助
        </button>
      </div>
      <form @submit.prevent="login">
        <div class="welcome">
          <h2>欢迎回来</h2>
          <p>请使用实验室账号登录</p>
        </div>
        <label
          >账号
          <span class="input-wrap"
            ><UserRound />
            <input
              v-model.trim="account"
              required
              maxlength="32"
              autocomplete="username"
              placeholder="请输入账号"
              :disabled="busy"
          /></span>
        </label>
        <label for="password">密码</label>
        <div class="input-wrap password">
          <LockKeyhole />
          <input
            id="password"
            v-model="password"
            required
            maxlength="64"
            autocomplete="current-password"
            @keydown="detectCaps"
            @keyup="detectCaps"
            @blur="caps = false"
            :disabled="busy"
            :type="reveal ? 'text' : 'password'"
            placeholder="请输入密码"
          />
          <button
            class="plain square"
            type="button"
            :aria-label="reveal ? '隐藏密码' : '显示密码'"
            :title="reveal ? '隐藏密码' : '显示密码'"
            @mousedown.prevent
            @click="reveal = !reveal"
          >
            <EyeOff v-if="reveal" /><Eye v-else />
          </button>
        </div>
        <small v-if="caps" class="warning inline"><ArrowBigUp />大写锁定已开启</small>
        <div class="between login-options">
          <label class="check"><input type="checkbox" v-model="remember" />记住账号</label>
          <button class="plain" type="button" @click="help.showModal()">忘记密码？</button>
        </div>
        <div role="alert" v-if="error" class="error">{{ error }}</div>
        <button class="primary login-submit" :disabled="busy">
          {{ busy ? '正在登录…' : '登录' }}<LoaderCircle class="spin" v-if="busy" /><ArrowRight
            v-else
          />
        </button>
        <small class="login-note">没有账号？请联系实验室管理员开通</small>
      </form>
      <div class="login-foot">WALL·E <span>/</span> 实验室设备管理平台</div>
    </div>
    <dialog ref="help" aria-labelledby="help-title" @click.self="help.close()">
      <div class="help-content">
        <div class="between">
          <h2 id="help-title">登录帮助</h2>
          <button class="plain square" aria-label="关闭" @click="help.close()"><X /></button>
        </div>
        <h3>如何获取账号？</h3>
        <p>
          向所在实验室管理员提供姓名和院系，领取账号与初始密码。登录后可在个人资料中申请操作证。
        </p>
        <h3>忘记密码或无法登录？</h3>
        <p>请检查大小写和输入法。仍无法登录时，请联系实验室管理员核实账号，切勿向他人发送密码。</p>
        <div class="hint inline"><Info />公共电脑请勿勾选「记住账号」。</div>
        <button class="primary" @click="help.close()">知道了</button>
      </div>
    </dialog>
  </section>
</template>
<style scoped>
.login {
  background: var(--bg);
  display: grid;
  grid-template-columns: 52% 1fr;
  min-height: 100dvh;
  padding: 18px;
}
.login-visual {
  isolation: isolate;
  position: relative;
  overflow: hidden;
  border-radius: 26px;
  background: #15151b;
  color: white;
  padding: clamp(30px, 4vw, 78px);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 560px;
}
.hero-photo,
.login-visual:after {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 47% 38%;
  z-index: -2;
}
.login-visual:after {
  content: '';
  z-index: -1;
  background: linear-gradient(
    180deg,
    #0b0f1973,
    transparent 24%,
    transparent 48%,
    #0d0d14d1 88%,
    #0d0d14f5
  );
}
.hero-text {
  padding-bottom: 2vh;
}
.eyebrow {
  display: flex;
  align-items: center;
  gap: 12px;
  color: #ffcd61;
  font-weight: 700;
  letter-spacing: 0.18em;
  font-size: 12px;
}
.eyebrow:before {
  content: '';
  width: 34px;
  height: 2px;
  background: currentColor;
}
h1 {
  font-size: clamp(36px, 3.6vw, 66px);
  margin: 14px 0 26px;
  letter-spacing: 0.015em;
}
.opening {
  color: #fffc;
  gap: 0;
}
.opening span {
  display: flex;
  gap: 9px;
  align-items: center;
  line-height: 1.2;
  font-size: 14px;
}
.opening span + span {
  padding-left: 20px;
  margin-left: 20px;
  border-left: 1px solid #fff6;
}
.login-side {
  position: relative;
  display: grid;
  place-items: center;
  padding: 80px 6%;
}
.login-side form {
  width: min(390px, 100%);
  gap: 22px;
}
.welcome {
  margin-bottom: 12px;
}
.welcome h2 {
  font-size: 34px;
  letter-spacing: 0.015em;
  line-height: 1.35;
}
.welcome p {
  color: var(--ink-muted);
  margin-top: 9px;
  font-size: 15px;
}
.login-side label {
  font-size: 14px;
}
.input-wrap input {
  width: 100%;
  height: 51px;
  padding-left: 46px;
  font-size: 15px;
}
.password {
  margin-top: -14px;
}
.password input {
  padding-right: 48px;
}
.password button {
  position: absolute;
  right: 6px;
  top: 6px;
}
.login-side .plain {
  color: var(--ink-muted);
  font-size: 14px;
}
.login-options {
  margin-top: -7px;
}
.login-options .plain {
  padding: 0;
  min-height: 28px;
}
.login-options .plain:hover {
  color: var(--ink);
  background: none;
  text-decoration: underline;
}
.login-options .check {
  font-weight: 450;
  color: var(--ink-muted);
}
.login-submit {
  height: 52px;
  font-size: 16px;
  gap: 12px;
}
.login-note {
  text-align: center;
  font-size: 14px;
}
.login-tools {
  display: flex;
  align-items: center;
  position: absolute;
  top: 15px;
  right: 16px;
}
.login-foot {
  position: absolute;
  bottom: 20px;
  color: var(--ink-subtle);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.04em;
}
.login-foot span {
  margin-inline: 7px;
  color: #c5c8d1;
}
.help-content {
  padding: 28px;
  display: grid;
  gap: 12px;
}
.help-content h3 {
  margin-top: 8px;
}
.help-content p {
  line-height: 1.85;
  color: var(--ink-muted);
}
@media (max-width: 920px) {
  .login {
    grid-template-columns: 46% 1fr;
  }
  .login-visual {
    padding: 26px;
  }
  .opening {
    gap: 14px;
    flex-direction: column;
    align-items: flex-start;
  }
  .opening span + span {
    padding: 0;
    margin: 0;
    border: 0;
  }
  h1 {
    font-size: 28px;
  }
}
@media (max-width: 720px) {
  .login {
    display: flex;
    flex-direction: column;
    padding: 0;
  }
  .login-visual {
    min-height: 0;
    height: clamp(175px, 31dvh, 280px);
    border-radius: 0;
    padding: 20px 24px;
  }
  .hero-photo {
    object-position: 50% 24%;
  }
  .hero-text {
    padding: 0;
  }
  .eyebrow,
  .opening {
    display: none;
  }
  h1 {
    font-size: 23px;
    margin: 0;
  }
  .login-side {
    padding: 32px 26px 62px;
    flex: 1;
    align-items: start;
  }
  .welcome h2 {
    font-size: 26px;
  }
  .welcome {
    margin-bottom: 3px;
  }
  .login-side form {
    gap: 18px;
    max-width: 440px;
    width: 100%;
  }
  .password {
    margin-top: -10px;
  }
  .login-tools {
    right: 16px;
    top: 32px;
    z-index: 1;
  }
  .login-side .help {
    font-size: 13px;
  }
  .login-foot {
    bottom: 15px;
  }
}
</style>
