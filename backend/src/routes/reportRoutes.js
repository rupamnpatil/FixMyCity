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
  revealReporterContact,
  deleteReport,
  searchLocations,
  reverseGeocode,
} = require('../controllers/reportController');

const citizenOnly = [protect, authorize('citizen')];

router.post('/capture', citizenOnly, startCapture);
router.post('/', citizenOnly, upload.reportEvidence, createReport);
router.get('/nearby', citizenOnly, getNearbyReports);
router.get('/feed', citizenOnly, getFeed);
router.get('/my', citizenOnly, getMyReports);
router.get('/analytics', protectScoped, authorize('admin'), getReportAnalytics);
router.get('/repair-evidence', protectScoped, authorize('admin'), getRepairEvidence);
router.get('/search/locations', searchLocations);
router.get('/reverse-geocode', reverseGeocode);
router.get('/', protectScoped, authorize('admin'), getAllReports);
router.get('/:id/voice/:evidenceId', protectScoped, getReportVoice);
router.get('/:id/voice', protectScoped, getReportVoice);
router.get('/:id', protectScoped, getReportById);
router.post('/:id/reporter-contact', protectScoped, authorize('admin'), revealReporterContact);
router.patch('/:id', citizenOnly, editMyReport);
router.patch('/:id/status', protectScoped, authorize('admin'), upload.single('photo'), updateStatus);
router.patch('/:id/manage', protectScoped, authorize('admin'), manageReport);
router.post('/:id/reopen', citizenOnly, reopenReport);
router.post('/:id/upvote', citizenOnly, upvoteReport);
router.post('/:id/flag', citizenOnly, flagReport);
router.delete('/:id/flags', protectScoped, authorize('admin'), clearFlags);
router.delete('/:id', protectScoped, deleteReport);

module.exports = router;
