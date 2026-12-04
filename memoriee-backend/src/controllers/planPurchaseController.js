const { createHash } = require('node:crypto');
const { Transaction } = require('sequelize');
const sequelize = require('../config/database');
const { extraPhotosPerEventLimit, guestCapacity, plans } = require('../config/eventPlans.json');
const Event = require('../models/Event');
const EventPlanPurchase = require('../models/EventPlanPurchase');
const { getEventDateError } = require('../services/eventSchedule');
const { listAvailableFilters } = require('./filterController');

exports.createPlanPurchase = async (req, res, next) => {
  const { plan: planName, requestId, events, filterIds } = req.body ?? {};
  const plan = typeof planName === 'string' && Object.hasOwn(plans, planName) ? plans[planName] : null;
  if (!plan) return res.status(400).json({ error: 'Выберите действующий тариф' });

  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId)) {
    return res.status(400).json({ error: 'Обновите страницу и повторите оформление' });
  }
  if (!Array.isArray(events) || events.length !== plan.eventCount) {
    return res.status(400).json({ error: 'Укажите данные для всех мероприятий тарифа' });
  }
  if (!Array.isArray(filterIds) || filterIds.length !== plan.filterCount ||
      filterIds.some(id => typeof id !== 'string' || !id) || new Set(filterIds).size !== filterIds.length) {
    return res.status(400).json({ error: 'Выберите нужное количество разных фильтров' });
  }

  const details = [];
  for (const event of events) {
    const { name, date, category, extraPhotos = 0 } = event ?? {};
    if (typeof name !== 'string' || !name.trim() || typeof category !== 'string' || !category.trim()) {
      return res.status(400).json({ error: 'Заполните название и тип каждого мероприятия' });
    }
    if (!Number.isSafeInteger(extraPhotos) || extraPhotos < 0 || extraPhotos > extraPhotosPerEventLimit) {
      return res.status(400).json({ error: 'Укажите корректное количество дополнительных кадров' });
    }
    details.push({ name: name.trim(), date, category: category.trim(), extraPhotos });
  }

  const userId = req.userId;
  const purchaseKey = { requestId: requestId.toLowerCase(), userId };
  const fingerprint = createHash('sha256').update(JSON.stringify([planName, details, filterIds])).digest('hex');
  try {
    const result = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
      const purchase = await EventPlanPurchase.findOne({ where: purchaseKey, transaction });
      if (purchase) {
        if (purchase.fingerprint !== fingerprint) {
          return { status: 409, data: { error: 'Этот заказ уже оформлен с другими данными. Проверьте историю событий.' } };
        }
        const events = await Event.findAll({ where: { id: purchase.eventIds, userId }, transaction });
        const eventsById = new Map(events.map(event => [event.id, event]));
        return { status: 200, data: { events: purchase.eventIds.map(id => eventsById.get(id)).filter(Boolean) } };
      }

      for (const [eventIndex, event] of details.entries()) {
        const error = getEventDateError(event.date);
        if (error) return { status: 400, data: { code: 'INVALID_EVENT_DATE', error, eventIndex } };
      }

      const availableFilters = await listAvailableFilters(userId, transaction);
      const filters = filterIds.map(id => availableFilters.find(filter => filter.id === id));
      if (filters.some(filter => !filter)) {
        return { status: 400, data: { error: 'Один из фильтров недоступен. Выберите другой фильтр.' } };
      }

      const createdEvents = await Event.bulkCreate(details.map(event => ({
        ...event,
        filterParams: null,
        filters: filters.map(({ id, name, params }) => ({ id, name, params })),
        plan: planName,
        photosPerGuest: plan.photosPerEvent,
        guestCount: guestCapacity,
        totalPhotos: plan.photosPerEvent + event.extraPhotos,
        reservePhotos: event.extraPhotos,
        guestCodesRequired: true,
        photoLimitsReconciled: true,
        userId,
      })), { transaction, validate: true });
      await EventPlanPurchase.create({
        ...purchaseKey,
        fingerprint,
        eventIds: createdEvents.map(event => event.id),
      }, { transaction });

      return { status: 201, data: { events: createdEvents } };
    });
    res.status(result.status).json(result.data);
  } catch (error) {
    next(error);
  }
};
