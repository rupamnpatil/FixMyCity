const router = require('express').Router();
const upload = require('../middleware/upload');
const { protect, protectScoped, authorize } = require('../middleware/auth');
const {
  createReport,
  startCapture,
  getReportVoice,
  getNearbyReports,
  getFeed,
  getMyReports,
  getAllReports,
  getReportAnalytics,
  getRepairEvidence,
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

router.post('/capture', protect, startCapture);
router.post('/', protect, upload.reportEvidence, createReport);
router.get('/nearby', protect, getNearbyReports);
router.get('/feed', protect, getFeed);
router.get('/my', protect, getMyReports);
router.get('/analytics', protectScoped, authorize('admin'), getReportAnalytics);
router.get('/repair-evidence', protectScoped, authorize('admin'), getRepairEvidence);
router.get('/search/locations', searchLocations);
router.get('/reverse-geocode', reverseGeocode);
router.get('/', protectScoped, authorize('admin'), getAllReports);
router.get('/:id/voice/:evidenceId', protectScoped, getReportVoice);
router.get('/:id/voice', protectScoped, getReportVoice);
router.get('/:id', protectScoped, getReportById);
router.patch('/:id', protect, editMyReport);
router.patch('/:id/status', protectScoped, authorize('admin'), upload.single('photo'), updateStatus);
router.patch('/:id/manage', protectScoped, authorize('admin'), manageReport);
router.post('/:id/reopen', protect, reopenReport);
router.post('/:id/upvote', protect, upvoteReport);
router.post('/:id/flag', protect, flagReport);
router.delete('/:id/flags', protectScoped, authorize('admin'), clearFlags);
router.delete('/:id', protect, deleteReport);

module.exports = router;
