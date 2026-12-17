const express = require('express')
const store = require('../data/store')
const { verifyToken } = require('../middleware/auth')

const router = express.Router()

function readText(body, key, maxLength = 500) {
  const value = body[key]
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLength)
}

// POST /api/work-schedule-registrations — công khai, dùng bởi form đăng ký lịch (Dangky frontend)
router.post('/', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {}

    const id = readText(body, 'id', 80).toUpperCase() || await store.nextWorkScheduleRegistrationId()
    const bookingDate = readText(body, 'bookingDate', 100)
    const timeSlot = readText(body, 'timeSlot', 50)
    const artistName = readText(body, 'artistName', 200)
    const stageName = readText(body, 'stageName', 200)
    const snsAccount = readText(body, 'snsAccount', 200)
    const musicChannel = readText(body, 'musicChannel', 200)
    const phone = readText(body, 'phone', 40)
    const email = readText(body, 'email', 254)

    if (!bookingDate || !timeSlot || !artistName || !stageName || !phone) {
      return res.status(400).json({ message: 'Thiếu thông tin bắt buộc' })
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Email không hợp lệ' })
    }

    const created = await store.createWorkScheduleRegistration({
      id,
      bookingDate,
      timeSlot,
      artistName,
      stageName,
      snsAccount,
      musicChannel,
      phone,
      email,
      status: 'pending',
    })
    if (!created) {
      return res.status(409).json({ message: 'Mã đăng ký đã tồn tại' })
    }
    return res.status(201).json({ registration: created })
  } catch (err) {
    console.error('Lỗi tạo đăng ký lịch:', err)
    return res.status(500).json({ message: 'Lỗi máy chủ nội bộ khi tạo đăng ký lịch' })
  }
})

// GET /api/work-schedule-registrations — chỉ nhân sự CMS đã đăng nhập
router.get('/', verifyToken, async (req, res) => {
  const registrations = await store.getWorkScheduleRegistrations()
  res.json({ registrations })
})

// PATCH /api/work-schedule-registrations/:id/status — cập nhật trạng thái (confirm/cancel)
router.patch('/:id/status', verifyToken, async (req, res) => {
  const { status } = req.body && typeof req.body === 'object' ? req.body : {}
  if (!['pending', 'confirmed', 'cancelled'].includes(status)) {
    return res.status(400).json({ message: 'Trạng thái không hợp lệ' })
  }
  const updated = await store.updateWorkScheduleRegistrationStatus(req.params.id, status)
  if (!updated) {
    return res.status(404).json({ message: 'Không tìm thấy đăng ký lịch' })
  }
  res.json({ registration: updated })
})

// DELETE /api/work-schedule-registrations/:id — xóa đăng ký lịch
router.delete('/:id', verifyToken, async (req, res) => {
  const ok = await store.deleteWorkScheduleRegistration(req.params.id)
  if (!ok) {
    return res.status(404).json({ message: 'Không tìm thấy đăng ký lịch' })
  }
  res.json({ ok: true })
})

module.exports = router
