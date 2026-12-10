const router = require('express').Router();
const auth = require('../middleware/authMiddleware');
const { createEvent, getUserEvents, getEventById, updateEvent, deleteEvent } = require('../controllers/eventController');
const { createPlanPurchase } = require('../controllers/planPurchaseController');
const { listGuestCodes, generateGuestCodes, revokeGuestCode } = require('../controllers/guestCodeController');
const { topUpPhotos, allocateReservePhotos } = require('../controllers/photoTopUpController');

router.use(auth);
router.post('/', createEvent);
router.post('/plan-purchases', createPlanPurchase);
router.get('/', getUserEvents);
router.get('/:id/guest-codes', listGuestCodes);
router.post('/:id/guest-codes', generateGuestCodes);
router.delete('/:id/guest-codes/:codeId', revokeGuestCode);
router.post('/:id/photo-top-ups', topUpPhotos);
router.post('/:id/reserve-allocations', allocateReservePhotos);
router.get('/:id', getEventById);
router.put('/:id', updateEvent);
router.delete('/:id', deleteEvent);

module.exports = router;
