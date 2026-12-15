const router = require('express').Router();
const { protect, protectScoped, authorize, requireSuperAdmin } = require('../middleware/auth');
const {
  getMyStats,
  getLeaderboard,
  getUserById,
  getMyResidence,
  updateMyResidence,
  updateMe,
  registerPushToken,
  changeMyPassword,
  deleteMyAccount,
  getAllUsers,
  createOfficer,
  updateUserByAdmin,
  deleteUserByAdmin,
} = require('../controllers/userController');

router.get('/me/stats', protect, getMyStats);
router.get('/me/residence', protect, authorize('citizen'), getMyResidence);
router.put('/me/residence', protect, authorize('citizen'), updateMyResidence);
router.patch('/me', protect, updateMe);
router.post('/me/push-token', protect, registerPushToken);
router.patch('/me/password', protectScoped, changeMyPassword);
router.delete('/me', protect, deleteMyAccount);
router.get('/leaderboard', protect, getLeaderboard);

// Super-admin user & officer management
router.get('/', protect, authorize('admin'), requireSuperAdmin, getAllUsers);
router.post('/admin', protect, authorize('admin'), requireSuperAdmin, createOfficer);
router.patch('/:id/status', protect, authorize('admin'), requireSuperAdmin, updateUserByAdmin);
router.delete('/:id', protect, authorize('admin'), requireSuperAdmin, deleteUserByAdmin);

router.get('/:id', protect, getUserById);

module.exports = router;
