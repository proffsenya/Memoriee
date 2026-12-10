const router = require('express').Router();
const auth = require('../middleware/authMiddleware');
const { getEventPhotos, getPhotoFile, deletePhoto, deleteAllPhotos } = require('../controllers/photoController');

router.use(auth);
router.get('/:eventId/:photoId/file', getPhotoFile);
router.get('/:eventId', getEventPhotos);
router.delete('/:id', deletePhoto);
router.delete('/all/:eventId', deleteAllPhotos);

module.exports = router;
