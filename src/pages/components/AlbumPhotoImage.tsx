import { useEffect, useState, type ComponentProps } from 'react';
import { getPhotoFile } from '../../shared/api/photos';

type AlbumPhotoImageProps = Omit<ComponentProps<'img'>, 'src'> & {
  eventId: string;
  photoId: string;
};

export const AlbumPhotoImage = ({ eventId, photoId, alt, ...props }: AlbumPhotoImageProps) => {
  const [image, setImage] = useState<{ eventId: string; photoId: string; url: string | null }>();

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;

    getPhotoFile(eventId, photoId, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setImage({ eventId, photoId, url: objectUrl });
      })
      .catch(() => {
        if (!controller.signal.aborted) setImage({ eventId, photoId, url: null });
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [eventId, photoId]);

  const url = image?.eventId === eventId && image.photoId === photoId ? image.url : undefined;
  return <img {...props} src={url ?? undefined} alt={url === null ? 'Не удалось загрузить фото' : alt} />;
};
