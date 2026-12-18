const express = require('express')
const store = require('../data/store')
const supabase = require('../data/supabaseClient')
const { verifyToken, requireEditPermission } = require('../middleware/auth')

const router = express.Router()

const EVENT_TYPES = ['work_schedule', 'task_deadline', 'application_expiry', 'payment_due', 'meeting', 'custom']
const EVENT_STATUSES = ['pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'overdue']

function readText(body, key, maxLength = 500) {
  const value = body[key]
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLength)
}

function readDate(body, key) {
  const value = body[key]
  if (!value) return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null
  }
  return value
}

function readTime(value) {
  if (!value) return null
  if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return null
  return value
}

function readReminderDays(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((d) => Number.isInteger(d) && d > 0 && d <= 365))].slice(0, 10)
}

function readCalendarEventPayload(body, { partial = false } = {}) {
  const event = {}

  if (!partial || body.title !== undefined) {
    event.title = readText(body, 'title', 300)
    if (!event.title && !partial) return { error: 'Thiếu tiêu đề sự kiện' }
  }

  if (!partial || body.description !== undefined) {
    event.description = readText(body, 'description', 2000)
  }

  if (!partial || body.eventType !== undefined) {
    const eventType = readText(body, 'eventType', 30)
    if (!EVENT_TYPES.includes(eventType)) return { error: 'Loại sự kiện không hợp lệ' }
    event.event_type = eventType
  }

  if (!partial || body.status !== undefined) {
    const status = readText(body, 'status', 30) || 'pending'
    if (!EVENT_STATUSES.includes(status)) return { error: 'Trạng thái không hợp lệ' }
    event.status = status
  }

  if (!partial || body.startDate !== undefined) {
    event.start_date = readDate(body, 'startDate')
    if (!event.start_date && !partial) return { error: 'Ngày bắt đầu không hợp lệ' }
  }

  if (!partial || body.endDate !== undefined) {
    event.end_date = readDate(body, 'endDate')
    if (event.end_date === null && body.endDate !== undefined && body.endDate !== '') {
      return { error: 'Ngày kết thúc không hợp lệ' }
    }
  }

  if (!partial || body.startTime !== undefined) {
    event.start_time = readTime(body.startTime)
    if (event.start_time === null && body.startTime !== undefined && body.startTime !== '') {
      return { error: 'Giờ bắt đầu không hợp lệ' }
    }
  }

  if (!partial || body.endTime !== undefined) {
    event.end_time = readTime(body.endTime)
    if (event.end_time === null && body.endTime !== undefined && body.endTime !== '') {
      return { error: 'Giờ kết thúc không hợp lệ' }
    }
  }

  if (!partial || body.allDay !== undefined) {
    event.all_day = Boolean(body.allDay)
  }

  if (!partial || body.location !== undefined) {
    event.location = readText(body, 'location', 500)
  }

  if (!partial || body.relatedId !== undefined) {
    event.related_id = readText(body, 'relatedId', 100) || null
  }

  if (!partial || body.relatedType !== undefined) {
    event.related_type = readText(body, 'relatedType', 50) || null
  }

  if (!partial || body.assigneeId !== undefined) {
    event.assignee_id = readText(body, 'assigneeId', 100) || null
  }

  if (!partial || body.color !== undefined) {
    event.color = readText(body, 'color', 7) || null
  }

  if (!partial || body.reminderDays !== undefined) {
    event.reminder_days = readReminderDays(body.reminderDays)
  }

  return { event }
}

function buildStats(rows = []) {
  const today = new Date().toISOString().slice(0, 10)
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)

  return {
    total: rows.length,
    today: rows.filter((e) => e.start_date === today).length,
    tomorrow: rows.filter((e) => e.start_date === tomorrow).length,
    thisWeek: rows.filter((e) => e.start_date >= today && e.start_date <= nextWeek).length,
    thisMonth: rows.filter((e) => e.start_date >= today && e.start_date <= nextMonth).length,
    overdue: rows.filter((e) => e.start_date < today && e.status !== 'completed' && e.status !== 'cancelled').length,
    byType: EVENT_TYPES.reduce((acc, type) => {
      acc[type] = rows.filter((e) => e.event_type === type).length
      return acc
    }, {}),
    byStatus: EVENT_STATUSES.reduce((acc, status) => {
      acc[status] = rows.filter((e) => e.status === status).length
      return acc
    }, {}),
    byAssignee: rows.reduce((acc, e) => {
      if (e.assignee_id) {
        acc[e.assignee_id] = (acc[e.assignee_id] || 0) + 1
      }
      return acc
    }, {}),
  }
}

// GET /api/calendar/stats
router.get('/stats', verifyToken, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('calendar_events')
      .select('event_type, status, start_date, assignee_id')
    if (error) throw error

    res.json({ stats: buildStats(data || []) })
  } catch (err) {
    console.error('Lỗi thống kê lịch:', err)
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ' })
  }
})

// GET /api/calendar/upcoming
router.get('/upcoming', verifyToken, async (req, res) => {
  try {
    const days = Math.max(1, Math.min(365, parseInt(req.query.days, 10) || 7))
    const startDate = new Date().toISOString().slice(0, 10)
    const endDate = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)

    const { data, error } = await supabase
      .from('calendar_events')
      .select(`
        *,
        assignee:staff!assignee_id (id, name, email, phone)
      `)
      .gte('start_date', startDate)
      .lte('start_date', endDate)
      .neq('status', 'completed')
      .neq('status', 'cancelled')
      .order('start_date', { ascending: true })
      .order('start_time', { ascending: true })
    if (error) throw error

    res.json({ events: data || [] })
  } catch (err) {
    console.error('Lỗi lấy sự kiện sắp tới:', err)
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ' })
  }
})

// GET /api/calendar/events
router.get('/events', verifyToken, async (req, res) => {
  try {
    const { view, date, startDate, endDate, eventType, status, assigneeId, search } = req.query

    let query = supabase.from('calendar_events').select(`
      *,
      assignee:staff!assignee_id (id, name, email, phone)
    `)

    if (view === 'day' && date) {
      query = query.eq('start_date', date)
    } else if (view === 'month' && date) {
      const [year, month] = date.split('-').map(Number)
      const start = new Date(Date.UTC(year, month - 1, 1))
      const end = new Date(Date.UTC(year, month, 1))
      query = query
        .gte('start_date', start.toISOString().slice(0, 10))
        .lt('start_date', end.toISOString().slice(0, 10))
    } else if (view === 'year' && date) {
      const year = parseInt(date, 10)
      const start = new Date(Date.UTC(year, 0, 1))
      const end = new Date(Date.UTC(year + 1, 0, 1))
      query = query
        .gte('start_date', start.toISOString().slice(0, 10))
        .lt('start_date', end.toISOString().slice(0, 10))
    } else if (startDate && endDate) {
      query = query.gte('start_date', startDate).lte('start_date', endDate)
    }

    if (eventType) query = query.eq('event_type', eventType)
    if (status) query = query.eq('status', status)
    if (assigneeId) query = query.eq('assignee_id', assigneeId)
    if (search) query = query.ilike('title', `%${search}%`)

    query = query.order('start_date', { ascending: true }).order('start_time', { ascending: true })

    const { data, error } = await query
    if (error) throw error

    const rows = data || []
    res.json({ events: rows, notifications: buildStats(rows) })
  } catch (err) {
    console.error('Lỗi lấy lịch sự kiện:', err)
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ khi lấy lịch sự kiện' })
  }
})

// GET /api/calendar/events/:id
router.get('/events/:id', verifyToken, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('calendar_events')
      .select(`
        *,
        assignee:staff!assignee_id (id, name, email, phone)
      `)
      .eq('id', req.params.id)
      .maybeSingle()
    if (error) throw error
    if (!data) return res.status(404).json({ message: 'Không tìm thấy sự kiện' })
    res.json({ event: data })
  } catch (err) {
    console.error('Lỗi lấy chi tiết sự kiện:', err)
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ' })
  }
})

// POST /api/calendar/events
router.post('/events', verifyToken, requireEditPermission, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const { event, error: payloadError } = readCalendarEventPayload(body)
    if (payloadError) return res.status(400).json({ message: payloadError })

    if (event.assignee_id && !(await store.findStaffById(event.assignee_id))) {
      return res.status(400).json({ message: 'Người phụ trách không hợp lệ' })
    }

    const { data: existingMax, error: maxError } = await supabase
      .from('calendar_events')
      .select('id')
    if (maxError) throw maxError

    const maxNum = (existingMax || []).reduce((max, e) => {
      const num = parseInt(String(e.id).replace('CAL', ''), 10)
      return Number.isNaN(num) ? max : Math.max(max, num)
    }, 0)
    const newId = `CAL${String(maxNum + 1).padStart(4, '0')}`

    const insertRow = {
      id: newId,
      title: event.title,
      description: event.description,
      event_type: event.event_type || 'custom',
      status: event.status || 'pending',
      start_date: event.start_date,
      end_date: event.end_date || event.start_date,
      start_time: event.start_time,
      end_time: event.end_time,
      all_day: event.all_day !== undefined ? event.all_day : true,
      location: event.location,
      related_id: event.related_id,
      related_type: event.related_type,
      assignee_id: event.assignee_id,
      created_by: req.user.id,
      color: event.color,
      reminder_days: event.reminder_days || [],
    }

    const { data, error } = await supabase
      .from('calendar_events')
      .insert(insertRow)
      .select(`
        *,
        assignee:staff!assignee_id (id, name, email, phone)
      `)
      .single()
    if (error) throw error

    res.status(201).json({ event: data })
  } catch (err) {
    console.error('Lỗi tạo sự kiện:', err)
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ khi tạo sự kiện' })
  }
})

// PATCH /api/calendar/events/:id
router.patch('/events/:id', verifyToken, requireEditPermission, async (req, res) => {
  try {
    const existing = await supabase
      .from('calendar_events')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle()
    if (!existing.data) return res.status(404).json({ message: 'Không tìm thấy sự kiện' })

    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const { event, error: payloadError } = readCalendarEventPayload(body, { partial: true })
    if (payloadError) return res.status(400).json({ message: payloadError })

    if (event.assignee_id && !(await store.findStaffById(event.assignee_id))) {
      return res.status(400).json({ message: 'Người phụ trách không hợp lệ' })
    }

    const FIELDS = [
      'title',
      'description',
      'event_type',
      'status',
      'start_date',
      'end_date',
      'start_time',
      'end_time',
      'all_day',
      'location',
      'related_id',
      'related_type',
      'assignee_id',
      'color',
      'reminder_days',
    ]
    const updateRow = {}
    for (const field of FIELDS) {
      if (event[field] !== undefined) updateRow[field] = event[field]
    }

    if (Object.keys(updateRow).length === 0) {
      return res.json({ event: existing.data })
    }

    const { data, error } = await supabase
      .from('calendar_events')
      .update(updateRow)
      .eq('id', req.params.id)
      .select(`
        *,
        assignee:staff!assignee_id (id, name, email, phone)
      `)
      .single()
    if (error) throw error

    res.json({ event: data })
  } catch (err) {
    console.error('Lỗi cập nhật sự kiện:', err)
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ khi cập nhật sự kiện' })
  }
})

// DELETE /api/calendar/events/:id
router.delete('/events/:id', verifyToken, requireEditPermission, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('calendar_events')
      .delete()
      .eq('id', req.params.id)
      .select('id')
      .maybeSingle()
    if (error) throw error
    if (!data) return res.status(404).json({ message: 'Không tìm thấy sự kiện' })
    res.json({ ok: true })
  } catch (err) {
    console.error('Lỗi xóa sự kiện:', err)
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ khi xóa sự kiện' })
  }
})

module.exports = router