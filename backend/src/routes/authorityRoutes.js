const router = require('express').Router();
const { protectScoped, authorize, requireSuperAdmin } = require('../middleware/auth');
const { canSupervise } = require('../services/staffScope');
const {
  createAuthority,
  getAllAuthorities,
  updateAuthority,
  deleteAuthority,
  locateAuthority,
} = require('../controllers/authorityController');

const manageWards = (req, res, next) => canSupervise(req) ? next() : requireSuperAdmin(req, res, next);
router.post('/', protectScoped, authorize('admin'), manageWards, createAuthority);
router.get('/', protectScoped, getAllAuthorities);
router.get('/locate', protectScoped, locateAuthority);
router.patch('/:id', protectScoped, authorize('admin'), manageWards, updateAuthority);
router.delete('/:id', protectScoped, authorize('admin'), manageWards, deleteAuthority);

module.exports = router;
