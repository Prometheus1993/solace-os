import { resolveVolumePrice, type PdaPurchaseReceipt, type ReadStatus, type VolumeFormat } from '@solace/core';
import type { DB } from './connection.ts';
import type { VolumeBuyInput, VolumeBuyResult } from '../volume-purchase.ts';

export interface PdaPurchaseInput {
  seriesId: number | null;
  title: string | null;
  author: string | null;
  publisher: string | null;
  coverUrl: string | null;
  totalVolumesKnown: number | null;
  volumeNumber: number | null;
}

type SeriesRef = { id: number; type: 'manga' | 'book' | 'LN'; canonicalTitle: string; publisher: string | null; totalVolumesKnown: number | null };
type VolumeRef = { id: number; publisher: string | null; format: VolumeFormat };

export class ArchivePurchases {
  constructor(private readonly db: DB) {}

  private series(id: number, mangaOnly: boolean) {
    return this.db.prepare(`SELECT id, type, canonical_title AS canonicalTitle, english_publisher AS publisher,
      total_volumes_known AS totalVolumesKnown FROM series WHERE id = ? AND (? = 0 OR type = 'manga')`)
      .get(id, Number(mangaOnly)) as SeriesRef | undefined;
  }

  private match(input: PdaPurchaseInput): SeriesRef | 'ambiguous' | undefined {
    if (input.seriesId !== null) return this.series(input.seriesId, true);
    // Title includes the Shelf edition suffix. Publisher distinguishes translations sharing the title.
    const rows = this.db.prepare(`SELECT id FROM series WHERE type = 'manga' AND trim(canonical_title) = ? COLLATE NOCASE
      AND (? IS NULL OR coalesce(english_publisher, '') = ? COLLATE NOCASE) ORDER BY id LIMIT 2`)
      .all(input.title, input.publisher, input.publisher) as { id: number }[];
    if (rows.length > 1) return 'ambiguous';
    return rows[0] && this.series(rows[0].id, true);
  }

  private volume(seriesId: number, number: number | null) {
    // Older imports may have multiple rows for one number. Prefer the already-owned row.
    return this.db.prepare(`SELECT v.id, v.publisher, v.format FROM volumes v
      WHERE v.series_id = ? AND v.volume_number IS ?
      ORDER BY EXISTS (SELECT 1 FROM copies c WHERE c.volume_id = v.id AND c.owned = 1) DESC, v.id LIMIT 1`)
      .get(seriesId, number) as VolumeRef | undefined;
  }

  private copy(volume: VolumeRef | undefined) {
    return volume && this.db.prepare('SELECT id, owned FROM copies WHERE volume_id = ? ORDER BY owned DESC, id LIMIT 1')
      .get(volume.id) as { id: number; owned: number } | undefined;
  }

  private purchaseVolume(series: SeriesRef, number: number | null) {
    const volume = this.volume(series.id, number);
    if (series.type !== 'manga' || series.totalVolumesKnown !== 1 || (number !== null && number !== 1)) return volume;
    const alternate = this.volume(series.id, number === null ? 1 : null);
    return this.copy(alternate)?.owned ? alternate : volume ?? alternate;
  }

  quote(input: PdaPurchaseInput) {
    const series = this.match(input);
    if (series === 'ambiguous') return { error: 'Select the edition on your shelf.' } as const;
    if (!series && input.seriesId !== null) return { error: 'Series not found.' } as const;
    const volume = series && this.purchaseVolume(series, input.volumeNumber);
    if (input.volumeNumber === null && !volume && series?.totalVolumesKnown !== 1) return { error: 'One-shot volume not found.' } as const;
    return { priceCents: null, owned: !!this.copy(volume)?.owned };
  }

  private record(series: SeriesRef, input: Omit<VolumeBuyInput, 'volumeNumber'> & { volumeNumber: number | null }): VolumeBuyResult {
    const volume = this.purchaseVolume(series, input.volumeNumber);
    if (input.volumeNumber === null && !volume && series.totalVolumesKnown !== 1) return { ok: false, reason: 'not_found' };
    const copy = this.copy(volume);
    if (copy?.owned) return { ok: false, reason: 'already_owned' };
    const now = Math.floor(Date.now() / 1000);
    const volumeId = volume?.id ?? Number(this.db.prepare(
      'INSERT INTO volumes(series_id, volume_number, created_at) VALUES (?, ?, ?)').run(series.id, input.volumeNumber, now).lastInsertRowid);
    const pricingEnabled = series.type !== 'manga';
    const quote = pricingEnabled && input.priceCents == null && input.table
      ? resolveVolumePrice({
          canonicalTitle: series.canonicalTitle, totalVolumesKnown: series.totalVolumesKnown,
          publisher: volume?.publisher ?? series.publisher, volumeNumber: input.volumeNumber, format: volume?.format ?? 'single',
        }, input.table)
      : null;
    const priceCents = pricingEnabled ? input.priceCents ?? quote?.cents ?? null : null;
    const estimated = quote !== null;
    let purchaseId = null;
    if (priceCents !== null) {
      const basis = quote?.publisherSlug ? `${quote.basis}, ${quote.publisherSlug}` : quote?.basis;
      const notes = quote ? `price-table: ${basis} (edition ${quote.edition})` : null;
      purchaseId = Number(this.db.prepare(`INSERT INTO purchases(date, source, total_price, estimated, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`).run(input.date, estimated ? 'price_table' : 'manual', priceCents, Number(estimated), notes, now).lastInsertRowid);
      this.db.prepare('INSERT INTO purchase_items(purchase_id, volume_id, allocated_price) VALUES (?, ?, ?)').run(purchaseId, volumeId, priceCents);
    }
    const copyId = copy?.id ?? Number(this.db.prepare(
      'INSERT INTO copies(volume_id, acquired_date, purchase_id, created_at) VALUES (?, ?, ?, ?)').run(volumeId, input.date, purchaseId, now).lastInsertRowid);
    if (copy) this.db.prepare('UPDATE copies SET owned = 1, acquired_date = ?, purchase_id = ? WHERE id = ?').run(input.date, purchaseId, copy.id);
    return { ok: true, volumeId, copyId, purchaseId, priceCents, estimated };
  }

  buyVolume(input: VolumeBuyInput): VolumeBuyResult {
    return this.db.transaction((): VolumeBuyResult => {
      const series = this.series(input.seriesId, false);
      return series ? this.record(series, input) : { ok: false, reason: 'not_found' };
    }).immediate();
  }

  buy(input: PdaPurchaseInput, requestId: string, date: string) {
    return this.db.transaction((): PdaPurchaseReceipt | { error: string; status: number } => {
      const fingerprint = JSON.stringify(input);
      const replay = this.db.prepare('SELECT fingerprint, receipt FROM pda_purchase_requests WHERE request_id = ?')
        .get(requestId) as { fingerprint: string; receipt: string } | undefined;
      if (replay) return replay.fingerprint === fingerprint ? JSON.parse(replay.receipt) as PdaPurchaseReceipt
        : { status: 409, error: 'This request ID belongs to another purchase.' };
      let series = this.match(input);
      if (series === 'ambiguous') return { status: 409, error: 'Select the edition on your shelf.' };
      if (!series && (input.seriesId !== null || input.volumeNumber === null)) return { status: 404, error: 'Series not found.' };
      if (!series) {
        const created = this.db.prepare(`INSERT INTO series(canonical_title, type, author, english_publisher,
          total_volumes_known, cover_url, created_at) VALUES (?, 'manga', ?, ?, ?, ?, ?)`)
          .run(input.title, input.author, input.publisher, input.totalVolumesKnown, input.coverUrl, Math.floor(Date.now() / 1000));
        series = this.series(Number(created.lastInsertRowid), true)!;
      }
      const result = this.record(series, { seriesId: series.id, volumeNumber: input.volumeNumber, date, table: null });
      if (!result.ok) return result.reason === 'not_found'
        ? { status: 404, error: 'One-shot volume not found.' }
        : { status: 409, error: 'This volume is already owned.' };
      const reading = this.db.prepare('SELECT read_status AS readStatus, read_date AS readDate FROM copies WHERE id = ?')
        .get(result.copyId) as { readStatus: ReadStatus; readDate: string | null };
      const receipt = { seriesId: series.id, priceCents: result.priceCents, estimated: result.estimated, date,
        copyId: result.copyId, ...reading };
      this.db.prepare('INSERT INTO pda_purchase_requests(request_id, copy_id, fingerprint, receipt) VALUES (?, ?, ?, ?)')
        .run(requestId, result.copyId, fingerprint, JSON.stringify(receipt));
      return receipt;
    }).immediate();
  }
}
