require('dotenv').config()
const express = require('express')
const cors = require('cors')
const helmet = require('helmet')

const authRoutes = require('./src/routes/auth.routes')
const staffRoutes = require('./src/routes/staff.routes')
const applicationsRoutes = require('./src/routes/applications.routes')
const registrationsRoutes = require('./src/routes/registrations.routes')
const performanceRoutes = require('./src/routes/performance.routes')
const copyRoutes = require('./src/routes/copy.routes')
const unitsRoutes = require('./src/routes/units.routes')
const artistNotesRoutes = require('./src/routes/artist-notes.routes')
const verificationRoutes = require('./src/routes/verification.routes')
const googleProxyRoutes = require('./src/routes/google-proxy.routes')
const tasksRoutes = require('./src/routes/tasks.routes')
const requestsRoutes = require('./src/routes/requests.routes')
const workScheduleRegistrationsRoutes = require('./src/routes/work-schedule-registrations.routes')
const calendarRoutes = require('./src/routes/calendar.routes')

const app = express()
const PORT = process.env.PORT || 4000

const allowedOrigins = new Set([
  'https://dangkysudung.appa.org.vn',
  'https://dangkylichhen.appa.org.vn',
  'https://appa-cmc.vercel.app',
  'https://www.appacmc.cloud',
  'https://appacmc.cloud',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  ...(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
])

app.use(helmet())
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
}))
app.use(express.json())

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' })
})

app.use(verificationRoutes)
app.use(googleProxyRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/staff', staffRoutes)
app.use('/api/registrations', registrationsRoutes)
app.use('/api/performance-registrations', performanceRoutes)
app.use('/api/copy-registrations', copyRoutes)
app.use('/api/units', unitsRoutes)
app.use('/api/artist-notes', artistNotesRoutes)
app.use('/api/applications', applicationsRoutes)
app.use('/api/tasks', tasksRoutes)
app.use('/api/requests', requestsRoutes)
app.use('/api/work-schedule-registrations', workScheduleRegistrationsRoutes)
app.use('/api/calendar', calendarRoutes)

app.use((req, res) => {
  res.status(404).json({ message: 'Không tìm thấy đường dẫn' })
})

app.use((err, req, res, next) => {
  console.error(err)
  res.status(500).json({ message: 'Lỗi máy chủ nội bộ' })
})

app.listen(PORT, () => {
  console.log(`APPA CMC backend đang chạy tại http://localhost:${PORT}`)
})