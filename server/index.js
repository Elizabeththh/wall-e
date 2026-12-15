import express from 'express'
import { createApp } from './app.js'
import { database } from './db.js'

const pool = database()
await pool.query('SELECT id FROM equipment LIMIT 1')
const app = createApp(pool)
if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite')
  const vite = await createServer({ server: { middlewareMode: true } })
  app.use(vite.middlewares)
} else {
  app.use(express.static('dist'))
}
const port = Number(process.env.PORT || 3000)
app.listen(port, process.env.HOST || '127.0.0.1', () =>
  console.log(`WALL-E http://localhost:${port}`),
)
