import catalog from '../../../memoriee-backend/src/config/eventPlans.json';

export const { plans: eventPlans, photoPrice, extraPhotosPerEventLimit, guestCapacity: planGuestCapacity } = catalog;
export type EventPlanName = keyof typeof eventPlans;

export const isEventPlanName = (name: string | null): name is EventPlanName =>
  name !== null && Object.hasOwn(eventPlans, name);
