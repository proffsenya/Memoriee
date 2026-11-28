const router = require('express').Router();
const {
  getEventForGuest, openGuestSession, getGuestSession, uploadGuestPhoto, getGuestUsage,
} = require('../controllers/guestController');
const { requireGuestSession } = require('../middleware/guestSessionMiddleware');
const upload = require('../middleware/uploadMiddleware');

router.get('/event/:eventId', getEventForGuest);
router.post('/event/:eventId/session', openGuestSession);
router.get('/event/:eventId/session', requireGuestSession, getGuestSession);
router.post('/event/:eventId/photos', requireGuestSession, upload.single('photo'), uploadGuestPhoto);
router.post('/upload', upload.single('photo'), uploadGuestPhoto);
router.get('/usage/:eventId/:guestId', getGuestUsage);

module.exports = router;
