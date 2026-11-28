export type Photo = {
  id: string;
  eventId: string;
  url: string;
  uploadedAt: string;
  createdAt?: string;
  guestName?: string | null;
};
