const router = require('express').Router();
const { protect, authorize, requireSuperAdmin } = require('../middleware/auth');
const {
  createAuthority,
  getAllAuthorities,
  updateAuthority,
  deleteAuthority,
  locateAuthority,
} = require('../controllers/authorityController');

router.post('/', protect, authorize('admin'), requireSuperAdmin, createAuthority);
router.get('/', protect, getAllAuthorities);
router.get('/locate', protect, locateAuthority);
router.patch('/:id', protect, authorize('admin'), requireSuperAdmin, updateAuthority);
router.delete('/:id', protect, authorize('admin'), requireSuperAdmin, deleteAuthority);

module.exports = router;
