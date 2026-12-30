<script setup>
import { ref } from 'vue'
import { Upload, Trash2 } from '@lucide/vue'
import Avatar from './Avatar.vue'
const props = defineProps({ user: Object, form: Object, busy: Boolean })
const picker = ref()
const reading = ref(false)
const error = ref('')
async function choose(event) {
  const file = event.target.files[0]
  if (!file) return
  event.target.value = ''
  error.value = ''
  props.form.values.image = undefined
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  ) {
    error.value = '请选择 5 MB 以内的 JPG、PNG 或 WebP 图片'
    return
  }
  reading.value = true
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
    const { width, height } = bitmap
    const side = Math.min(width, height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff4d9'
    ctx.fillRect(0, 0, 256, 256)
    ctx.drawImage(bitmap, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 256, 256)
    props.form.values.image = canvas.toDataURL('image/jpeg', 0.93).split(',')[1]
  } catch {
    error.value = '图片无法读取，请换一张图片'
  } finally {
    bitmap?.close()
    reading.value = false
  }
}
function remove() {
  error.value = ''
  props.form.values.image = null
}
</script>
<template>
  <div class="editor">
    <img
      v-if="form.values.image"
      :src="'data:image/jpeg;base64,' + form.values.image"
      alt="新头像预览"
    />
    <Avatar v-else :user="form.values.image === null ? { name: user.name } : user" />
    <small v-if="form.values.image === null">保存后将删除当前头像，恢复姓名首字。</small>
    <small v-else>支持 JPG、PNG、WebP，最大 5 MB。图片将居中裁剪。</small>
    <div class="inline">
      <input
        ref="picker"
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp"
        aria-label="头像文件"
        @change="choose"
      />
      <button type="button" :disabled="busy || reading" @click="picker.click()">
        <Upload />{{ reading ? '读取中…' : '选择图片' }}
      </button>
      <button
        v-if="user.avatar && form.values.image !== null"
        type="button"
        class="plain"
        :disabled="busy || reading"
        @click="remove"
      >
        <Trash2 />移除头像
      </button>
    </div>
    <div v-if="error" role="alert" class="error">{{ error }}</div>
  </div>
</template>
<style scoped>
.editor {
  display: grid;
  justify-items: center;
  gap: 16px;
  text-align: center;
  padding: 8px 0;
}
.editor .inline {
  justify-content: center;
}
.editor img,
.editor .avatar {
  width: 124px;
  height: 124px;
  border-radius: 50%;
  font-size: 44px;
  box-shadow:
    0 0 0 4px var(--bg),
    0 0 0 6px var(--amber-border);
}
.editor .plain {
  color: var(--red-ink);
}
</style>
