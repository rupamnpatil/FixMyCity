const router = require('express').Router();
const { protectScoped, authorize, requireSuperAdmin } = require('../middleware/auth');
const {
  createAuthority,
  getAllAuthorities,
  updateAuthority,
  deleteAuthority,
  locateAuthority,
} = require('../controllers/authorityController');

const manageWards = (req, res, next) => req.staffScope?.type === 'municipality' ? next() : requireSuperAdmin(req, res, next);
router.post('/', protectScoped, authorize('admin'), manageWards, createAuthority);
router.get('/', protectScoped, getAllAuthorities);
router.get('/locate', protectScoped, locateAuthority);
router.patch('/:id', protectScoped, authorize('admin'), manageWards, updateAuthority);
router.delete('/:id', protectScoped, authorize('admin'), requireSuperAdmin, deleteAuthority);

module.exports = router;
