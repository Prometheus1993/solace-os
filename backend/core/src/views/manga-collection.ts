import { detectEdition } from '../domain/pricing.ts';
import type { ReadStatus, VolumeFormat } from '../domain/types.ts';

export interface MangaCollectionCopy {
  id: number;
  volumeNumber: number | null;
  title: string | null;
  acquiredDate: string | null;
  shop: string | null;
  pricePaid: { amountCents: number; estimated: boolean } | null;
}

export interface MangaCollection {
  series: {
    id: number;
    title: string;
    author: string | null;
    copies: MangaCollectionCopy[];
  }[];
}

export interface PdaCollectionVolume {
  number: number | null;
  title: string | null;
  recorded: boolean;
  copyId: number | null;
  readStatus: ReadStatus | null;
  readDate: string | null;
  format: VolumeFormat | null;
  purchase?: { cents: number | null; estimated: boolean; date: string | null; shop: string | null };
}

export interface PdaCollectionSeries {
  id: number;
  title: string;
  author: string;
  publisher: string | null;
  edition: string;
  coverUrl: string | null;
  totalVolumesKnown: number | null;
  volumes: PdaCollectionVolume[];
}

export interface PdaPurchaseReceipt {
  seriesId: number;
  priceCents: number | null;
  estimated: boolean;
  date: string;
  // Receipts saved before the collection grid did not include these fields.
  copyId?: number;
  readStatus?: ReadStatus;
  readDate?: string | null;
}

export function mangaEditionLabel(title: string, publisher: string | null): string {
  const edition = detectEdition(title);
  return [publisher, edition === 'standard' ? '' : edition].filter(Boolean).join(' · ');
}
