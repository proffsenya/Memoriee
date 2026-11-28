const { randomInt } = require('node:crypto');
const { Transaction } = require('sequelize');
const sequelize = require('../config/database');
const Event = require('../models/Event');
const GuestCode = require('../models/GuestCode');
const { guestQuota } = require('../services/photoQuota');
const maximumCodes = 1000;

const getOwnedEvent = (req, transaction) => Event.findOne({
  where: { id: req.params.id, userId: req.userId },
  transaction,
});

const getCodes = (event, transaction) => GuestCode.findAll({
  where: { eventId: event.id },
  order: [['number', 'ASC']],
  transaction,
});

const describeCodes = (event, codes) => ({
  required: event.guestCodesRequired,
  capacity: Math.min(event.guestCount, maximumCodes),
  photosPerGuest: event.photosPerGuest,
  codes: codes.map(guestCode => ({
    id: guestCode.id,
    number: guestCode.number,
    code: guestCode.code,
    usedPhotos: guestCode.usedPhotos,
    extraPhotos: guestCode.extraPhotos,
    revoked: guestCode.revoked,
    remaining: guestQuota(event, guestCode.usedPhotos, guestCode).remaining,
  })),
});

const eventNotFound = (res) => res.status(404).json({ error: 'Событие не найдено' });

exports.listGuestCodes = async (req, res) => {
  const event = await getOwnedEvent(req);
  if (!event) return eventNotFound(res);
  res.set('Cache-Control', 'private, no-store').json(describeCodes(event, await getCodes(event)));
};

exports.generateGuestCodes = async (req, res) => {
  const total = req.body?.total;
  if (!Number.isSafeInteger(total) || total < 1) {
    return res.status(400).json({ error: 'Укажите количество кодов' });
  }

  const result = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
    const event = await getOwnedEvent(req, transaction);
    if (!event) return { status: 404 };
    if (total > Math.min(event.guestCount, maximumCodes)) {
      return { status: 400, error: 'Количество кодов превышает количество мест в событии' };
    }

    const codes = await getCodes(event, transaction);
    const activeCount = codes.filter(code => !code.revoked).length;
    if (codes.length + Math.max(0, total - activeCount) > 1_000_000) {
      return { status: 400, error: 'Для события закончились доступные коды' };
    }
    const existing = new Set(codes.map(code => code.code));
    const newCodes = [];
    let number = codes.at(-1)?.number ?? 0;
    for (let index = activeCount; index < total; index += 1) {
      let code;
      do {
        code = String(randomInt(1_000_000)).padStart(6, '0');
      } while (existing.has(code));
      existing.add(code);
      number += 1;
      newCodes.push({ eventId: event.id, number, code });
    }

    if (newCodes.length) await GuestCode.bulkCreate(newCodes, { transaction });
    if (!event.guestCodesRequired) await event.update({ guestCodesRequired: true }, { transaction });
    return { data: describeCodes(event, await getCodes(event, transaction)) };
  });

  if (result.status === 404) return eventNotFound(res);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.set('Cache-Control', 'private, no-store').json(result.data);
};

exports.revokeGuestCode = async (req, res) => {
  const result = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
    const event = await getOwnedEvent(req, transaction);
    if (!event) return null;
    const code = await GuestCode.findOne({
      where: { id: req.params.codeId, eventId: event.id },
      transaction,
    });
    if (!code) return null;
    await code.update({ revoked: true }, { transaction });
    return describeCodes(event, await getCodes(event, transaction));
  });

  if (!result) return res.status(404).json({ error: 'Код не найден' });
  res.set('Cache-Control', 'private, no-store').json(result);
};
