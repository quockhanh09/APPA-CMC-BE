const express = require('express')
const store = require('../data/store')
const { verifyToken, requireEditPermission } = require('../middleware/auth')

const router = express.Router()
const STATUSES = ['backlog', 'check_link', 'check_link_data', 'contract_signing', 'system_entry', 'completed']
const PRIORITIES = ['low', 'medium', 'high', 'urgent']

function readText(body, key, maxLength = 500) {
  const value = body[key]
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

function readIsoDate(value) {
  if (!value) return ''
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return value
}

function readTags(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value
    .filter((tag) => typeof tag === 'string')
    .map((tag) => tag.trim().slice(0, 40))
    .filter(Boolean))].slice(0, 8)
}

function readChecklist(value) {
  if (!Array.isArray(value)) return []
  return value.slice(0, 30).flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 300) : ''
    if (!title) return []
    return [{
      id: typeof item.id === 'string' && item.id ? item.id.slice(0, 80) : `${Date.now()}-${Math.random()}`,
      title,
      completed: Boolean(item.completed),
    }]
  })
}

function readTaskPayload(body, { partial = false } = {}) {
  const task = {}

  if (!partial || body.title !== undefined) {
    task.title = readText(body, 'title', 300)
    if (!task.title) return { error: 'Thiếu tên nhiệm vụ' }
  }

  if (!partial || body.description !== undefined) {
    task.description = readText(body, 'description', 4000)
  }
  if (!partial || body.status !== undefined) {
    const status = readText(body, 'status', 30) || 'backlog'
    if (!STATUSES.includes(status)) return { error: 'Trạng thái nhiệm vụ không hợp lệ' }
    task.status = status
  }
  if (!partial || body.priority !== undefined) {
    const priority = readText(body, 'priority', 30) || 'medium'
    if (!PRIORITIES.includes(priority)) return { error: 'Mức ưu tiên không hợp lệ' }
    task.priority = priority
  }
  if (!partial || body.dueDate !== undefined) {
    task.dueDate = readIsoDate(body.dueDate)
    if (task.dueDate === null) return { error: 'Hạn hoàn thành không hợp lệ' }
  }
  if (!partial || body.assigneeId !== undefined) {
    task.assigneeId = readText(body, 'assigneeId', 100) || null
  }
  if (!partial || body.tags !== undefined) task.tags = readTags(body.tags)
  if (!partial || body.checklist !== undefined) task.checklist = readChecklist(body.checklist)

  return { task }
}

router.use(verifyToken)

router.get('/', async (req, res) => {
  const [tasks, staff] = await Promise.all([store.getTasks(), store.getTaskAssignees()])
  res.json({ tasks, staff })
})

router.post('/', requireEditPermission, async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const { task, error } = readTaskPayload(body)
  if (error) return res.status(400).json({ message: error })

  if (task.assigneeId && !(await store.findStaffById(task.assigneeId))) {
    return res.status(400).json({ message: 'Người được giao không hợp lệ' })
  }

  const created = await store.createTask({
    ...task,
    id: await store.nextTaskId(),
    createdBy: req.user.id,
  })
  res.status(201).json({ task: created })
})

router.patch('/:id', requireEditPermission, async (req, res) => {
  const existing = await store.findTaskById(req.params.id)
  if (!existing) return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ' })

  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const { task, error } = readTaskPayload(body, { partial: true })
  if (error) return res.status(400).json({ message: error })

  if (task.assigneeId && !(await store.findStaffById(task.assigneeId))) {
    return res.status(400).json({ message: 'Người được giao không hợp lệ' })
  }

  res.json({ task: await store.updateTask(existing.id, task) })
})

router.post('/:id/comments', async (req, res) => {
  const existing = await store.findTaskById(req.params.id)
  if (!existing) return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ' })

  const text = readText(req.body || {}, 'text', 4000)
  if (!text) return res.status(400).json({ message: 'Nội dung bình luận không được để trống' })

  const author = await store.findStaffById(req.user.id)
  const comment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    text,
    authorId: req.user.id,
    authorName: author?.name || req.user.name || 'Nhân viên',
    createdAt: new Date().toISOString(),
  }
  const comments = [...(existing.comments || []), comment].slice(-100)
  res.status(201).json({ task: await store.updateTask(existing.id, { comments }), comment })
})

router.delete('/:id', requireEditPermission, async (req, res) => {
  if (!(await store.deleteTask(req.params.id))) {
    return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ' })
  }
  res.json({ ok: true })
})

module.exports = router

