<script setup>
defineProps({ user: Object })
</script>
<template>
  <span class="avatar">
    <img v-if="user.avatar" :src="'/api/avatar/' + user.avatar" alt="" />
    <template v-else>{{ user.name.slice(0, 1) }}</template>
  </span>
</template>
<style scoped>
img {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  object-fit: cover;
}
</style>
