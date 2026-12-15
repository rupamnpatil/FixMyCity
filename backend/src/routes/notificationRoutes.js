const router = require('express').Router();
const { protectScoped } = require('../middleware/auth');
const {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} = require('../controllers/notificationController');

router.get('/', protectScoped, getMyNotifications);
router.patch('/read-all', protectScoped, markAllNotificationsRead);
router.patch('/:id/read', protectScoped, markNotificationRead);

module.exports = router;
