<script setup>
import { ref } from 'vue'
import { Eye, EyeOff, ArrowRight } from '@lucide/vue'
defineProps({ busy: Boolean, error: String })
const emit = defineEmits(['login'])
const account = ref(''),
  password = ref(''),
  reveal = ref(false)
</script>
<template>
  <section class="login">
    <div class="login-visual">
      <img src="/walle.webp" width="500" height="500" alt="WALL-E 实验室预约助手" />
    </div>
    <form @submit.prevent="emit('login', { account, password })">
      <div>
        <h1>账号登录</h1>
        <p>登录后查看本院系开放的仪器与预约时段。</p>
      </div>
      <label
        >账号<input
          v-model.trim="account"
          required
          maxlength="32"
          autocomplete="username"
          placeholder="请输入账号"
      /></label>
      <div class="password">
        <label
          >密码<input
            v-model="password"
            required
            maxlength="64"
            autocomplete="current-password"
            :type="reveal ? 'text' : 'password'"
            placeholder="请输入密码"
        /></label>
        <button
          type="button"
          :aria-label="reveal ? '隐藏密码' : '显示密码'"
          @click="reveal = !reveal"
        >
          <EyeOff v-if="reveal" /><Eye v-else />
        </button>
      </div>
      <div role="alert" v-if="error" class="error">{{ error }}</div>
      <button class="primary" :disabled="busy">
        {{ busy ? '正在登录…' : '登录' }}<ArrowRight />
      </button>
      <small>没有账号？请联系管理员开通。</small>
    </form>
  </section>
</template>
