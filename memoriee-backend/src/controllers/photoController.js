const Photo = require('../models/Photo');
const Event = require('../models/Event');
const GuestUsage = require('../models/GuestUsage');
const fs = require('fs').promises;
const path = require('path');

const uploadsDirectory = path.resolve(__dirname, '../../uploads');

exports.getEventPhotos = async (req, res) => {
  try {
    const event = await Event.findOne({ where: { id: req.params.eventId, userId: req.userId } });
    if (!event) return res.status(404).json({ error: 'Event not found' });
    const photos = await Photo.findAll({ where: { eventId: req.params.eventId }, order: [['createdAt', 'ASC']] });
    const protocol = process.env.NODE_ENV === 'production' ? 'https' : req.protocol;
    const host = req.get('host');
    const photosWithUrl = photos.map(photo => ({
      ...photo.toJSON(),
      url: `${protocol}://${host}${req.baseUrl}/${photo.eventId}/${photo.id}/file`,
    }));
    res.json(photosWithUrl);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getPhotoFile = async (req, res, next) => {
  const { eventId, photoId } = req.params;
  const photo = await Photo.findOne({
    where: { id: photoId, eventId },
    include: [{ model: Event, where: { userId: req.userId }, attributes: [] }],
  });
  const filename = photo && /^uploads\/([^/\\]+)$/.exec(photo.url)?.[1];
  if (!filename) return res.status(404).json({ error: 'Photo not found' });

  res.sendFile(filename, {
    root: uploadsDirectory,
    cacheControl: false,
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
    },
  }, (err) => {
    if (!err) return;
    if (err.status === 404 && !res.headersSent) {
      return res.status(404).json({ error: 'Photo not found' });
    }
    next(err);
  });
};

exports.deletePhoto = async (req, res) => {
  try {
    const photo = await Photo.findOne({ where: { id: req.params.id } });
    if (!photo) return res.status(404).json({ error: 'Photo not found' });
    const event = await Event.findOne({ where: { id: photo.eventId, userId: req.userId } });
    if (!event) return res.status(403).json({ error: 'Forbidden' });
    await fs.unlink(photo.url).catch(() => {});
    await photo.destroy();
    res.json({ message: 'Photo deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.deleteAllPhotos = async (req, res) => {
  try {
    const event = await Event.findOne({ where: { id: req.params.eventId, userId: req.userId } });
    if (!event) return res.status(404).json({ error: 'Event not found' });
    const photos = await Photo.findAll({ where: { eventId: req.params.eventId } });
    for (const photo of photos) {
      await fs.unlink(photo.url).catch(() => {});
    }
    await Photo.destroy({ where: { eventId: req.params.eventId } });
    await GuestUsage.destroy({ where: { eventId: req.params.eventId } });
    res.json({ message: 'All photos deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
