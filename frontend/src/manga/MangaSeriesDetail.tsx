import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { PdaPurchaseReceipt, ReadStatus } from '@solace/core';
import { todayIso } from '../tokens.ts';
import { postJson, postJsonFull } from '../tabs/parts.tsx';
import { buildVolumeGrid, volumeName, VOLUME_STATES, type GridVolume, type MangaVolume, type VolumeState } from './volume-grid.ts';
import '../styles/components/manga-detail.css';

export interface MangaDetailSeries {
  id: number;
  title: string;
  author: string | null;
  edition: string;
  coverUrl: string | null;
  totalVolumesKnown: number | null;
  volumes: MangaVolume[];
}

type PurchaseResult = PdaPurchaseReceipt | { error: string };
type Panel = { step: 'purchase' | 'review'; number: number | null; fixed: boolean } | { step: 'reading'; volume: GridVolume };
const readingChoices = ['unread', 'reading', 'read'] as const;

export function newMangaRequestId(): string {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
}

function StateSymbol({ state }: { state: VolumeState }) {
  return <span className="manga-state-symbol" aria-hidden="true">{VOLUME_STATES[state].symbol}</span>;
}

export function MangaSeriesDetail({ series, pdaHeadingId, editAction, onVolumeChange }: {
  series: MangaDetailSeries;
  pdaHeadingId?: string;
  editAction?: ReactNode;
  onVolumeChange: (volume: MangaVolume) => void | Promise<void>;
}) {
  const [missingOnly, setMissingOnly] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [input, setInput] = useState('');
  const [readingChoice, setReadingChoice] = useState<ReadStatus>('unread');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [local, setLocal] = useState<{ source: MangaVolume[]; changes: MangaVolume[] }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const volumeInput = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLUListElement>(null);
  const missingFilter = useRef<HTMLButtonElement>(null);
  const opener = useRef<{ button: HTMLButtonElement; index: number }>();
  const request = useRef<{ number: number | null; id: string }>();
  const id = useId();
  const oneShot = series.totalVolumesKnown === 1;
  const changes = local?.source === series.volumes ? local.changes : [];
  const volumes = [...series.volumes.filter(({ number }) => !changes.some((change) => change.number === number)), ...changes];
  const model = buildVolumeGrid(series.totalVolumesKnown, volumes);
  const missing = model.tiles.filter((volume) => volume.state === 'missing');
  const shown = missingOnly ? missing : model.tiles;
  const Heading = pdaHeadingId ? 'h1' : 'h2';
  const headingId = pdaHeadingId ?? `${id}-title`;

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    if (panel) {
      if (!modal.open) modal.showModal();
      modal.scrollTop = 0;
      dialogTitle.current?.focus({ preventScroll: true });
    } else if (modal.open) {
      modal.close();
      const previous = opener.current;
      const tiles = grid.current?.querySelectorAll('button');
      const next = tiles?.[Math.min(previous?.index ?? 0, tiles.length - 1)];
      (previous?.button.isConnected ? previous.button : next ?? missingFilter.current)?.focus();
    }
  }, [panel]);

  function openPurchase(button: HTMLButtonElement, index: number, picked?: GridVolume) {
    opener.current = { button, index };
    request.current = undefined;
    setError('');
    setInput(picked?.number == null ? '' : String(picked.number));
    setPanel({ step: 'purchase', number: picked?.number ?? null, fixed: oneShot || picked?.number === null });
  }

  function openReading(button: HTMLButtonElement, index: number, volume: GridVolume) {
    opener.current = { button, index };
    setError('');
    setReadingChoice(volume.readStatus ?? 'unread');
    setPanel({ step: 'reading', volume });
  }

  function reviewPurchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (panel?.step !== 'purchase') return;
    const entered = Number(input.replace(',', '.'));
    if (!panel.fixed && (!/^-?\d+(?:[.,]\d+)?$/.test(input.trim()) || Math.abs(entered) > Number.MAX_SAFE_INTEGER)) {
      setError('Enter a valid volume number.');
      volumeInput.current?.focus();
      return;
    }
    const number = panel.fixed ? panel.number : entered;
    if (model.tiles.some((tile) => tile.number === number && tile.copyId !== null)) {
      setError(`${oneShot ? 'One-shot' : volumeName(number)} is already owned.`);
      volumeInput.current?.focus();
      return;
    }
    if (request.current?.number !== number) request.current = { number, id: newMangaRequestId() };
    setError('');
    setPanel({ ...panel, step: 'review', number });
  }

  function saveVolume(volume: MangaVolume, message: string) {
    setLocal({ source: series.volumes, changes: [...changes.filter(({ number }) => number !== volume.number), volume] });
    setNotice(message);
    setPanel(null);
    void onVolumeChange(volume);
  }

  async function confirmPurchase() {
    if (panel?.step !== 'review' || busy || !request.current) return;
    const { number } = panel;
    setBusy(true);
    setError('');
    const receipt = await postJsonFull<PurchaseResult>('/api/pda-purchase', {
      seriesId: series.id, volumeNumber: number, requestId: request.current.id,
    });
    setBusy(false);
    if (!receipt || 'error' in receipt || receipt.copyId == null) {
      setError(receipt && 'error' in receipt ? receipt.error : 'Couldn’t confirm the save. Try again.');
      return;
    }
    const recorded = model.tiles.find((tile) => tile.number === number);
    saveVolume({ number, copyId: receipt.copyId, title: recorded?.title ?? null, format: recorded?.format ?? null,
      readStatus: receipt.readStatus ?? 'unread', readDate: receipt.readDate ?? null, acquiredDate: receipt.date },
    `${oneShot ? 'One-shot' : volumeName(number)} is now owned.`);
  }

  async function saveReading(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (panel?.step !== 'reading' || panel.volume.copyId === null || readingChoice === 'dnf' || busy) return;
    const { volume } = panel;
    if (readingChoice === volume.readStatus) { setPanel(null); return; }
    setBusy(true);
    setError('');
    const message = await postJson(`/api/copies?id=${volume.copyId}`, 'PATCH', { readStatus: readingChoice });
    setBusy(false);
    if (message) { setError(message); return; }
    saveVolume({ ...volume, readStatus: readingChoice, readDate: readingChoice === 'read' ? todayIso() : null },
      `${volume.label} marked ${VOLUME_STATES[readingChoice].label.toLowerCase()}.`);
  }

  const title = panel?.step === 'reading' ? panel.volume.label : panel?.step === 'review' ? 'Review purchase' : 'Add purchase';
  const purchaseLabel = oneShot ? 'One-shot' : volumeName(panel?.step === 'review' || panel?.step === 'purchase' ? panel.number : null);
  const reading = panel?.step === 'reading' ? panel.volume : null;
  const purchaseMetadata = [reading?.shop, reading?.acquiredDate].filter(Boolean).join(' · ');

  return <div className="manga-detail">
    <section className="manga-overview" aria-labelledby={headingId}>
      <div className="manga-overview__cover" aria-hidden="true">
        {series.coverUrl && <img key={series.coverUrl} src={series.coverUrl} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />}
      </div>
      <div className="manga-overview__identity">
        <Heading id={headingId} tabIndex={pdaHeadingId ? -1 : undefined}>{series.title}</Heading>
        {series.author && <p>{series.author}</p>}
        {series.edition && <p className="manga-overview__edition">{series.edition}</p>}
        {editAction}
      </div>
      <div className="manga-overview__counts">
        <p className="manga-overview__ownership"><strong>{model.owned}</strong>{model.total == null ? ' owned' : ` of ${model.total} owned`}</p>
        {model.total != null && model.total > 0 && <progress aria-label="Ownership progress" max={model.total} value={model.owned} />}
        <p className="manga-overview__meta">
          <span>{model.read} read</span>
          {model.total == null && <span>Total unknown</span>}
          {model.extras > 0 && <span>+{model.extras} extra owned</span>}
        </p>
      </div>
    </section>
    <p className="manga-detail__notice" role="status">{notice}</p>
    <section className="manga-volumes" aria-labelledby={`${id}-volumes`}>
      <div className="manga-volumes__controls">
        <h2 id={`${id}-volumes`}>Volumes</h2>
        {!oneShot && <button className="manga-detail__button manga-detail__add" type="button" aria-haspopup="dialog"
          onClick={(event) => openPurchase(event.currentTarget, -1)}><span aria-hidden="true">+ </span>Add another volume</button>}
      </div>
      <div className="manga-volumes__controls">
        <div className="manga-volumes__filters" role="group" aria-label="Volume filters">
          <button type="button" className="manga-detail__button" aria-pressed={!missingOnly} onClick={() => setMissingOnly(false)}>All</button>
          <button ref={missingFilter} type="button" className="manga-detail__button" aria-pressed={missingOnly} onClick={() => setMissingOnly(true)}>Missing {missing.length}</button>
        </div>
        <ul className="manga-volumes__legend" aria-label="Volume states">
          {(Object.keys(VOLUME_STATES) as VolumeState[]).map((state) => <li key={state} data-state={state}>
            <StateSymbol state={state} /> {VOLUME_STATES[state].label}
          </li>)}
        </ul>
      </div>
      {model.truncated && <p className="manga-detail__muted">Showing recorded volumes and gaps through volume {model.generatedEnd}.</p>}
      {shown.length === 0 ? <p className="manga-detail__muted">{missingOnly ? 'No missing volumes in this series.' : 'No volumes recorded yet.'}</p> :
        <ul className="manga-volume-grid" ref={grid} aria-labelledby={`${id}-volumes`}>
          {shown.map((volume, index) => <li key={volume.number ?? 'unnumbered'} className={oneShot || volume.number === null ? 'manga-volume-grid__wide' : undefined}>
            <button type="button" className="manga-volume-tile" data-state={volume.state} aria-haspopup="dialog"
              aria-label={`${volume.label}, ${VOLUME_STATES[volume.state].label}`}
              onClick={(event) => volume.state === 'missing' ? openPurchase(event.currentTarget, index, volume) : openReading(event.currentTarget, index, volume)}>
              <span className="manga-volume-tile__number">{volume.caption}</span><StateSymbol state={volume.state} />
            </button>
          </li>)}
        </ul>}
    </section>
    <dialog className="manga-detail-dialog" ref={dialog} aria-labelledby={`${id}-dialog`}
      onCancel={(event) => { event.preventDefault(); if (!busy) setPanel(null); }}>
      <header className="manga-detail-dialog__header">
        <h2 id={`${id}-dialog`} ref={dialogTitle} tabIndex={-1}>{title}</h2>
        <button type="button" className="manga-detail__button" disabled={busy} onClick={() => setPanel(null)}>Close</button>
      </header>
      {panel?.step === 'purchase' && <form className="manga-detail-dialog__stack" onSubmit={reviewPurchase}>
        <p className="manga-detail__muted">{[series.title, series.edition].filter(Boolean).join(' · ')}</p>
        {panel.fixed ? <p>{purchaseLabel}</p> : <label>Volume number
          <input ref={volumeInput} inputMode="decimal" required autoComplete="off" value={input}
            onChange={(event) => { setInput(event.target.value); setError(''); }} />
        </label>}
        {error && <p className="manga-detail-dialog__error" role="alert">{error}</p>}
        <button className="manga-detail__button manga-detail__primary" type="submit">Review purchase</button>
      </form>}
      {panel?.step === 'review' && <div className="manga-detail-dialog__stack">
        <dl className="manga-detail-dialog__review">
          <dt>Series</dt><dd>{series.title}</dd>
          {series.edition && <><dt>Edition</dt><dd>{series.edition}</dd></>}
          <dt>Volume</dt><dd>{panel.number !== null && !oneShot ? panel.number : purchaseLabel}</dd>
        </dl>
        <p className="manga-detail__muted">This marks the volume Owned.</p>
        {error && <p className="manga-detail-dialog__error" role="alert">{error}</p>}
        <button className="manga-detail__button manga-detail__primary" type="button" disabled={busy} onClick={() => void confirmPurchase()}>
          {busy ? 'Saving purchase…' : error ? 'Retry' : 'Confirm purchase'}
        </button>
        <button className="manga-detail__button" type="button" disabled={busy} onClick={() => { setError(''); setPanel({ ...panel, step: 'purchase' }); }}>Edit purchase</button>
      </div>}
      {reading && <form className="manga-detail-dialog__stack" onSubmit={(event) => void saveReading(event)}>
        <div className="manga-detail__muted">
          <p>{[series.title, reading.title].filter(Boolean).join(' · ')}</p>
          {purchaseMetadata && <p>{purchaseMetadata}</p>}
          {reading.format && reading.format !== 'single' && <p>{reading.format}</p>}
          {reading.readStatus === 'read' && reading.readDate && <p>Read {reading.readDate}</p>}
          {reading.readStatus === 'dnf' && <p>Current status: Did not finish</p>}
        </div>
        <fieldset className="manga-detail-dialog__options" disabled={busy}>
          <legend>Reading status</legend>
          {readingChoices.map((state) => <label key={state} data-state={state}>
            <input type="radio" name={`${id}-reading`} checked={readingChoice === state} onChange={() => setReadingChoice(state)} />
            <StateSymbol state={state} /> {VOLUME_STATES[state].label}
          </label>)}
        </fieldset>
        {error && <p className="manga-detail-dialog__error" role="alert">{error}</p>}
        <button className="manga-detail__button manga-detail__primary" type="submit" disabled={busy || readingChoice === 'dnf'}>
          {busy ? 'Saving status…' : 'Save status'}
        </button>
      </form>}
    </dialog>
  </div>;
}
