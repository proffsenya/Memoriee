const { unlink } = require('node:fs/promises');
const { Transaction } = require('sequelize');
const sequelize = require('../config/database');
const Event = require('../models/Event');
const Photo = require('../models/Photo');
const GuestUsage = require('../models/GuestUsage');
const GuestCode = require('../models/GuestCode');
const { signGuestSession } = require('../middleware/guestSessionMiddleware');
const { guestQuota, sharedPhotosRemaining } = require('../services/photoQuota');
const { normalizeGuestCode } = require('../services/guestCode');

const attempts = new Map();
const attemptWindow = 60_000;
const attemptLimit = 10;

setInterval(() => {
  for (const [ip, attempt] of attempts) {
    if (attempt.until <= Date.now()) attempts.delete(ip);
  }
}, attemptWindow).unref();

const eventNotFound = { status: 404, error: 'Событие не найдено' };
const sessionExpired = { status: 401, error: 'Сессия завершена. Введите действующий код' };
const codeRequired = { status: 401, error: 'Чтобы открыть камеру, введите персональный код' };

const sessionCode = (session, transaction) => GuestCode.findOne({
  where: { id: session.sub, eventId: session.eventId, revoked: false },
  transaction,
});

const sendError = (res, result) => res.status(result.status).json({
  error: result.error,
  ...(result.remaining === undefined ? {} : { remaining: result.remaining }),
});

exports.getEventForGuest = async (req, res) => {
  const event = await Event.findByPk(req.params.eventId, {
    attributes: ['id', 'name', 'filter', 'filterId', 'filterParams', 'filters', 'plan', 'photosPerGuest', 'guestCodesRequired'],
  });
  if (!event) return sendError(res, eventNotFound);

  const { id, name, filter, filterId, photosPerGuest, plan, guestCodesRequired, filters, filterParams } = event;
  res.set('Cache-Control', 'no-store').json({
    id, name, filter, filterId, photosPerGuest, plan, guestCodesRequired,
    ...(filters?.length ? { filters } : { filterParams }),
  });
};

exports.openGuestSession = async (req, res) => {
  const code = normalizeGuestCode(req.body?.code);
  if (!code) {
    return res.status(400).json({ error: 'Введите шесть цифр с карточки' });
  }

  const now = Date.now();
  let attempt = attempts.get(req.ip);
  if (!attempt || attempt.until <= now) {
    attempt = { count: 0, until: now + attemptWindow };
    attempts.set(req.ip, attempt);
  }
  if (attempt.count >= attemptLimit) {
    return res.set('Retry-After', String(Math.ceil((attempt.until - now) / 1000)))
      .status(429).json({ error: 'Слишком много попыток. Попробуйте через минуту' });
  }
  attempt.count += 1;

  const event = await Event.findByPk(req.params.eventId);
  if (!event?.guestCodesRequired) {
    attempt.count -= 1;
    return sendError(res, eventNotFound);
  }

  const guestCode = await GuestCode.findOne({ where: { eventId: event.id, code, revoked: false } });
  if (!guestCode) return res.status(401).json({ error: 'Код не подходит для этого события или отключён' });

  attempt.count -= 1;
  const guestName = typeof req.body.guestName === 'string' ? req.body.guestName.trim().slice(0, 80) : '';
  const token = signGuestSession(guestCode, guestName);
  res.set('Cache-Control', 'no-store').json({
    token, guestName, remaining: guestQuota(event, guestCode.usedPhotos, guestCode).remaining,
  });
};

exports.getGuestSession = async (req, res) => {
  const event = await Event.findByPk(req.params.eventId);
  if (!event) return sendError(res, eventNotFound);
  const code = await sessionCode(req.guestSession);
  if (!code || !event.guestCodesRequired) return sendError(res, sessionExpired);
  res.set('Cache-Control', 'no-store').json({
    guestName: req.guestSession.guestName,
    remaining: guestQuota(event, code.usedPhotos, code).remaining,
  });
};

exports.uploadGuestPhoto = async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Фотография не получена' });
  const session = req.guestSession;
  const eventId = session?.eventId ?? req.body.eventId;
  let result;

  try {
    result = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
      const event = typeof eventId === 'string' ? await Event.findByPk(eventId, { transaction }) : null;
      if (!event) return eventNotFound;
      if (event.guestCodesRequired && !session) return codeRequired;

      let usage;
      let guestId;
      let guestName;
      if (session) {
        usage = await sessionCode(session, transaction);
        if (!usage || !event.guestCodesRequired) return sessionExpired;
        guestId = usage.id;
        guestName = session.guestName;
      } else {
        guestId = req.body.guestId;
        if (typeof guestId !== 'string' || !guestId || guestId.length > 255) {
          return { status: 400, error: 'Не удалось открыть гостевую сессию' };
        }
        guestName = typeof req.body.guestName === 'string' ? req.body.guestName.trim().slice(0, 80) : '';
        usage = await GuestUsage.findOne({ where: { eventId, guestId }, transaction });
      }

      const used = session ? usage.usedPhotos : (usage?.count ?? 0);
      const quota = guestQuota(event, used, usage);
      if (quota.remaining === 0) {
        const error = sharedPhotosRemaining(event) === 0
          ? 'Общий лимит фото для события исчерпан'
          : 'Ваш личный лимит фото исчерпан';
        return { status: 400, error, remaining: 0 };
      }

      const photo = await Photo.create({
        url: 'uploads/' + req.file.filename,
        eventId, guestId, guestName: guestName || null,
      }, { transaction });
      const useExtra = quota.shared === 0 ? 1 : 0;
      if (session) {
        await usage.update({
          usedPhotos: used + 1, usedExtraPhotos: usage.usedExtraPhotos + useExtra,
        }, { transaction });
      } else if (usage) {
        await usage.update({ count: used + 1 }, { transaction });
      } else {
        await GuestUsage.create({ eventId, guestId, count: 1 }, { transaction });
      }
      await event.update({
        usedPhotos: event.usedPhotos + 1,
        usedPersonalPhotos: event.usedPersonalPhotos + useExtra,
      }, { transaction });
      const uploaded = photo.toJSON();
      delete uploaded.url;
      return { ...uploaded, remaining: quota.remaining - 1 };
    });
  } catch (err) {
    console.error('Guest upload failed:', err);
    result = { status: 500, error: 'Ошибка загрузки фотографии' };
  }

  if (result.error) {
    await unlink(req.file.path).catch(() => {});
    return sendError(res, result);
  }
  res.status(201).json(result);
};

exports.getGuestUsage = async (req, res) => {
  const { eventId, guestId } = req.params;
  const event = await Event.findByPk(eventId);
  if (!event) return sendError(res, eventNotFound);
  if (event.guestCodesRequired) return sendError(res, codeRequired);
  const usage = await GuestUsage.findOne({ where: { eventId, guestId } });
  res.set('Cache-Control', 'no-store').json({ remaining: guestQuota(event, usage?.count ?? 0, usage).remaining });
};
