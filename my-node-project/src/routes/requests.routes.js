const express = require('express')
const store = require('../data/store')
const { verifyToken, requireEditPermission } = require('../middleware/auth')

const router = express.Router()
const TYPES = ['leave', 'late', 'provision', 'attendance', 'advance', 'expense']

function text(body, key, maxLength) {
  return typeof body[key] === 'string' ? body[key].trim().slice(0, maxLength) : ''
}

function readDate(value) {
  if (!value) return ''
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value
}

router.use(verifyToken)

router.get('/', async (req, res) => {
  res.json({ requests: await store.getRequests() })
})

router.post('/', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const type = text(body, 'type', 30)
  const title = text(body, 'title', 200)
  const description = text(body, 'description', 4000)
  const startDate = readDate(body.startDate)
  const endDate = readDate(body.endDate)
  const amount = Number(body.amount)

  if (!TYPES.includes(type)) return res.status(400).json({ message: 'Loại yêu cầu không hợp lệ' })
  if (!title) return res.status(400).json({ message: 'Thiếu tiêu đề yêu cầu' })
  if (!description) return res.status(400).json({ message: 'Vui lòng nhập nội dung yêu cầu' })
  if (startDate === null || endDate === null) return res.status(400).json({ message: 'Ngày không hợp lệ' })
  if (startDate && endDate && endDate < startDate) {
    return res.status(400).json({ message: 'Ngày kết thúc phải sau ngày bắt đầu' })
  }
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000000000) {
    return res.status(400).json({ message: 'Số tiền không hợp lệ' })
  }

  const staff = await store.findStaffById(req.user.id)
  const request = await store.createRequest({
    id: await store.nextRequestId(),
    type,
    title,
    description,
    requesterId: req.user.id,
    requesterName: staff?.name || req.user.name || 'Nhân viên',
    startDate,
    endDate,
    amount,
  })
  res.status(201).json({ request })
})

router.patch('/:id/review', requireEditPermission, async (req, res) => {
  const existing = await store.findRequestById(req.params.id)
  if (!existing) return res.status(404).json({ message: 'Không tìm thấy yêu cầu' })
  if (existing.status !== 'pending') {
    return res.status(409).json({ message: 'Yêu cầu này đã được xử lý' })
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {}
  if (!['approved', 'rejected'].includes(body.status)) {
    return res.status(400).json({ message: 'Kết quả duyệt không hợp lệ' })
  }

  const note = text(body, 'note', 2000)
  if (body.status === 'rejected' && !note) {
    return res.status(400).json({ message: 'Vui lòng nhập lý do từ chối' })
  }

  const reviewer = await store.findStaffById(req.user.id)
  const request = await store.reviewRequest(existing.id, {
    status: body.status,
    note,
    reviewerId: req.user.id,
    reviewerName: reviewer?.name || req.user.name || 'Người duyệt',
  })
  if (!request) return res.status(409).json({ message: 'Yêu cầu vừa được người khác xử lý' })
  res.json({ request })
})

module.exports = router
