export const hours = Array.from({ length: 14 }, (_, i) => 8 + i)
export const time = (h) => String(h).padStart(2, '0') + ':00'
export const range = (b) => time(b.start) + ' – ' + time(b.end)
export const states = {
  online: '开放预约',
  maintenance: '维护中',
  offline: '已停用',
  waiting: '候补中',
  confirmed: '已预约',
  cancelled: '已取消',
  running: '使用中',
  completed: '已完成',
  expired: '候补过期',
  invalid: '资格失效',
  approved: '已通过',
  rejected: '已驳回',
}
export function shift(day, n) {
  const d = new Date(day + 'T00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const stamp = (s) =>
  new Date(s).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
export async function api(path, body) {
  const response = await fetch(
    '/api' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {},
  )
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status })
  return data
}

export function availability(board, device, start, end) {
  const slots = board.slots.filter(
    (s) => s.equipment_id === device.id && s.start < end && s.end > start,
  )
  const free = device.quantity - new Set(slots.map((s) => s.unit)).size
  return {
    free,
    mine: slots.some((s) => s.mine),
    past: board.today === board.day && start <= board.hour,
  }
}
