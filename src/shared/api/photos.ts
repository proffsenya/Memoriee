import apiClient from './apiClient';

export const getPhotoFile = async (eventId: string, photoId: string, signal?: AbortSignal) => {
  const response = await apiClient.get<Blob>(
    `/photos/${encodeURIComponent(eventId)}/${encodeURIComponent(photoId)}/file`,
    { responseType: 'blob', signal },
  );
  return response.data;
};
