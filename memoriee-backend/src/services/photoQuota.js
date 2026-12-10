const { Transaction } = require('sequelize');
const sequelize = require('../config/database');
const Event = require('../models/Event');

const { guestCapacity, plans } = require('../config/eventPlans.json');

const sharedPhotosRemaining = (event) => Math.max(0,
  event.totalPhotos - event.personalPhotos - (event.usedPhotos - event.usedPersonalPhotos) - event.reservePhotos,
);

const guestQuota = (event, used, usage) => {
  const usedExtra = usage?.usedExtraPhotos ?? 0;
  const usedReserve = usage?.usedReservePhotos ?? 0;
  const shared = Math.min(
    sharedPhotosRemaining(event),
    Math.max(0, event.photosPerGuest - (used - usedExtra - usedReserve)),
  );
  const personal = Math.max(0, (usage?.extraPhotos ?? 0) - usedExtra);
  return { shared, remaining: shared + personal };
};

const hasFixedGuestCount = (event) =>
  event.guestCount > 0 && !(event.plan && event.guestCount === guestCapacity);

const splitPhotoTopUp = (event, total) => {
  // Package events created without a guest count store 999 as an unlimited-capacity marker.
  if (!hasFixedGuestCount(event)) return { perGuest: 0, reserve: total };
  return {
    perGuest: Math.floor(total / event.guestCount),
    reserve: total % event.guestCount,
  };
};

// The previous checkout increased photosPerGuest without increasing totalPhotos.
const reconcileEventPhotoLimits = () => sequelize.transaction(
  { type: Transaction.TYPES.IMMEDIATE },
  async (transaction) => {
    const events = await Event.findAll({ where: { photoLimitsReconciled: false }, transaction });
    for (const event of events) {
      const plan = Object.hasOwn(plans, event.plan) ? plans[event.plan] : null;
      // Older checkouts stored the entire package quota on a single event.
      const planLimit = plan ? plan.photosPerEvent * plan.eventCount : 200;
      const sharedLimit = event.plan && event.filters
        ? planLimit + (event.extraPhotos ?? 0) + Math.max(0, event.photosPerGuest - planLimit) * event.guestCount
        : event.photosPerGuest * event.guestCount;
      await event.update({
        totalPhotos: Math.max(event.totalPhotos, sharedLimit + event.personalPhotos),
        photoLimitsReconciled: true,
      }, { transaction });
    }
  },
);

module.exports = { sharedPhotosRemaining, guestQuota, hasFixedGuestCount, splitPhotoTopUp, reconcileEventPhotoLimits };
