import { useParams, useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAppDispatch, useAppSelector } from '../app/store/hooks';
import { fetchEvent, updateEvent, deleteEvent, topUpEventPhotos } from '../features/eventSlice/eventSlice';
import { fetchAllFilters } from '../features/filtersSlice/filtersSlice';
import { selectAllFilters } from '../features/filtersSlice/selectors';
import { Filter } from '../entities/filter/types';
import QRCode from 'qrcode';
import { Card, Button, Input, FilterSelector, FilterMenu } from '../shared/ui';
import { useToast } from '../shared/context/ToastContext';
import { ChevronDown, X, Settings } from 'lucide-react';
import { GuestCodesPanel } from './components/GuestCodesPanel';
import { generateUUID } from '../shared/lib/uuid';
import { photoPrice, planGuestCapacity } from '../entities/event/plans';

const numberFormat = new Intl.NumberFormat('ru-RU');
const formatNumber = (value: number) => numberFormat.format(value);
const formatPrice = (frames: number) => numberFormat.format(BigInt(frames) * BigInt(photoPrice));

type TopUp = { requestId: string; kind: 'all' | 'code' };

type SharedTopUpBreakdownProps = {
  totalAfter: number;
  perGuest: number | null;
  perGuestAfter: number;
  reserve: number;
};

const SharedTopUpBreakdown = ({ totalAfter, perGuest, perGuestAfter, reserve }: SharedTopUpBreakdownProps) => (
  <>
    <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-800/70 p-3 text-sm text-slate-300">
      <div>
        <dt>На одного гостя</dt>
        <dd className="font-semibold text-white">
          {perGuest === null ? 'По назначению' : '+' + formatNumber(perGuest)}
        </dd>
        {perGuest !== null && <dd className="text-xs text-slate-400">Лимит станет {formatNumber(perGuestAfter)}</dd>}
      </div>
      <div>
        <dt>Новый общий лимит</dt>
        <dd className="font-semibold text-white">{formatNumber(totalAfter)}</dd>
      </div>
    </dl>
    {reserve > 0 && (
      <p className="text-sm text-slate-300">
        <strong className="text-indigo-200">+{formatNumber(reserve)} в общий резерв.</strong>{' '}
        Распределите эти кадры сами в блоке «Коды для гостей».
      </p>
    )}
  </>
);

export const EventDashboardPage = () => {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { showToast } = useToast();
  const { currentEvent, loading, error } = useAppSelector((state) => state.event);
  const allFilters = useAppSelector(selectAllFilters);
  const sharedLimitRef = useRef<HTMLDetailsElement>(null);

  const revealSharedLimit = () => {
    const section = sharedLimitRef.current;
    if (!section) return;
    section.open = true;
    section.querySelector('summary')?.focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start' });
  };
  
  const [qrImage, setQrImage] = useState<{ eventId: string; dataUrl: string }>();
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDate, setEditDate] = useState('');
  const [pendingFilter, setPendingFilter] = useState<{ eventId: string; filter: Filter } | null>(null);
  const selectedFilters = currentEvent?.filters ?? [];
  const selectedFilter = pendingFilter && pendingFilter.eventId === currentEvent?.id
    ? pendingFilter.filter
    : allFilters.find(filter => filter.id === currentEvent?.filterId);
  const [eventExtraShots, setEventExtraShots] = useState<{ eventId: string; amount: number }>();
  const [updating, setUpdating] = useState(false);
  const [topUp, setTopUp] = useState<TopUp | null>(null);
  const [topUpCode, setTopUpCode] = useState('');
  const [personalExtraShots, setPersonalExtraShots] = useState(1);
  const [topUpPending, setTopUpPending] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showFilterMenu, setShowFilterMenu] = useState(false);

  useEffect(() => {
    if (eventId && currentEvent?.id !== eventId) {
      dispatch(fetchEvent(eventId));
    }
    dispatch(fetchAllFilters());
  }, [eventId, currentEvent, dispatch]);

  useEffect(() => {
    if (eventId) {
      const guestUrl = `${window.location.origin}/guest/${eventId}`;
      let active = true;
      QRCode.toDataURL(guestUrl).then(dataUrl => {
        if (active) setQrImage({ eventId, dataUrl });
      }).catch(() => {});
      return () => { active = false; };
    }
  }, [eventId]);

  const handleUpdateEvent = async () => {
    if (!currentEvent) return;
    setUpdating(true);
    await dispatch(updateEvent({
      eventId: currentEvent.id,
      updates: { name: editName, date: editDate }
    }));
    setIsEditing(false);
    setUpdating(false);
  };

  const handleUpdateFilter = async (filter: Filter) => {
    if (!currentEvent) return;
    setPendingFilter({ eventId: currentEvent.id, filter });
    setUpdating(true);
    await dispatch(updateEvent({
      eventId: currentEvent.id,
      updates: { 
        filterId: filter.id,
        filterParams: filter.params
      }
    }));
    setUpdating(false);
    setPendingFilter(null);
    showToast('✅ Фильтр обновлён', 'success');
  };

  const openTopUp = (kind: TopUp['kind']) => {
    if (kind === 'code') {
      setPersonalExtraShots(1);
      setTopUpCode('');
    }
    setTopUp({ requestId: generateUUID(), kind });
  };

  const isPersonalTopUp = topUp?.kind === 'code';
  const guestCount = currentEvent?.guestCount ?? 1;
  const knownGuestCount = guestCount > 0 && !(currentEvent?.plan && guestCount === planGuestCapacity);
  const eventFrames = eventExtraShots && eventExtraShots.eventId === currentEvent?.id
    ? eventExtraShots.amount
    : knownGuestCount ? guestCount : 100;
  const validEventFrames = Number.isSafeInteger(eventFrames) && eventFrames >= 1 &&
    Number.isSafeInteger((currentEvent?.totalPhotos ?? 0) + eventFrames);
  const topUpAmount = isPersonalTopUp ? personalExtraShots : eventFrames;
  const validExtraShots = isPersonalTopUp
    ? Number.isInteger(personalExtraShots) && personalExtraShots >= 1 && personalExtraShots <= 50
    : validEventFrames;
  const perGuest = knownGuestCount && validEventFrames
    ? Math.floor(eventFrames / guestCount)
    : null;
  const reserve = validEventFrames ? eventFrames - (perGuest ?? 0) * guestCount : 0;
  const validTopUpCode = !isPersonalTopUp || topUpCode.length === 6;

  const handleConfirmPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!currentEvent || !topUp || topUpPending || !validExtraShots || !validTopUpCode) return;
    setTopUpPending(true);
    try {
      await dispatch(topUpEventPhotos({
        eventId: currentEvent.id,
        amount: isPersonalTopUp ? personalExtraShots : undefined,
        totalFrames: isPersonalTopUp ? undefined : eventFrames,
        requestId: topUp.requestId,
        code: isPersonalTopUp ? topUpCode : undefined,
      })).unwrap();
      showToast(
        isPersonalTopUp
          ? 'Коду добавлено кадров: ' + topUpAmount
          : 'Общий лимит пополнен. Добавлено кадров: ' + formatNumber(eventFrames),
        'success',
      );
      setTopUp(null);
    } catch (error) {
      showToast(typeof error === 'string' ? error : 'Не удалось пополнить лимит', 'error');
    } finally {
      setTopUpPending(false);
    }
  };

  const handleConfirmDelete = async () => {
    setShowDeleteConfirm(false);
    await dispatch(deleteEvent(eventId!));
    navigate('/');
  };

  const handleDeleteEvent = () => {
    setShowDeleteConfirm(true);
  };

  if (loading) return <div className="p-8 text-center text-gray-400">Загрузка...</div>;
  if (error) return <div className="p-8 text-center text-red-500">Ошибка: {error}</div>;
  if (!currentEvent || currentEvent.id !== eventId) return <div className="p-8 text-center text-gray-400">Событие не найдено</div>;

  const albumUrl = `/album/${eventId}`;
  const updateEventFrames = (amount: number) => setEventExtraShots({ eventId: currentEvent.id, amount });
  const sharedTopUp = {
    totalAfter: currentEvent.totalPhotos + eventFrames,
    perGuest,
    perGuestAfter: currentEvent.photosPerGuest + (perGuest ?? 0),
    reserve,
  };
  const qrDataUrl = qrImage?.eventId === eventId ? qrImage.dataUrl : undefined;

  return (
    <div className="min-h-screen p-4 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 pb-20">
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute w-80 h-80 bg-indigo-500 rounded-full opacity-5 blur-3xl top-20 -left-40"></div>
      </div>
      <div className="relative z-10 max-w-2xl mx-auto">
        <Card>
          {/* Режим просмотра */}
          {!isEditing ? (
            <div className="space-y-6">
              <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
                <div>
                  <h1 className="mb-2 text-2xl font-bold text-white">{currentEvent.name}</h1>
                  <p className="text-gray-300">Дата: {new Date(currentEvent.date).toLocaleDateString()}</p>
                  <p className="text-gray-300">Категория: {currentEvent.category}</p>
                  {currentEvent.plan && <p className="text-gray-300">Тариф: {currentEvent.plan}</p>}
                  {knownGuestCount ? (
                    <>
                      <p className="text-gray-300">Базовый лимит на гостя: {currentEvent.photosPerGuest} фото</p>
                      <p className="text-gray-300">Количество гостей: {formatNumber(guestCount)}</p>
                    </>
                  ) : <p className="text-gray-300">До {formatNumber(guestCount)} гостевых кодов</p>}
                  <p className="text-gray-300">Всего фото: {currentEvent.usedPhotos ?? 0} / {currentEvent.totalPhotos ?? (currentEvent.guestCount * currentEvent.photosPerGuest)}</p>
                </div>
                <div className="flex flex-col w-full gap-2 sm:flex-row sm:w-auto">
                  <Button variant="secondary" onClick={() => {
                    setEditName(currentEvent.name);
                    setEditDate(currentEvent.date);
                    setIsEditing(true);
                  }}>Редактировать</Button>
                  <Button variant="secondary" onClick={handleDeleteEvent} className="bg-red-600 hover:bg-red-700">Удалить событие</Button>
                </div>
              </div>

              <details id="event-photo-limit" ref={sharedLimitRef} className="group scroll-mt-4 rounded-lg border border-slate-600 bg-slate-700/50">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 [&::-webkit-details-marker]:hidden">
                  <span className="font-semibold text-white">Общий лимит события</span>
                  <span className="flex items-center gap-2 text-sm text-slate-300">
                    {formatNumber(currentEvent.totalPhotos)} кадров
                    <ChevronDown aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180" size={18} />
                  </span>
                </summary>
                <div className="space-y-3 border-t border-slate-600 p-4">
                  <p className="text-sm text-slate-300">
                    {knownGuestCount
                      ? 'Расчёт по числу мест в событии (' + formatNumber(guestCount) + ').'
                      : 'У тарифа нет фиксированного числа гостей.'}
                  </p>
                  <div className="max-w-xs">
                    <Input
                      id="event-extra-photos"
                      label="Сколько кадров добавить"
                      type="number"
                      min={1}
                      value={eventFrames || ''}
                      onChange={e => updateEventFrames(Number(e.target.value))}
                      aria-describedby={eventFrames !== 0 && !validEventFrames ? 'event-extra-photos-error' : undefined}
                    />
                  </div>
                  {eventFrames !== 0 && !validEventFrames && (
                    <p id="event-extra-photos-error" className="text-sm text-rose-300">
                      {eventFrames < 1 || !Number.isInteger(eventFrames)
                        ? 'Введите целое число больше нуля.'
                        : 'Слишком большое количество кадров.'}
                    </p>
                  )}
                  {validEventFrames && <SharedTopUpBreakdown {...sharedTopUp} />}
                  <div className="flex flex-wrap items-center gap-3">
                    <Button onClick={() => openTopUp('all')} disabled={updating || !validEventFrames} className="disabled:opacity-50">
                      Пополнить общий лимит
                    </Button>
                    {validEventFrames && <span className="text-sm font-semibold text-emerald-300">{formatPrice(eventFrames)} ₽</span>}
                  </div>
                </div>
              </details>

              {/* Блок фильтра */}
              <div className="p-4 rounded-lg bg-slate-700/50 border border-slate-600">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-white flex items-center gap-2">
                    <span>🎨</span> Выберите фильтр
                  </h3>
                  <button
                    onClick={() => setShowFilterMenu(true)}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg transition flex items-center gap-2"
                  >
                    <Settings size={16} />
                    Все фильтры
                  </button>
                </div>
                
                {selectedFilters.length > 0 ? (
                  // Для плана показываем несколько фильтров
                  <div className="space-y-2">
                    <div className="text-sm text-gray-400">Фильтры события:</div>
                    {selectedFilters.map((filter, index) => (
                      <div key={index} className="p-2 rounded bg-slate-600/50 border border-slate-500">
                        <div className="font-medium text-white">{index + 1}. {filter.name}</div>
                        {filter.description && (
                          <div className="text-xs text-gray-400">{filter.description}</div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : selectedFilter ? (
                  // Для обычного события показываем один фильтр
                  <>
                    <div className="mb-2 text-white font-medium">{selectedFilter.name}</div>
                    {selectedFilter.description && (
                      <div className="text-sm text-gray-400 mb-2">{selectedFilter.description}</div>
                    )}
                    <FilterSelector
                      onSelectFilter={handleUpdateFilter}
                      currentFilterId={selectedFilter?.id}
                    />
                  </>
                ) : (
                  <div className="text-gray-400">Выберите фильтр</div>
                )}
              </div>

              {/* QR-код */}
              <div className="text-center">
                <h2 className="mb-2 text-lg font-semibold text-white">QR-код для гостей</h2>
                {qrDataUrl && <img src={qrDataUrl} alt="QR" className="w-48 h-48 mx-auto" />}
              </div>
              <GuestCodesPanel
                key={currentEvent.id}
                eventId={currentEvent.id}
                eventName={currentEvent.name}
                qrDataUrl={qrDataUrl}
                totalPhotos={currentEvent.totalPhotos}
                reservePhotos={currentEvent.reservePhotos ?? 0}
                plannedGuests={knownGuestCount ? guestCount : 0}
                onTopUp={() => openTopUp('code')}
                onOpenSharedLimit={revealSharedLimit}
              />

              {/* Ссылки */}
              <div className="space-y-2 text-center">
                <a href={albumUrl} target="_blank" className="block text-indigo-400 hover:text-indigo-300 underline">Открыть альбом</a>
                <Button variant="secondary" onClick={() => navigator.clipboard.writeText(`${window.location.origin}/guest/${eventId}`)}>
                  Скопировать ссылку для гостей
                </Button>
              </div>
            </div>
          ) : (
            // Режим редактирования
            <div className="space-y-4">
              <h2 className="text-xl font-semibold text-white">Редактирование события</h2>
              <Input
                label="Название"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
              <Input
                type="date"
                label="Дата"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
              />
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button onClick={handleUpdateEvent} disabled={updating}>Сохранить</Button>
                <Button variant="secondary" onClick={() => setIsEditing(false)}>Отмена</Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      {topUp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="photo-top-up-title" className="w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl">
            <Card>
              <form onSubmit={handleConfirmPayment}>
                <h2 id="photo-top-up-title" className="mb-4 text-2xl font-bold text-white">
                  {isPersonalTopUp ? 'Докупить кадры для кода' : 'Пополнение общего лимита'}
                </h2>
                <div className="mb-5 space-y-3 text-sm text-slate-300">
                  {isPersonalTopUp ? (
                    <Input
                      id="photo-top-up-code"
                      label="Код гостя"
                      placeholder="000 000"
                      inputMode="numeric"
                      autoComplete="off"
                      autoFocus
                      value={topUpCode}
                      onChange={event => setTopUpCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                      disabled={topUpPending}
                      required
                    />
                  ) : null}
                  <Input
                    id="photo-top-up-amount"
                    label="Дополнительные кадры"
                    type="number"
                    min={1}
                    max={isPersonalTopUp ? 50 : undefined}
                    value={topUpAmount || ''}
                    onChange={event => {
                      const amount = Number(event.target.value);
                      if (isPersonalTopUp) setPersonalExtraShots(amount);
                      else updateEventFrames(amount);
                    }}
                    disabled={topUpPending}
                  />
                  {validExtraShots && (isPersonalTopUp
                    ? <p>К общему лимиту: +{formatNumber(topUpAmount)}</p>
                    : <SharedTopUpBreakdown {...sharedTopUp} />)}
                  <p className="text-base font-semibold text-emerald-300">
                    К оплате: {formatPrice(validExtraShots ? topUpAmount : 0)} ₽
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={topUpPending || !validExtraShots || !validTopUpCode}>Оплатить</Button>
                  <Button type="button" variant="secondary" onClick={() => setTopUp(null)} disabled={topUpPending}>Отмена</Button>
                </div>
              </form>
            </Card>
          </div>
        </div>
      )}

      {/* Диалог подтверждения удаления */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <Card className="relative max-w-sm p-6 mx-4">
            <button
              onClick={() => setShowDeleteConfirm(false)}
              className="absolute text-gray-400 top-4 right-4 hover:text-gray-200"
            >
              <X size={20} />
            </button>
            <h2 className="mb-4 text-2xl font-bold text-red-400">Удалить событие?</h2>
            <p className="mb-6 text-gray-300">
              Это действие необратимо! Событие и все загруженные фото будут удалены без возможности восстановления.
            </p>
            <div className="flex gap-2">
              <Button
                onClick={handleConfirmDelete}
                disabled={updating}
                className="flex-1 bg-red-600 hover:bg-red-700"
              >
                Удалить
              </Button>
              <Button
                variant="secondary"
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1"
              >
                Отмена
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Filter Menu Modal */}
      <FilterMenu 
        isOpen={showFilterMenu}
        onClose={() => setShowFilterMenu(false)}
      />
    </div>
  );
};
