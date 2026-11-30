const Event = require('../models/Event');
const Photo = require('../models/Photo');
const GuestUsage = require('../models/GuestUsage');
const GuestCode = require('../models/GuestCode');
const EventPhotoTopUp = require('../models/EventPhotoTopUp');
const { planPhotoLimit } = require('../services/photoQuota');
const sequelize = require('../config/database');
const { removeStoredPhoto } = require('../config/photoStorage');
const { Transaction } = require('sequelize');

const PRESET_FILTERS = {
  'warm': {
    filterType: 'warm',
    brightness: 1.0,
    contrast: 1.05,
    saturation: 1.1,
    hue: 0,
    warmth: 15,
    tint: 5,
    fade: 0,
    vignette: 0
  },
  'bw': {
    filterType: 'bw',
    brightness: 1.0,
    contrast: 1.15,
    saturation: 0,
    hue: 0,
    warmth: 0,
    tint: 0,
    fade: 5,
    vignette: 0
  },
  'vintage': {
    filterType: 'vintage',
    brightness: 0.95,
    contrast: 0.9,
    saturation: 0.85,
    hue: 10,
    warmth: 10,
    tint: 8,
    fade: 15,
    vignette: 10
  }
};

const eventDateFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Moscow',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getEventDateError(date) {
  const invalidDateMessage = 'Укажите корректную дату мероприятия';
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return invalidDateMessage;
  }
  const parsedDate = new Date(date + 'T00:00:00Z');
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    return invalidDateMessage;
  }
  return date < eventDateFormatter.format() ? 'Дата мероприятия не может быть в прошлом' : null;
}

exports.createEvent = async (req, res) => {
  try {
    const { name, date, category, filter, filterId, filterParams, filters, plan, extraPhotos, photosPerGuest, guestCount } = req.body;
    
    const dateError = getEventDateError(date);
    if (dateError) return res.status(400).json({ code: 'INVALID_EVENT_DATE', error: dateError });

    // Для плана используем maxPhotos + extraPhotos, для обычного события guestCount * photosPerGuest
    let totalPhotos, finalFilterParams, eventFilters;
    
    if (plan && filters) {
      // Это план с несколькими фильтрами
      totalPhotos = planPhotoLimit(plan) + (extraPhotos || 0);
      eventFilters = filters;
      finalFilterParams = null;
    } else {
      // Это обычное событие с одним фильтром
      totalPhotos = guestCount * photosPerGuest;
      finalFilterParams = filterParams || PRESET_FILTERS[filter] || PRESET_FILTERS['warm'];
      eventFilters = null;
    }
    
    const event = await Event.create({
      name, 
      date, 
      category, 
      filter: filter || 'warm',
      filterId: filterId || filter || 'warm',
      filterParams: finalFilterParams,
      filters: eventFilters,
      plan: plan || null,
      extraPhotos: extraPhotos || 0,
      photosPerGuest, 
      guestCount, 
      guestCodesRequired: true,
      photoLimitsReconciled: true,
      totalPhotos,
      userId: req.userId,
    });
    res.status(201).json(event);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getUserEvents = async (req, res) => {
  try {
    const events = await Event.findAll({ where: { userId: req.userId }, order: [['createdAt', 'DESC']] });
    res.json(events);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getEventById = async (req, res) => {
  try {
    const event = await Event.findOne({ where: { id: req.params.id, userId: req.userId } });
    if (!event) return res.status(404).json({ error: 'Event not found' });
    res.json(event);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.updateEvent = async (req, res) => {
  try {
    const event = await Event.findOne({ where: { id: req.params.id, userId: req.userId } });
    if (!event) return res.status(404).json({ error: 'Event not found' });
    
    if ('photosPerGuest' in req.body || 'totalPhotos' in req.body) {
      return res.status(400).json({ error: 'Для изменения лимита используйте докупку кадров' });
    }
    const { name, date, category, filter, filters, filterId, filterParams } = req.body;
    await event.update({ name, date, category, filter, filters, filterId, filterParams });
    res.json(event);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.deleteEvent = async (req, res) => {
  try {
    const photos = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
      const event = await Event.findOne({ where: { id: req.params.id, userId: req.userId }, transaction });
      if (!event) return null;
      const where = { eventId: event.id };
      const eventPhotos = await Photo.findAll({ where, transaction });
      await Photo.destroy({ where, transaction });
      await GuestUsage.destroy({ where, transaction });
      await EventPhotoTopUp.destroy({ where, transaction });
      await GuestCode.destroy({ where, transaction });
      await event.destroy({ transaction });
      return eventPhotos;
    });
    if (!photos) return res.status(404).json({ error: 'Event not found' });
    for (const photo of photos) {
      await removeStoredPhoto(photo.url);
    }
    res.json({ message: 'Event deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
