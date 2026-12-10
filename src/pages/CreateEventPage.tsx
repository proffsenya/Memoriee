import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../app/store/hooks';
import { createEvent, createPlanPurchase } from '../features/eventSlice/eventSlice';
import { fetchAllFilters } from '../features/filtersSlice/filtersSlice';
import { selectAllFilters } from '../features/filtersSlice/selectors';
import { Card, Input, Button, FilterSelector, FilterMenu } from '../shared/ui';
import { ChevronLeft, X, Settings, Info } from 'lucide-react';
import { useToast } from '../shared/context/ToastContext';
import { Filter } from '../entities/filter/types';
import { eventPlans, extraPhotosPerEventLimit, isEventPlanName, photoPrice } from '../entities/event/plans';
import type { PlanEventDetails } from '../entities/event/types';
import { generateUUID } from '../shared/lib/uuid';

const categories = [
  { name: 'Свадьба', emoji: '💍' },
  { name: 'День рождения', emoji: '🎂' },
  { name: 'Корпоратив', emoji: '💼' },
  { name: 'Путешествие', emoji: '✈️' },
  { name: 'Другое', emoji: '🎉' }
];

const PAST_DATE_ERROR = 'Дата мероприятия не может быть в прошлом';
const eventDateFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Moscow',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export const CreateEventPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { showToast } = useToast();
  const allFilters = useAppSelector(selectAllFilters);

  const requestedPlan = searchParams.get('plan');
  const planName = isEventPlanName(requestedPlan) ? requestedPlan : null;
  const plan = planName ? eventPlans[planName] : null;
  const needsSecondEvent = plan?.eventCount === 2;
  const steps = plan && !needsSecondEvent ? [1, 2, 3, 5] : [1, 2, 3, 4, 5];

  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [dateError, setDateError] = useState<string | null>(null);
  const [category, setCategory] = useState(searchParams.get('category') || 'Свадьба');
  const [selectedFilter, setSelectedFilter] = useState<Filter | null>(null);
  const [selectedFilters, setSelectedFilters] = useState<Filter[]>([]);
  const [guestCount, setGuestCount] = useState(20);
  const [photosPerGuest, setPhotosPerGuest] = useState(30);
  const [extraPhotos, setExtraPhotos] = useState(0);
  const [secondEvent, setSecondEvent] = useState<PlanEventDetails>({
    name: '', date: '', category: 'Другое', extraPhotos: 0,
  });
  const [secondDateError, setSecondDateError] = useState<string | null>(null);
  const purchaseRequest = useRef<{ id: string; details: string } | null>(null);
  const confirming = useRef(false);
  const [loading, setLoading] = useState(false);
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [openDropdownIndex, setOpenDropdownIndex] = useState<number | null>(null);
  const [dropdownPosition, setDropdownPosition] = useState<{ top: number; left: number; width: number } | null>(null);

  useEffect(() => {
    dispatch(fetchAllFilters());
  }, [dispatch]);

  // Set default filter (first preset)
  useEffect(() => {
    if (allFilters.length > 0 && !selectedFilter) {
      const defaultFilter = allFilters.find((f) => f.type === 'preset');
      if (defaultFilter) {
        setSelectedFilter(defaultFilter);
      }
    }
  }, [allFilters, selectedFilter]);

  // Запретить скролл когда открыт dropdown
  useEffect(() => {
    if (openDropdownIndex !== null) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [openDropdownIndex]);

  const today = eventDateFormatter.format();
  const displayedDateError = dateError ?? (date && date < today ? PAST_DATE_ERROR : null);
  const displayedSecondDateError = secondDateError ?? (secondEvent.date && secondEvent.date < today ? PAST_DATE_ERROR : null);
  const areFiltersSelected = plan ? selectedFilters.length === plan.filterCount : Boolean(selectedFilter);
  const planEvents: PlanEventDetails[] = [{ name, date, category, extraPhotos }];
  if (needsSecondEvent) planEvents.push(secondEvent);
  const totalExtraPhotos = planEvents.reduce((total, event) => total + event.extraPhotos, 0);
  const includedPhotos = plan ? plan.eventCount * plan.photosPerEvent : 0;
  const totalPhotos = plan ? includedPhotos + totalExtraPhotos : guestCount * photosPerGuest;
  const totalPrice = plan ? plan.price + totalExtraPhotos * photoPrice : totalPhotos * photoPrice;

  const returnToDate = (error: string, eventIndex = 0) => {
    if (eventIndex === 1) {
      setSecondDateError(error);
      setStep(4);
    } else {
      setDateError(error);
      setStep(3);
    }
    setShowPaymentDialog(false);
  };

  const checkDate = (eventIndex = 0) => {
    const eventDate = eventIndex === 1 ? secondEvent.date : date;
    if (eventDate && eventDate >= eventDateFormatter.format()) return true;
    returnToDate(eventDate ? PAST_DATE_ERROR : 'Выберите дату мероприятия', eventIndex);
    return false;
  };

  const checkCheckout = () => {
    if (!checkDate() || (needsSecondEvent && !checkDate(1))) return false;
    if (!areFiltersSelected) {
      showToast(plan ? 'Выберите все фильтры тарифа' : 'Выберите фильтр', 'error');
      setStep(3);
      setShowPaymentDialog(false);
      return false;
    }
    return true;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 5 && checkCheckout()) setShowPaymentDialog(true);
  };

  const handleConfirmPayment = async () => {
    if (confirming.current || !checkCheckout()) return;
    confirming.current = true;
    setLoading(true);
    try {
      if (planName) {
        const payload = { plan: planName, events: planEvents, filterIds: selectedFilters.map(filter => filter.id) };
        const details = JSON.stringify(payload);
        if (purchaseRequest.current?.details !== details) {
          purchaseRequest.current = { id: generateUUID(), details };
        }
        const action = await dispatch(createPlanPurchase({ ...payload, requestId: purchaseRequest.current.id }));
        if (createPlanPurchase.rejected.match(action)) {
          const error = action.payload;
          if (error?.code === 'INVALID_EVENT_DATE') {
            returnToDate(error.error, error.eventIndex);
          } else {
            showToast(error?.error ?? 'Не удалось оформить тариф', 'error');
            setShowPaymentDialog(false);
          }
          return;
        }
        const { events } = action.payload;
        setShowPaymentDialog(false);
        showToast(needsSecondEvent ? 'Тариф оформлен. Мероприятия доступны в истории' : 'Тариф оформлен', 'success');
        navigate(!needsSecondEvent && events.length === 1 ? '/event/' + events[0].id + '/dashboard' : '/history');
        return;
      }

      if (!selectedFilter) return;
      const action = await dispatch(createEvent({
        name: name.trim(), date, category, photosPerGuest, guestCount,
        filterId: selectedFilter.id, filterParams: selectedFilter.params,
      }));
      if (createEvent.rejected.match(action)) {
        if (action.payload) {
          returnToDate(action.payload);
          return;
        }
        throw action.error;
      }
      setShowPaymentDialog(false);
      showToast('Событие создано! Оплачено ' + totalPrice + ' ₽', 'success');
      setTimeout(() => navigate('/event/' + action.payload.id + '/dashboard'), 1500);
    } catch (error) {
      console.error('Event creation error:', error);
      showToast('Ошибка создания события', 'error');
      setShowPaymentDialog(false);
    } finally {
      confirming.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen pb-20 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800">
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute bg-indigo-500 rounded-full w-80 h-80 opacity-5 blur-3xl top-20 -left-40"></div>
      </div>

      <div className="relative z-10 max-w-2xl px-4 mx-auto">
        {/* Header */}
        <div className="flex items-center gap-4 py-6 mb-8">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="p-2 transition rounded-lg hover:bg-slate-700"
          >
            <ChevronLeft size={24} className="text-white" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-white">{needsSecondEvent ? 'Мероприятия по тарифу' : 'Новое событие'}</h1>
            <p className="text-sm text-gray-400">Шаг {steps.indexOf(step) + 1} из {steps.length}</p>
          </div>
        </div>

        {/* Progress bar */}
        <div className="mb-8">
          <div className="flex gap-2">
            {steps.map((s) => (
              <div
                key={s}
                className={`h-1 flex-1 rounded-full transition ${s <= step ? 'bg-gradient-to-r from-indigo-500 to-blue-500' : 'bg-slate-700'}`}
              />
            ))}
          </div>
        </div>

        <Card>
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Step 1: Occasion */}
            {step === 1 && (
              <div className="space-y-4">
                <h2 className="flex items-center gap-2 text-xl font-semibold text-white">
                  <span>🎯</span> {needsSecondEvent ? 'Тип первого мероприятия' : 'Какой тип события?'}
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  {categories.map((cat) => (
                    <button
                      type="button"
                      key={cat.name}
                      onClick={() => { setCategory(cat.name); setStep(2); }}
                      className={`p-4 rounded-xl border-2 transition text-center ${
                        category === cat.name
                          ? 'border-indigo-500 bg-indigo-500/10'
                          : 'border-slate-700 hover:border-slate-600'
                      }`}
                    >
                      <div className="mb-2 text-3xl">{cat.emoji}</div>
                      <div className="font-medium text-white">{cat.name}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Step 2: Event name */}
            {step === 2 && (
              <div className="space-y-4">
                <h2 className="flex items-center gap-2 text-xl font-semibold text-white">
                  <span>📝</span> {needsSecondEvent ? 'Название первого мероприятия' : 'Название события'}
                </h2>
                <p className="text-sm text-gray-400">Это увидят гости при сканировании QR</p>
                <Input
                  placeholder="Например: Свадьба Иван & Мария"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                />
                <div className="flex gap-2">
                  <Button type="button" onClick={() => setStep(1)} variant="secondary" className="flex-1">Назад</Button>
                  <Button type="button" onClick={() => name.trim() && setStep(3)} className="flex-1">Далее</Button>
                </div>
              </div>
            )}

            {/* Step 3: Date and filter */}
            {step === 3 && (
              <div className="space-y-4 pb-32">
                <h2 className="flex items-center gap-2 text-xl font-semibold text-white">
                  <span>📅</span> {needsSecondEvent ? 'Дата первого мероприятия' : 'Когда событие?'}
                </h2>
                <Input
                  type="date"
                  aria-label="Дата мероприятия"
                  aria-invalid={Boolean(displayedDateError)}
                  aria-describedby={displayedDateError ? 'event-date-error' : undefined}
                  value={date}
                  min={today}
                  onChange={e => {
                    setDate(e.target.value);
                    setDateError(null);
                  }}
                  required
                />
                {displayedDateError && (
                  <p id="event-date-error" role="alert" className="text-sm text-red-300">{displayedDateError}</p>
                )}
                
                <div className="mt-6">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
                      <span>🎨</span> Выберите фильтр
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowFilterMenu(true)}
                      className="flex items-center gap-2 px-4 py-2 text-sm text-white transition bg-blue-600 rounded-lg hover:bg-blue-700"
                    >
                      <Settings size={16} />
                      Все фильтры
                    </button>
                  </div>

                  {allFilters.length > 0 ? (
                    <>
                      {plan && (
                        <div className="flex gap-3 p-3 mb-4 border border-blue-700 rounded-lg bg-blue-900/30">
                          <Info size={16} className="text-blue-400 flex-shrink-0 mt-0.5" />
                          <div className="text-sm text-blue-300">
                            <p className="font-semibold">Тариф: {planName}</p>
                            {needsSecondEvent && <p>Эти фильтры будут доступны на обоих мероприятиях.</p>}
                            <p>Выберите {plan.filterCount} {plan.filterCount === 1 ? 'фильтр' : 'фильтра'}. Кадров на мероприятие: {plan.photosPerEvent}.</p>
                          </div>
                        </div>
                      )}

                      {plan ? (
                        // Для плана показываем несколько селекторов
                        <div className="space-y-3 mb-4">
                          {Array.from({ length: plan.filterCount }).map((_, index) => (
                            <div key={index}>
                              <p className="text-sm text-gray-400 mb-2">Фильтр {index + 1}</p>
                              <div>
                                <button
                                  type="button"
                                  disabled={index > selectedFilters.length}
                                  onClick={(e) => {
                                    const button = (e.target as HTMLElement).closest('button');
                                    if (button) {
                                      const rect = button.getBoundingClientRect();
                                      setDropdownPosition({
                                        top: rect.bottom + 4,
                                        left: rect.left,
                                        width: rect.width
                                      });
                                    }
                                    setOpenDropdownIndex(openDropdownIndex === index ? null : index);
                                  }}
                                  className="w-full px-3 py-2 border border-slate-600 rounded-md bg-slate-700 text-sm font-medium text-white hover:bg-slate-600 transition disabled:opacity-50"
                                >
                                  {selectedFilters[index]?.name || 'Выбрать фильтр'}
                                </button>
                              </div>
                              {/* Dropdown меню - показывается только если открыт */}
                              {openDropdownIndex === index && dropdownPosition && (
                                <div 
                                  className="fixed bg-slate-700 border border-slate-600 rounded-md shadow-lg z-50 max-h-48 overflow-y-auto"
                                  style={{
                                    top: `${dropdownPosition.top}px`,
                                    left: `${dropdownPosition.left}px`,
                                    width: `${dropdownPosition.width}px`
                                  }}
                                >
                                  {allFilters.map((filter) => (
                                    <button
                                      type="button"
                                      key={filter.id}
                                      disabled={selectedFilters.some((selected, slot) => slot !== index && selected.id === filter.id)}
                                      onClick={() => {
                                        const newFilters = [...selectedFilters];
                                        newFilters[index] = filter;
                                        setSelectedFilters(newFilters);
                                        setOpenDropdownIndex(null); // Закрываем dropdown после выбора
                                        setDropdownPosition(null);
                                      }}
                                      className={`w-full text-left px-3 py-2 text-sm transition disabled:opacity-50 ${
                                        selectedFilters[index]?.id === filter.id
                                          ? 'bg-blue-600 text-white'
                                          : 'text-gray-200 hover:bg-slate-600'
                                      }`}
                                    >
                                      <div className="font-medium">{filter.name}</div>
                                      {filter.description && (
                                        <div className="text-xs opacity-75">{filter.description}</div>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        // Для обычного события один селектор
                        <>
                          <div className="p-3 mb-3 border rounded-lg bg-slate-700/50 border-slate-600">
                            <p className="mb-2 text-xs tracking-wider text-gray-400 uppercase">Выбранный фильтр</p>
                            <p className="text-lg font-semibold text-white">{selectedFilter?.name || 'Не выбран'}</p>
                          </div>
                          <FilterSelector
                            onSelectFilter={setSelectedFilter}
                            currentFilterId={selectedFilter?.id}
                          />
                        </>
                      )}
                    </>
                  ) : (
                    <p className="py-4 text-center text-gray-400">Загрузка фильтров...</p>
                  )}
                </div>

                <div className="flex gap-2 mt-6">
                  <Button type="button" onClick={() => setStep(2)} variant="secondary" className="flex-1">Назад</Button>
                  <Button
                    type="button"
                    onClick={() => {
                      if (checkDate() && areFiltersSelected) setStep(plan && !needsSecondEvent ? 5 : 4);
                    }}
                    disabled={!date || Boolean(displayedDateError) || !areFiltersSelected}
                    className="flex-1"
                  >
                    Далее
                  </Button>
                </div>
              </div>
            )}

            {step === 4 && needsSecondEvent && (
              <div className="space-y-4">
                <h2 className="text-xl font-semibold text-white">Второе мероприятие</h2>
                <Input
                  id="second-event-name"
                  label="Название второго мероприятия"
                  value={secondEvent.name}
                  onChange={event => setSecondEvent({ ...secondEvent, name: event.target.value })}
                  required
                />
                <Input
                  id="second-event-date"
                  label="Дата второго мероприятия"
                  type="date"
                  min={today}
                  value={secondEvent.date}
                  aria-invalid={Boolean(displayedSecondDateError)}
                  aria-describedby={displayedSecondDateError ? 'second-event-date-error' : undefined}
                  onChange={event => {
                    setSecondEvent({ ...secondEvent, date: event.target.value });
                    setSecondDateError(null);
                  }}
                  required
                />
                {displayedSecondDateError && (
                  <p id="second-event-date-error" role="alert" className="text-sm text-red-300">{displayedSecondDateError}</p>
                )}
                <div>
                  <label htmlFor="second-event-category" className="block mb-2 text-sm font-medium text-gray-200">
                    Тип второго мероприятия
                  </label>
                  <select
                    id="second-event-category"
                    value={secondEvent.category}
                    onChange={event => setSecondEvent({ ...secondEvent, category: event.target.value })}
                    className="w-full px-4 py-3 text-white rounded-lg border border-slate-700 bg-slate-800"
                  >
                    {categories.map(category => <option key={category.name}>{category.name}</option>)}
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button type="button" onClick={() => setStep(3)} variant="secondary" className="flex-1">Назад</Button>
                  <Button
                    type="button"
                    onClick={() => { if (checkDate(1)) setStep(5); }}
                    disabled={!secondEvent.name.trim() || !secondEvent.date || Boolean(displayedSecondDateError)}
                    className="flex-1 disabled:opacity-50"
                  >
                    Далее
                  </Button>
                </div>
              </div>
            )}

            {/* Step 4: Guests and photos */}
            {step === 4 && !plan && (
              <div className="space-y-6">
                <h2 className="flex items-center gap-2 text-xl font-semibold text-white">
                  <span>👥</span> Сколько гостей?
                </h2>
                <div className="p-6 border bg-slate-700/50 border-slate-600 rounded-xl">
                  <div className="mb-4 text-center">
                    <div className="flex items-center justify-center gap-3 mb-2">
                      <div className="text-4xl font-bold text-white">{guestCount}</div>
                      <div className="text-sm text-gray-400">гостей</div>
                    </div>
                    <input
                      type="range"
                      min="1"
                      max="250"
                      value={guestCount}
                      onChange={e => setGuestCount(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                </div>

                <h3 className="flex items-center gap-2 mt-6 text-lg font-semibold text-white">
                  <span>📸</span> Фото на одного гостя?
                </h3>
                <div className="p-6 border bg-slate-700/50 border-slate-600 rounded-xl">
                  <div className="mb-4 text-center">
                    <div className="flex items-center justify-center gap-3 mb-2">
                      <div className="text-4xl font-bold text-white">{photosPerGuest}</div>
                      <div className="text-sm text-gray-400">фото/гостя</div>
                    </div>
                    <input
                      type="range"
                      min="1"
                      max="50"
                      value={photosPerGuest}
                      onChange={e => setPhotosPerGuest(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                </div>

                {/* Price preview */}
                <div className="p-4 border bg-gradient-to-r from-indigo-500/20 to-blue-500/20 border-indigo-500/50 rounded-xl">
                  <div className="grid grid-cols-3 gap-4 text-center">
                    <div>
                      <p className="text-sm text-gray-400">Всего фото</p>
                      <p className="text-2xl font-bold text-indigo-400">{totalPhotos}</p>
                    </div>
                    <div className="border-l border-r border-slate-600">
                      <p className="text-sm text-gray-400">Цена/фото</p>
                      <p className="text-2xl font-bold text-blue-400">{photoPrice} ₽</p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-400">К оплате</p>
                      <p className="text-2xl font-bold text-transparent bg-gradient-to-r from-indigo-400 to-blue-400 bg-clip-text">{totalPrice} ₽</p>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button type="button" onClick={() => setStep(3)} variant="secondary" className="flex-1">Назад</Button>
                  <Button type="button" onClick={() => setStep(5)} className="flex-1">Далее</Button>
                </div>
              </div>
            )}

            {step === 5 && (
              <div className="space-y-6">
                <h2 className="text-xl font-semibold text-white">Проверьте данные</h2>

                {plan ? (
                  <div className="space-y-4">
                    <div className="p-4 border border-green-700 rounded-lg bg-green-900/30">
                      <p className="font-semibold text-green-300">Тариф «{planName}»</p>
                      <p className="text-sm text-green-300">Фильтры: {selectedFilters.map(filter => filter.name).join(', ')}</p>
                    </div>
                    {planEvents.map((event, index) => (
                      <div key={index} className="p-4 space-y-3 border rounded-xl bg-slate-700/50 border-slate-600">
                        <div>
                          <p className="font-semibold text-white">{event.name}</p>
                          <p className="text-sm text-gray-300">{event.date} · {event.category}</p>
                          <p className="text-sm text-green-300">{plan.photosPerEvent} кадров включено</p>
                        </div>
                        <Input
                          id={'package-extra-photos-' + index}
                          label="Дополнительные кадры для этого мероприятия"
                          type="number"
                          min={0}
                          max={extraPhotosPerEventLimit}
                          step={1}
                          value={event.extraPhotos || ''}
                          placeholder="0"
                          onChange={input => {
                            const amount = Number(input.target.value);
                            if (index === 0) setExtraPhotos(amount);
                            else setSecondEvent({ ...secondEvent, extraPhotos: amount });
                          }}
                        />
                      </div>
                    ))}
                    <p className="text-sm text-gray-400">
                      Дополнительные кадры стоят {photoPrice} ₽ за кадр и поступают в резерв выбранного мероприятия.
                    </p>
                  </div>
                ) : (
                  <div className="p-4 space-y-1 border rounded-xl bg-slate-700/50 border-slate-600">
                    <p className="font-semibold text-white">{name}</p>
                    <p className="text-sm text-gray-300">{date} · {category}</p>
                  </div>
                )}

                <div className="p-4 space-y-2 border rounded-xl bg-slate-700/50 border-slate-600">
                  <div className="flex items-center justify-between text-white">
                    <span>Всего кадров</span>
                    <strong>{totalPhotos}</strong>
                  </div>
                  <div className="flex items-center justify-between text-lg font-bold text-indigo-300">
                    <span>{plan ? 'Стоимость' : 'К оплате'}</span>
                    <span>{totalPrice} ₽</span>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button type="button" onClick={() => setStep(steps.at(-2) ?? 3)} variant="secondary" className="flex-1">Назад</Button>
                  <Button type="submit" disabled={loading} className="flex-1">
                    {plan ? 'Оформить тариф' : 'Оплатить ' + totalPrice + ' ₽'}
                  </Button>
                </div>
              </div>
            )}
          </form>
        </Card>
      </div>

      {/* Диалог оплаты при создании события */}
      {showPaymentDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <Card className="relative w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 mx-4">
            <button
              type="button"
              disabled={loading}
              onClick={() => setShowPaymentDialog(false)}
              className="absolute text-gray-400 top-4 right-4 hover:text-gray-200"
              aria-label="Закрыть"
            >
              <X size={20} />
            </button>
            <h2 className="mb-4 text-2xl font-bold text-white">{plan ? 'Подтверждение тарифа' : 'Оплата за событие'}</h2>
            <div className="mb-6 space-y-3">
              {plan ? (
                <>
                  <p className="font-semibold text-white">Тариф «{planName}»</p>
                  <ul className="space-y-2 text-sm text-gray-300">
                    {planEvents.map((event, index) => (
                      <li key={index} className="flex justify-between gap-3">
                        <span className="break-all">{event.name}</span>
                        <span className="shrink-0">{plan.photosPerEvent + event.extraPhotos} кадров</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm text-gray-400">Тестовое оформление без списания денег.</p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-white">{name}</p>
                  <p className="text-sm text-gray-300">{guestCount} гостей · {photosPerGuest} кадров на гостя · {photoPrice} ₽ за кадр</p>
                </>
              )}
              <div className="flex justify-between pt-3 border-t border-slate-600 text-lg font-bold text-emerald-400">
                <span>{plan ? 'Стоимость' : 'К оплате'}</span>
                <span>{totalPrice} ₽</span>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                onClick={handleConfirmPayment}
                disabled={loading}
                className="flex-1"
              >
                {loading ? 'Обработка…' : plan ? 'Подтвердить' : 'Оплатить ' + totalPrice + ' ₽'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={loading}
                onClick={() => setShowPaymentDialog(false)}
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