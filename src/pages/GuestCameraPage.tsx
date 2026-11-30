import { useParams } from 'react-router-dom';
import { useEffect, useState, useRef, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import Webcam from 'react-webcam';
import { usePhotoFilter } from '../shared/hooks/usePhotoFilter';
import { useToast } from '../shared/context/ToastContext';
import { FilterParams, Filter } from '../entities/filter/types';
import apiClient from '../shared/api/apiClient';
import { Button, Input } from '../shared/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { generateUUID } from '../shared/lib/uuid';

type GuestEvent = {
  name: string;
  guestCodesRequired: boolean;
  filters?: Filter[];
  filterParams?: FilterParams;
};

type GuestAccess = { token: string; guestName: string } | { guestId: string; guestName: string };
type GuestBalance = { remaining: number };
type GuestSession = GuestBalance & { guestName: string };

const GuestCamera = ({ eventId }: { eventId: string }) => {
  const [guestName, setGuestName] = useState('');
  const [code, setCode] = useState('');
  const [access, setAccess] = useState<GuestAccess | null>(null);
  const [opening, setOpening] = useState(false);
  const [gateError, setGateError] = useState('');
  const [event, setEvent] = useState<GuestEvent | null>(null);
  const [eventError, setEventError] = useState('');
  const tokenKey = 'guestToken_' + eventId;
  const eventPath = '/guest/event/' + eventId;
  const [filterParams, setFilterParams] = useState<FilterParams>({
    filterType: 'warm',
    brightness: 1.0,
    contrast: 1.0,
    saturation: 1.0,
    hue: 0,
    warmth: 0,
    tint: 0,
    fade: 0,
    vignette: 0
  });
  const [filters, setFilters] = useState<Filter[]>([]); // Массив фильтров для плана
  const [currentFilterIndex, setCurrentFilterIndex] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [balance, setBalance] = useState<GuestBalance | null>(null);
  const remaining = balance?.remaining ?? null;
  const canCapture = remaining !== null && remaining > 0;
  const [uploadLoading, setUploadLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const webcamRef = useRef<Webcam>(null);
  const { applyFilter, processing: filterProcessing } = usePhotoFilter(filterParams);
  const { showToast } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const loadEvent = async () => {
      try {
        const { data } = await apiClient.get<GuestEvent>(eventPath, { signal });
        if (signal.aborted) return;

        setFilters(data.filters ?? []);
        const initialFilter = data.filters?.[0]?.params ?? data.filterParams;
        if (initialFilter) setFilterParams(initialFilter);

        try {
          if (data.guestCodesRequired) {
            const token = localStorage.getItem(tokenKey);
            if (token) {
              const session = await apiClient.get<GuestSession>(eventPath + '/session', {
                headers: { Authorization: 'Bearer ' + token },
                signal,
              });
              if (signal.aborted) return;
              setAccess({ token, guestName: session.data.guestName });
              setBalance(session.data);
            }
          } else {
            const guestId = localStorage.getItem('guestId_' + eventId);
            const storedName = guestId && localStorage.getItem('guestName_' + eventId + '_' + guestId);
            if (guestId && storedName) {
              const usage = await apiClient.get<GuestBalance>(
                '/guest/usage/' + eventId + '/' + guestId, { signal },
              );
              if (signal.aborted) return;
              setAccess({ guestId, guestName: storedName });
              setBalance(usage.data);
            }
          }
        } catch (error) {
          if (signal.aborted) return;
          if (isAxiosError(error) && error.response?.status === 401) {
            localStorage.removeItem(tokenKey);
            setGateError('Сессия завершилась. Откройте камеру снова');
          } else {
            setGateError('Не удалось восстановить сессию. Попробуйте открыть камеру снова');
          }
        }
        setEvent(data);
      } catch (error) {
        if (signal.aborted) return;
        setEventError(isAxiosError(error) && error.response?.status === 404
          ? 'Событие не найдено'
          : 'Не удалось открыть событие. Обновите страницу');
      }
    };

    void loadEvent();
    return () => controller.abort();
  }, [eventId, eventPath, tokenKey]);

  const handleFilterChange = (direction: 'prev' | 'next') => {
    const maxIndex = filters.length - 1;
    let newIndex = currentFilterIndex;
    
    if (direction === 'next') {
      newIndex = currentFilterIndex === maxIndex ? 0 : currentFilterIndex + 1;
    } else {
      newIndex = currentFilterIndex === 0 ? maxIndex : currentFilterIndex - 1;
    }
    
    setCurrentFilterIndex(newIndex);
    setFilterParams(filters[newIndex].params);
  };

  const handleContinue = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    if (!event || opening) return;
    setOpening(true);
    setGateError('');
    try {
      if (event.guestCodesRequired) {
        const { data } = await apiClient.post<GuestSession & { token: string }>(eventPath + '/session', {
          code, guestName,
        });
        localStorage.setItem(tokenKey, data.token);
        setAccess({ token: data.token, guestName: data.guestName });
        setBalance(data);
        setCode('');
      } else {
        const name = guestName.trim();
        if (!name) {
          setGateError('Введите ваше имя');
          return;
        }
        const guestId = localStorage.getItem('guestId_' + eventId) ?? generateUUID();
        const { data } = await apiClient.get<GuestBalance>('/guest/usage/' + eventId + '/' + guestId);
        localStorage.setItem('guestId_' + eventId, guestId);
        localStorage.setItem('guestName_' + eventId + '_' + guestId, name);
        setAccess({ guestId, guestName: name });
        setBalance(data);
      }
    } catch (error) {
      if (!event.guestCodesRequired && isAxiosError(error) && error.response?.status === 401) {
        setEvent({ ...event, guestCodesRequired: true });
      }
      setGateError(isAxiosError<{ error?: string }>(error)
        ? error.response?.data?.error ?? 'Не удалось открыть камеру'
        : 'Не удалось открыть камеру');
    } finally {
      setOpening(false);
    }
  };

  const closeExpiredSession = (message: string) => {
    localStorage.removeItem(tokenKey);
    setAccess(null);
    setBalance(null);
    setGateError(message);
    if (event && !event.guestCodesRequired) setEvent({ ...event, guestCodesRequired: true });
  };

  const refreshRemaining = async () => {
    if (!access || refreshing) return;
    setRefreshing(true);
    try {
      const { data } = 'token' in access
        ? await apiClient.get<GuestSession>(eventPath + '/session', {
          headers: { Authorization: 'Bearer ' + access.token },
        })
        : await apiClient.get<GuestBalance>('/guest/usage/' + eventId + '/' + access.guestId);
      setBalance(data);
    } catch (error) {
      const response = isAxiosError<{ error?: string }>(error) ? error.response : undefined;
      if (response?.status === 401) {
        closeExpiredSession(response.data.error ?? 'Сессия завершилась. Откройте камеру снова');
      } else {
        showToast('Не удалось обновить остаток', 'error');
      }
    } finally {
      setRefreshing(false);
    }
  };

  const capture = async () => {
    if (!access || !canCapture || uploadLoading) return;
    const webcam = webcamRef.current;
    const video = webcam?.video;
    const imageSrc = webcam && video?.videoWidth && video.videoHeight
      ? webcam.getScreenshot({ width: video.videoWidth, height: video.videoHeight })
      : null;
    if (!imageSrc) {
      showToast('Не удалось сделать фото', 'error');
      return;
    }

    setUploadLoading(true);
    try {
      const blob = await (await fetch(imageSrc)).blob();
      const filteredBlob = await applyFilter(blob);
      const formData = new FormData();
      formData.append('photo', filteredBlob, 'photo.jpg');
      const headers: Record<string, string> = { 'Content-Type': 'multipart/form-data' };
      let uploadPath = eventPath + '/photos';
      if ('token' in access) {
        headers.Authorization = 'Bearer ' + access.token;
      } else {
        uploadPath = '/guest/upload';
        formData.append('eventId', eventId);
        formData.append('guestId', access.guestId);
        formData.append('guestName', access.guestName);
      }

      const { data } = await apiClient.post<GuestBalance>(uploadPath, formData, { headers });
      setBalance(data);
      if (data.remaining === 0) {
        showToast('🎉 Лимит достигнут! Спасибо за фото!', 'success');
      } else if (data.remaining <= 3) {
        showToast('✓ Фото загружено! Осталось: ' + data.remaining, 'success');
      } else {
        showToast('✓ Фото загружено!', 'success');
      }
    } catch (error) {
      const response = isAxiosError<{ error?: string } & Partial<GuestBalance>>(error) ? error.response : undefined;
      const message = response?.data?.error ?? 'Ошибка загрузки';
      if (typeof response?.data?.remaining === 'number') {
        setBalance({ remaining: response.data.remaining });
      }
      if (response?.status === 401) {
        closeExpiredSession(message);
      } else {
        showToast(message, 'error');
      }
    } finally {
      setUploadLoading(false);
    }
  };

  if (!event) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4 text-center text-white bg-black">
        {eventError || 'Загрузка…'}
      </div>
    );
  }

  if (!access || remaining === null) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-gradient-to-br from-slate-800 to-slate-900">
        <form onSubmit={handleContinue} className="w-full max-w-md p-6 space-y-4 rounded-2xl bg-slate-800 shadow-xl border border-slate-600">
          <h1 className="text-xl font-bold text-center text-white">{event.name}</h1>
          {event.guestCodesRequired && (
            <Input
              id="guest-access-code"
              label="Код с карточки"
              placeholder="000 000"
              inputMode="numeric"
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
              required
            />
          )}
          <Input
            id="guest-display-name"
            label={event.guestCodesRequired ? 'Фамилия и имя' : 'Ваше имя'}
            autoComplete={event.guestCodesRequired ? 'name' : 'given-name'}
            value={guestName}
            maxLength={80}
            onChange={(e) => setGuestName(e.target.value)}
            required={!event.guestCodesRequired}
          />
          {gateError && <p role="alert" className="text-sm text-rose-300">{gateError}</p>}
          <Button type="submit" className="w-full" disabled={opening || (event.guestCodesRequired && code.length !== 6)}>
            {opening ? 'Проверяем…' : 'Открыть камеру'}
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="relative w-full h-screen overflow-hidden bg-black">
      <Webcam
        audio={false}
        ref={webcamRef}
        screenshotFormat="image/jpeg"
        videoConstraints={{ facingMode: 'environment' }}
        onUserMediaError={(err) => setCameraError(typeof err === 'string' ? err : err.message)}
        className="absolute inset-0 object-contain w-full h-full"
      />
      
      {/* Top counter - guest name and remaining photos */}
      <div className="absolute left-0 right-0 top-0 flex justify-between items-start p-4 text-white">
        <div className="text-left">
          <div className="text-sm text-gray-300 uppercase tracking-widest">Гость</div>
          <div className="text-lg font-semibold">{access.guestName || 'Гость'}</div>
        </div>
        <div className="text-right backdrop-blur-md bg-white/10 border border-white/20 rounded-lg px-3 py-2">
          <div className="text-xs text-gray-300 uppercase tracking-widest">Осталось</div>
          <div className="text-3xl font-bold">{remaining}</div>
          {!canCapture && (
            <button
              type="button"
              onClick={refreshRemaining}
              disabled={refreshing}
              className="mt-1 text-xs text-indigo-200 underline disabled:opacity-50"
            >
              {refreshing ? 'Обновляем…' : 'Обновить остаток'}
            </button>
          )}
        </div>
      </div>

      {/* Bottom center camera button */}
      <div className="absolute left-0 right-0 flex justify-center gap-4 bottom-8 px-4">
        {/* Left filter button */}
        {filters.length > 1 && (
          <button
            onClick={() => handleFilterChange('prev')}
            className="w-16 h-16 flex items-center justify-center rounded-full bg-white/20 backdrop-blur-md border border-white/30 hover:bg-white/30 transition"
          >
            <ChevronLeft size={24} className="text-white" />
          </button>
        )}

        {/* Center camera button */}
        <button
          aria-label="Сделать снимок"
          onClick={capture}
          disabled={filterProcessing || uploadLoading || !canCapture}
          className="w-20 h-20 transition border-4 border-white rounded-full shadow-lg bg-white/30 backdrop-blur-md active:scale-95 disabled:opacity-50"
          style={{ boxShadow: '0 0 0 6px rgba(255,255,255,0.3)' }}
        >
          <div className="w-full h-full bg-white rounded-full"></div>
        </button>

        {/* Right filter button */}
        {filters.length > 1 && (
          <button
            onClick={() => handleFilterChange('next')}
            className="w-16 h-16 flex items-center justify-center rounded-full bg-white/20 backdrop-blur-md border border-white/30 hover:bg-white/30 transition"
          >
            <ChevronRight size={24} className="text-white" />
          </button>
        )}
      </div>

      {/* Filter name indicator */}
      {filters.length > 0 && (
        <div className="absolute left-0 right-0 text-center bottom-32">
          <div className="inline-block px-4 py-2 backdrop-blur-md bg-white/10 border border-white/20 rounded-full">
            <p className="text-sm font-semibold text-white">
              {filters[currentFilterIndex]?.name} ({currentFilterIndex + 1} из {filters.length})
            </p>
          </div>
        </div>
      )}

      {/* Bottom left status indicator */}
      <div className="absolute left-4 bottom-8 backdrop-blur-md bg-white/10 border border-white/20 rounded-lg px-3 py-2">
        <div className="text-xs text-gray-300 uppercase tracking-widest">Статус</div>
        <div className="text-sm font-semibold text-white">
          {uploadLoading ? '⏳ Загрузка...' : filterProcessing ? '🎨 Обработка...' : !canCapture ? '✓ Лимит достигнут' : '📸 Готово'}
        </div>
      </div>

      {cameraError && (
        <div className="absolute left-0 right-0 py-2 text-sm text-center text-red-400 bottom-28 bg-black/50">
          Ошибка камеры: {cameraError}
        </div>
      )}
    </div>
  );
};

export const GuestCameraPage = () => {
  const { eventId } = useParams();
  return eventId ? <GuestCamera key={eventId} eventId={eventId} /> : null;
};
