const Event = require('../models/Event');
const Photo = require('../models/Photo');
const GuestUsage = require('../models/GuestUsage');
const GuestCode = require('../models/GuestCode');
const EventPhotoTopUp = require('../models/EventPhotoTopUp');
const { getEventDateError } = require('../services/eventSchedule');
const { guestCapacity, plans } = require('../config/eventPlans.json');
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

exports.createEvent = async (req, res) => {
  try {
    const { name, date, category, filter, filterId, filterParams, filters, plan, extraPhotos, photosPerGuest, guestCount } = req.body;
    
    const dateError = getEventDateError(date);
    if (dateError) return res.status(400).json({ code: 'INVALID_EVENT_DATE', error: dateError });

    const selectedPlan = Object.hasOwn(plans, plan) ? plans[plan] : null;
    if (plan && (!selectedPlan || !Array.isArray(filters))) {
      return res.status(400).json({ error: 'Укажите действующий тариф и фильтры' });
    }
    if (selectedPlan?.eventCount > 1) {
      return res.status(400).json({ error: 'Для этого тарифа оформите оба мероприятия вместе' });
    }

    let totalPhotos, finalFilterParams, eventFilters;
    
    if (selectedPlan) {
      totalPhotos = selectedPlan.photosPerEvent + (extraPhotos || 0);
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
      photosPerGuest: selectedPlan?.photosPerEvent ?? photosPerGuest,
      guestCount: selectedPlan ? guestCapacity : guestCount,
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
