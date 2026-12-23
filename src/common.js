export const hours = Array.from({ length: 14 }, (_, i) => 8 + i)
export const time = (h) => String(h).padStart(2, '0') + ':00'
export const range = (b) => time(b.start) + ' – ' + time(b.end)
export const states = {
  upcoming: '待签到',
  open: '可签到',
  present: '已签到',
  missed: '超时未签到',
  online: '开放预约',
  maintenance: '维护中',
  offline: '已停用',
  waiting: '候补中',
  confirmed: '已预约',
  cancelled: '已取消',
  running: '使用中',
  completed: '已完成',
  expired: '候补已过期',
  invalid: '候补已失效',
  approved: '已通过',
  rejected: '未通过',
}
export function shift(day, n) {
  const d = new Date(day + 'T00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export function weekday(day) {
  return '周' + '日一二三四五六'[new Date(day + 'T00:00Z').getUTCDay()]
}
export function formatUnits(units) {
  if (!units?.length) return ''
  return units.map((u) => u + ' 号机').join('、')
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
  if (!board || !device) return { free: 0, freeUnits: [], mine: false, past: false }
  const slots = board.slots.filter(
    (s) => s.equipment_id === device.id && s.start < end && s.end > start,
  )
  const taken = new Set(slots.map((s) => s.unit))
  const freeUnits = []
  for (let u = 1; u <= device.quantity; u++) {
    if (!taken.has(u)) freeUnits.push(u)
  }
  return {
    free: freeUnits.length,
    freeUnits,
    maintenance: slots.filter((s) => s.maintenance).length,
    mine: slots.some((s) => s.mine),
    past: board.today === board.day && start <= board.hour,
  }
}
