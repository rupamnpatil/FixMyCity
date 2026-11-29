const router = require('express').Router();
const upload = require('../middleware/upload');
const { protect, authorize } = require('../middleware/auth');
const {
  createReport,
  getNearbyReports,
  getFeed,
  getMyReports,
  getAllReports,
  getReportAnalytics,
  updateStatus,
  manageReport,
  editMyReport,
  reopenReport,
  upvoteReport,
  flagReport,
  clearFlags,
  getReportById,
  deleteReport,
  searchLocations,
  reverseGeocode,
} = require('../controllers/reportController');

router.post('/', protect, upload.single('photo'), createReport);
router.get('/nearby', protect, getNearbyReports);
router.get('/feed', protect, getFeed);
router.get('/my', protect, getMyReports);
router.get('/analytics', protect, authorize('admin'), getReportAnalytics);
router.get('/search/locations', searchLocations);
router.get('/reverse-geocode', reverseGeocode);
router.get('/', protect, authorize('admin'), getAllReports);
router.get('/:id', protect, getReportById);
router.patch('/:id', protect, editMyReport);
router.patch('/:id/status', protect, authorize('admin'), upload.single('photo'), updateStatus);
router.patch('/:id/manage', protect, authorize('admin'), manageReport);
router.post('/:id/reopen', protect, reopenReport);
router.post('/:id/upvote', protect, upvoteReport);
router.post('/:id/flag', protect, flagReport);
router.delete('/:id/flags', protect, authorize('admin'), clearFlags);
router.delete('/:id', protect, deleteReport);

module.exports = router;
