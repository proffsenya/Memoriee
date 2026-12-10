import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { isAxiosError } from 'axios';
import { ChevronDown } from 'lucide-react';
import apiClient from '../../shared/api/apiClient';
import { useToast } from '../../shared/context/ToastContext';
import { Button, Card, Input } from '../../shared/ui';
import { ReserveAllocation } from './ReserveAllocation';
import './GuestCodesPanel.css';

type GuestCode = {
  id: string;
  number: number;
  code: string;
  usedPhotos: number;
  extraPhotos: number;
  remaining: number;
  revoked: boolean;
};

type GuestCodes = {
  required: boolean;
  capacity: number;
  photosPerGuest: number;
  codes: GuestCode[];
};

type GuestCodesPanelProps = {
  eventId: string;
  eventName: string;
  qrDataUrl?: string;
  totalPhotos: number;
  reservePhotos: number;
  plannedGuests: number;
  onTopUp: () => void;
  onOpenSharedLimit: () => void;
};

type PendingAction = { kind: 'enable'; total: number } | { kind: 'revoke'; code: GuestCode };

const formatCode = (code: string) => code.slice(0, 3) + ' ' + code.slice(3);
const errorMessage = (error: unknown) => isAxiosError<{ error?: string }>(error)
  ? error.response?.data?.error ?? 'Не удалось обновить коды. Попробуйте ещё раз'
  : 'Не удалось обновить коды. Попробуйте ещё раз';

export const GuestCodesPanel = ({ eventId, eventName, qrDataUrl, totalPhotos, reservePhotos, plannedGuests, onTopUp, onOpenSharedLimit }: GuestCodesPanelProps) => {
  const { showToast } = useToast();
  const path = '/events/' + eventId + '/guest-codes';
  const [batch, setBatch] = useState<GuestCodes | null>(null);
  const [quantity, setQuantity] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [showPrint, setShowPrint] = useState(false);

  const activeCodes = batch?.codes.filter(code => !code.revoked) ?? [];
  const available = Math.max(0, (batch?.capacity ?? 0) - activeCodes.length);
  const count = Number(quantity ?? available);
  const canGenerate = Number.isInteger(count) && count > 0 && count <= available;

  useEffect(() => {
    const controller = new AbortController();
    apiClient.get<GuestCodes>(path, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setBatch(data); })
      .catch(error => { if (!controller.signal.aborted) setError(errorMessage(error)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, totalPhotos, reservePhotos]);

  const updateBatch = async (action: () => Promise<{ data: GuestCodes }>, message: string) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await action();
      setBatch(data);
      setQuantity(null);
      showToast(message, 'success');
    } catch (error) {
      showToast(errorMessage(error), 'error');
    } finally {
      setLoading(false);
    }
  };

  const generate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading || !canGenerate) return;
    const total = activeCodes.length + count;
    if (!batch?.required) {
      setPendingAction({ kind: 'enable', total });
      return;
    }
    void issueCodes(total);
  };

  const issueCodes = (total: number) => updateBatch(
      () => apiClient.post<GuestCodes>(path, { total }),
      'Коды готовы к печати',
  );

  const confirmAction = () => {
    if (!pendingAction || loading) return;
    setPendingAction(null);
    if (pendingAction.kind === 'enable') {
      void issueCodes(pendingAction.total);
    } else {
      void updateBatch(
        () => apiClient.delete<GuestCodes>(path + '/' + pendingAction.code.id),
        'Код отключён',
      );
    }
  };

  return (
    <details className="group rounded-lg border border-slate-600 bg-slate-700/50">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 [&::-webkit-details-marker]:hidden">
        <span className="font-semibold text-white">Коды для гостей</span>
        <span className="flex items-center gap-2 text-sm text-slate-300">
          {batch && <span>{activeCodes.length} действующих</span>}
          <ChevronDown aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180" size={18} />
        </span>
      </summary>
      <div className="space-y-4 border-t border-slate-600 p-4">
        <p className="text-sm text-slate-300">Распечатайте карточки и выдайте по одной на входе.</p>
        {batch && <p className="text-sm text-slate-200">Действующих кодов: {activeCodes.length} из {batch.capacity} · Базовый лимит: {batch.photosPerGuest} кадров</p>}
        <ReserveAllocation
          eventId={eventId}
          reservePhotos={reservePhotos}
          activeCodes={activeCodes.length}
          everyoneCount={batch?.required ? activeCodes.length : plannedGuests}
          ready={!loading && Boolean(batch)}
          onOpenSharedLimit={onOpenSharedLimit}
        />
        {available > 0 && (
          <form onSubmit={generate} className="flex flex-wrap items-end gap-3">
            <div className="w-36">
              <Input
                id="guest-codes-quantity"
                label="Количество кодов"
                type="number"
                min={1}
                max={available}
                value={quantity ?? available}
                onChange={event => setQuantity(event.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={loading || !canGenerate} className="disabled:opacity-50">
              {batch?.codes.length ? 'Добавить коды' : 'Сгенерировать коды'}
            </Button>
          </form>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={onTopUp}
            disabled={loading || activeCodes.length === 0}
            className="disabled:opacity-50"
          >Докупить кадры</Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void updateBatch(() => apiClient.get<GuestCodes>(path), 'Остатки обновлены')}
            disabled={loading}
            className="disabled:opacity-50"
          >Обновить остатки</Button>
          {activeCodes.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              disabled={!qrDataUrl || loading}
              className="disabled:opacity-50"
              onClick={() => setShowPrint(true)}
            >Распечатать карточки</Button>
          )}
        </div>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        {pendingAction && createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <div role="alertdialog" aria-modal="true" aria-labelledby="guest-code-confirm-title" aria-describedby="guest-code-confirm-message" className="w-full max-w-sm">
              <Card>
                <h3 id="guest-code-confirm-title" className="mb-3 text-xl font-bold text-white">
                  {pendingAction.kind === 'enable' ? 'Включить доступ по кодам?' : 'Отключить код ' + formatCode(pendingAction.code.code) + '?'}
                </h3>
                <p id="guest-code-confirm-message" className="mb-5 text-sm text-slate-300">
                  {pendingAction.kind === 'enable'
                    ? 'Гости смогут открыть камеру с кодом. Уже загруженные снимки останутся в альбоме.'
                    : 'Камера перестанет принимать снимки по этой карточке. Уже загруженные кадры и история расхода сохранятся.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={confirmAction} disabled={loading}>
                    {pendingAction.kind === 'enable' ? 'Выпустить коды' : 'Отключить код'}
                  </Button>
                  <Button type="button" onClick={() => setPendingAction(null)} variant="secondary">Отмена</Button>
                </div>
              </Card>
            </div>
          </div>, document.body,
        )}
        {batch && batch.codes.length > 0 && (
          <div className="overflow-auto max-h-96 rounded-lg border border-slate-600">
            <table className="w-full text-left text-sm text-slate-200">
              <caption className="sr-only">Коды и остатки кадров</caption>
              <thead className="sticky top-0 bg-slate-800 text-slate-300">
                <tr>
                  <th scope="col" className="p-2">№</th>
                  <th scope="col" className="p-2">Код</th>
                  <th scope="col" className="p-2">Снято</th>
                  <th scope="col" className="p-2">Осталось</th>
                  <th scope="col" className="p-2">Действия</th>
                </tr>
              </thead>
              <tbody>
                {batch.codes.map(code => (
                  <tr key={code.id} className="border-t border-slate-600">
                    <td className="p-2 tabular-nums">{code.number}</td>
                    <td className="p-2 font-mono whitespace-nowrap">{formatCode(code.code)}</td>
                    <td className="p-2 tabular-nums">{code.usedPhotos}</td>
                    <td className="p-2 tabular-nums">
                      {code.remaining}
                      {code.extraPhotos > 0 && <span className="block text-xs whitespace-nowrap text-slate-300">+{code.extraPhotos} добавлено</span>}
                    </td>
                    <td className="p-2">
                      {code.revoked ? <span className="text-slate-400">Отключён</span> : (
                        <button type="button" className="text-rose-300 underline disabled:opacity-50" disabled={loading} onClick={() => setPendingAction({ kind: 'revoke', code })}>
                          Отключить
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {showPrint && qrDataUrl && activeCodes.length > 0 && createPortal(
          <div id="guest-code-print-root">
            <dialog
              className="guest-code-print-dialog"
              aria-labelledby="guest-code-print-title"
              ref={dialog => { if (dialog && !dialog.open) dialog.showModal(); }}
              onClose={() => setShowPrint(false)}
            >
              <div className="guest-code-print-toolbar">
                <h2 id="guest-code-print-title">Карточки для печати <span>· {activeCodes.length} шт.</span></h2>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => window.print()}>Печать</Button>
                  <Button type="button" variant="secondary" onClick={() => setShowPrint(false)}>Закрыть</Button>
                </div>
              </div>
              <div className="guest-code-sheets">
                {activeCodes.map(code => (
                  <article key={code.id} className="guest-code-card">
                    <strong>{eventName}</strong>
                    <img src={qrDataUrl} alt="QR-код события" />
                    <span>Отсканируйте QR и введите код</span>
                    <b>{formatCode(code.code)}</b>
                  </article>
                ))}
              </div>
            </dialog>
          </div>, document.body,
        )}
      </div>
    </details>
  );
};
