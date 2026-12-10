const { Transaction } = require('sequelize');
const sequelize = require('../config/database');
const Event = require('../models/Event');
const GuestCode = require('../models/GuestCode');
const EventPhotoTopUp = require('../models/EventPhotoTopUp');
const { normalizeGuestCode } = require('../services/guestCode');
const { hasFixedGuestCount, splitPhotoTopUp } = require('../services/photoQuota');

const isUuid = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const getOwnedEvent = (req, transaction) => Event.findOne({
  where: { id: req.params.id, userId: req.userId },
  transaction,
});

const sendResult = (res, result) => result.error
  ? res.status(result.status).json({ error: result.error })
  : res.json(result.event);

const eventNotFound = { status: 404, error: 'Событие не найдено' };
const codeNotFound = { status: 404, error: 'Действующий код не найден' };
const requestConflict = { status: 409, error: 'Эта операция уже подтверждена с другими параметрами' };

exports.topUpPhotos = async (req, res) => {
  const { amount, totalFrames, requestId, codeId = null, code: rawCode, keepInReserve } = req.body ?? {};
  const enteredAsTotal = totalFrames !== undefined;
  if (enteredAsTotal && (!Number.isSafeInteger(totalFrames) || totalFrames < 1 ||
      amount !== undefined || rawCode !== undefined || codeId !== null)) {
    return res.status(400).json({ error: 'Укажите общее количество дополнительных кадров' });
  }
  if (!enteredAsTotal && (!Number.isInteger(amount) || amount < 1 || amount > 50)) {
    return res.status(400).json({ error: 'Укажите от 1 до 50 дополнительных кадров' });
  }
  if (!isUuid(requestId)) return res.status(400).json({ error: 'Некорректный запрос докупки' });

  const enteredCode = normalizeGuestCode(rawCode);
  if ((rawCode !== undefined && !enteredCode) ||
      (codeId !== null && (!isUuid(codeId) || rawCode !== undefined))) {
    return res.status(400).json({ error: 'Введите шесть цифр с карточки' });
  }
  const target = codeId ? { id: codeId } : enteredCode ? { code: enteredCode } : null;
  const requestedFrames = enteredAsTotal ? totalFrames : amount;
  const kind = keepInReserve === true ? 'reserve-purchase' : 'purchase';

  const result = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
    const event = await getOwnedEvent(req, transaction);
    if (!event) return eventNotFound;
    const code = target && await GuestCode.findOne({
      where: { ...target, eventId: event.id },
      transaction,
    });
    if (target && !code) return codeNotFound;

    const operation = { eventId: event.id, requestId };
    const resolvedCodeId = code?.id ?? null;
    const previous = await EventPhotoTopUp.findOne({ where: operation, transaction });
    if (previous) {
      if (previous.codeId !== resolvedCodeId || previous.amount !== requestedFrames ||
          previous.enteredAsTotal !== enteredAsTotal || previous.kind !== kind) {
        return requestConflict;
      }
      return { event };
    }
    if (keepInReserve === true) {
      return { status: 400, error: 'Обновите страницу и откройте форму общей докупки заново' };
    }

    const added = enteredAsTotal ? totalFrames : code ? amount : amount * event.guestCount;
    const newTotal = event.totalPhotos + added;
    if (!Number.isSafeInteger(added) || added < 1 || !Number.isSafeInteger(newTotal)) {
      return { status: 400, error: 'Слишком большое количество дополнительных кадров' };
    }

    if (code) {
      if (code.revoked) return codeNotFound;
      await code.update({ extraPhotos: code.extraPhotos + amount }, { transaction });
      await event.update({
        personalPhotos: event.personalPhotos + amount,
        totalPhotos: newTotal,
      }, { transaction });
    } else if (enteredAsTotal) {
      const { perGuest, reserve } = splitPhotoTopUp(event, totalFrames);
      await event.update({
        photosPerGuest: event.photosPerGuest + perGuest,
        totalPhotos: newTotal,
        reservePhotos: event.reservePhotos + reserve,
      }, { transaction });
    } else {
      await event.update({
        photosPerGuest: event.photosPerGuest + amount,
        totalPhotos: newTotal,
      }, { transaction });
    }

    await EventPhotoTopUp.create({
      ...operation, codeId: resolvedCodeId, amount: requestedFrames, enteredAsTotal, kind,
    }, { transaction });
    return { event };
  });

  return sendResult(res, result);
};

exports.allocateReservePhotos = async (req, res) => {
  const { requestId, amount, code: rawCode, expectedRecipients } = req.body ?? {};
  const codeValue = normalizeGuestCode(rawCode);
  const forOneGuest = rawCode !== undefined;
  if (!isUuid(requestId) || !Number.isSafeInteger(amount) || amount < 1) {
    return res.status(400).json({ error: 'Укажите количество кадров для начисления' });
  }
  if (forOneGuest && (!codeValue || expectedRecipients !== undefined)) {
    return res.status(400).json({ error: 'Введите шесть цифр с карточки' });
  }
  if (!forOneGuest && (!Number.isSafeInteger(expectedRecipients) || expectedRecipients < 1)) {
    return res.status(400).json({ error: 'Укажите число гостей для распределения' });
  }
  const recipients = forOneGuest ? 1 : expectedRecipients;
  const kind = 'reserve-allocation';

  const result = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
    const event = await getOwnedEvent(req, transaction);
    if (!event) return eventNotFound;

    const activeCodes = { eventId: event.id, revoked: false };
    const code = forOneGuest && await GuestCode.findOne({
      where: { eventId: event.id, code: codeValue },
      transaction,
    });
    if (forOneGuest && !code) return codeNotFound;

    const operation = { eventId: event.id, requestId };
    const codeId = code?.id ?? null;
    const previous = await EventPhotoTopUp.findOne({ where: operation, transaction });
    if (previous) {
      if (previous.kind !== kind || previous.codeId !== codeId ||
          previous.amount !== amount || previous.recipients !== recipients) {
        return requestConflict;
      }
      return { event };
    }

    if (code?.revoked || (forOneGuest && !event.guestCodesRequired)) return codeNotFound;
    if (!forOneGuest) {
      const actualRecipients = event.guestCodesRequired
        ? await GuestCode.count({ where: activeCodes, transaction })
        : hasFixedGuestCount(event) ? event.guestCount : 0;
      if (recipients !== actualRecipients) {
        return { status: 409, error: 'Число гостей изменилось. Обновите остатки и повторите.' };
      }
    }

    const spent = amount * recipients;
    if (!Number.isSafeInteger(spent) || spent > event.reservePhotos) {
      return { status: 400, error: 'В резерве недостаточно кадров' };
    }

    const updates = { reservePhotos: event.reservePhotos - spent };
    if (event.guestCodesRequired) {
      await GuestCode.increment('extraPhotos', {
        by: amount,
        where: code ? { ...activeCodes, id: code.id } : activeCodes,
        transaction,
      });
      updates.personalPhotos = event.personalPhotos + spent;
    } else {
      updates.photosPerGuest = event.photosPerGuest + amount;
    }
    await event.update(updates, { transaction });
    await EventPhotoTopUp.create({ ...operation, codeId, amount, kind, recipients }, { transaction });
    return { event };
  });

  return sendResult(res, result);
};
