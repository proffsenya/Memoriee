import { useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useAppDispatch } from '../../app/store/hooks';
import { allocateEventReserve } from '../../features/eventSlice/eventSlice';
import { useToast } from '../../shared/context/ToastContext';
import { generateUUID } from '../../shared/lib/uuid';
import { Button, Card, Input } from '../../shared/ui';

type ReserveAllocationProps = {
  eventId: string;
  reservePhotos: number;
  activeCodes: number;
  everyoneCount: number;
  ready: boolean;
  onOpenSharedLimit: () => void;
};

const formatNumber = new Intl.NumberFormat('ru-RU');

export const ReserveAllocation = ({ eventId, reservePhotos, activeCodes, everyoneCount, ready, onOpenSharedLimit }: ReserveAllocationProps) => {
  const dispatch = useAppDispatch();
  const { showToast } = useToast();
  const [requestId, setRequestId] = useState<string | null>(null);
  const [mode, setMode] = useState<'all' | 'code'>('all');
  const [amount, setAmount] = useState(1);
  const [code, setCode] = useState('');
  const [saving, setSaving] = useState(false);

  const personal = mode === 'code';
  const recipients = personal ? 1 : everyoneCount;
  const maxAmount = recipients > 0 ? Math.floor(reservePhotos / recipients) : 0;
  const canSubmit = Number.isSafeInteger(amount) && amount >= 1 && amount <= maxAmount &&
    (personal ? activeCodes > 0 && code.length === 6 : everyoneCount > 0);

  const open = () => {
    setMode(activeCodes > 0 && reservePhotos < everyoneCount ? 'code' : 'all');
    setCode('');
    setAmount(1);
    setRequestId(generateUUID());
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!requestId || !canSubmit || saving) return;
    setSaving(true);
    try {
      await dispatch(allocateEventReserve({
        eventId,
        requestId,
        amount,
        code: personal ? code : undefined,
        expectedRecipients: personal ? undefined : recipients,
      })).unwrap();
      showToast('Кадры из резерва начислены', 'success');
      setRequestId(null);
    } catch (error) {
      showToast(typeof error === 'string' ? error : 'Не удалось распределить резерв', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (reservePhotos === 0 && !requestId) return null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-600 p-3">
        <div>
          <h3 className="font-medium text-white">Резерв кадров</h3>
          <p className="text-sm text-slate-300">Не распределено: {formatNumber.format(reservePhotos)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={open}
            disabled={!ready || reservePhotos === 0 || everyoneCount === 0}
            className="disabled:opacity-50"
          >Распределить резерв</Button>
          <button type="button" onClick={onOpenSharedLimit} className="text-sm text-indigo-300 underline">К общей докупке</button>
        </div>
        {ready && reservePhotos > 0 && everyoneCount === 0 && (
          <p className="text-sm text-slate-300">Выпустите коды, чтобы назначить кадры гостям.</p>
        )}
      </div>
      {requestId && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="reserve-title" className="w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl">
            <Card>
              <form onSubmit={submit} className="space-y-4">
                <div>
                  <h2 id="reserve-title" className="text-xl font-bold text-white">Распределить резерв</h2>
                  <p className="mt-1 text-sm text-slate-300">Доступно кадров: {formatNumber.format(reservePhotos)}</p>
                </div>
                <fieldset disabled={saving} className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-slate-200">
                  <legend className="mb-2 font-medium">Кому добавить</legend>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="reserve-recipient" checked={!personal} onChange={() => setMode('all')} className="accent-indigo-500" />
                    Всем гостям
                  </label>
                  {activeCodes > 0 && (
                    <label className="flex items-center gap-2">
                      <input type="radio" name="reserve-recipient" checked={personal} onChange={() => setMode('code')} className="accent-indigo-500" />
                      По коду гостя
                    </label>
                  )}
                </fieldset>
                {personal ? (
                  <Input
                    id="reserve-guest-code"
                    label="Код гостя"
                    placeholder="000 000"
                    inputMode="numeric"
                    autoComplete="off"
                    value={code}
                    onChange={event => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                    disabled={saving}
                    required
                  />
                ) : (
                  <p className="text-sm text-slate-300">
                    {activeCodes ? 'Действующих кодов: ' : 'Гостей по плану: '}{formatNumber.format(everyoneCount)}
                  </p>
                )}
                {maxAmount > 0 ? (
                  <Input
                    id="reserve-amount"
                    label={personal ? 'Сколько кадров добавить' : 'Кадров на гостя'}
                    type="number"
                    min={1}
                    max={maxAmount}
                    value={amount || ''}
                    onChange={event => setAmount(Number(event.target.value))}
                    disabled={saving}
                    required
                  />
                ) : (
                  <p className="text-sm text-amber-200">Чтобы добавить по одному кадру каждому, нужно {formatNumber.format(everyoneCount)} кадров.</p>
                )}
                {canSubmit && (
                  <p className="text-sm text-slate-300">
                    Из резерва уйдёт {formatNumber.format(amount * recipients)}. Останется {formatNumber.format(reservePhotos - amount * recipients)}.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={saving || !canSubmit} className="disabled:opacity-50">Начислить кадры</Button>
                  <Button type="button" variant="secondary" onClick={() => setRequestId(null)} disabled={saving}>Отмена</Button>
                </div>
              </form>
            </Card>
          </div>
        </div>, document.body,
      )}
    </>
  );
};
