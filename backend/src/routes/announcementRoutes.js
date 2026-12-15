const router = require('express').Router();
const { protectScoped, authorize } = require('../middleware/auth');
const {
  createAnnouncement,
  getAnnouncements,
  deleteAnnouncement,
} = require('../controllers/announcementController');

router.post('/', protectScoped, authorize('admin'), createAnnouncement);
router.get('/', protectScoped, getAnnouncements);
router.delete('/:id', protectScoped, authorize('admin'), deleteAnnouncement);

module.exports = router;
