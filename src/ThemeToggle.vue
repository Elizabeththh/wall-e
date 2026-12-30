<script setup>
import { computed, ref, onUnmounted } from 'vue'
import { Moon, Sun } from '@lucide/vue'

const root = document.documentElement
const system = window.matchMedia('(prefers-color-scheme: dark)')
const dark = ref(root.dataset.theme === 'dark')
const label = computed(() => (dark.value ? '切换到浅色模式' : '切换到深色模式'))

function apply(value) {
  dark.value = value
  root.dataset.theme = value ? 'dark' : 'light'
}
function followSystem(event) {
  if (!root.hasAttribute('data-theme-manual')) apply(event.matches)
}
function toggle() {
  apply(!dark.value)
  root.setAttribute('data-theme-manual', '')
  try {
    localStorage.setItem('walle.theme', root.dataset.theme)
  } catch {}
}
system.addEventListener('change', followSystem)
onUnmounted(() => system.removeEventListener('change', followSystem))
</script>
<template>
  <button
    type="button"
    class="plain square theme-toggle"
    :aria-label="label"
    :title="label"
    @click="toggle"
  >
    <Sun v-if="dark" /><Moon v-else />
  </button>
</template>
