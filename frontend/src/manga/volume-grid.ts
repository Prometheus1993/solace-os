import type { ReadStatus, VolumeFormat } from '@solace/core';

export interface MangaVolume {
  number: number | null;
  title: string | null;
  copyId: number | null;
  readStatus: ReadStatus | null;
  readDate: string | null;
  format: VolumeFormat | null;
  acquiredDate?: string | null;
  shop?: string | null;
}

export const VOLUME_STATES = {
  missing: { label: 'Missing', symbol: '–' },
  unread: { label: 'Owned unread', symbol: '○' },
  reading: { label: 'Reading', symbol: '◐' },
  read: { label: 'Read', symbol: '✓' },
} as const;

export type VolumeState = keyof typeof VOLUME_STATES;
export type GridVolume = MangaVolume & { state: VolumeState; label: string; caption: string };

export const volumeName = (number: number | null) => number === null ? 'Unnumbered volume' : `Volume ${number}`;

// Match the PDA's existing limit on generated placeholders. Always retain concrete records.
const MAX_GENERATED_VOLUMES = 1000;

function empty(number: number | null): MangaVolume {
  return { number, title: null, copyId: null, readStatus: null, readDate: null, format: null };
}

function tile(volume: MangaVolume, oneShot = false): GridVolume {
  const { number, copyId, readStatus } = volume;
  const state = copyId === null ? 'missing' : readStatus === 'read' || readStatus === 'reading' ? readStatus : 'unread';
  return { ...volume, state,
    label: oneShot ? 'One-shot' : volumeName(number),
    caption: oneShot ? 'One-shot' : number === null ? 'Unnumbered' : String(number),
  };
}

export function buildVolumeGrid(total: number | null, volumes: readonly MangaVolume[]) {
  const recorded = new Map<number | null, MangaVolume>();
  let highestWhole = 0;
  for (const volume of volumes) {
    const { number, copyId } = volume;
    if (number !== null && Number.isInteger(number)) highestWhole = Math.max(highestWhole, number);
    const existing = recorded.get(number);
    if (!existing || (copyId !== null && (existing.copyId === null || copyId < existing.copyId))) recorded.set(number, volume);
  }
  const end = total ?? highestWhole;
  const generatedEnd = Math.min(end, MAX_GENERATED_VOLUMES);
  let tiles: GridVolume[];
  if (total === 1) {
    const candidates = [recorded.get(null), recorded.get(1)];
    const volume = candidates.find((candidate) => candidate && candidate.copyId !== null) ?? candidates[0] ?? candidates[1] ?? empty(null);
    tiles = [tile(volume, true)];
  } else {
    for (let number = 1; number <= generatedEnd; number++) {
      if (!recorded.has(number)) recorded.set(number, empty(number));
    }
    tiles = [...recorded.values()].sort((a, b) => (a.number ?? 0) - (b.number ?? 0)).map((volume) => tile(volume));
  }
  const owned = tiles.filter((volume) => volume.state !== 'missing');
  const extras = total === null || total === 1 ? 0 : owned.filter(({ number }) =>
    number === null || !Number.isInteger(number) || number < 1 || number > total).length;
  return {
    total, tiles, extras, owned: owned.length - extras,
    read: owned.filter((volume) => volume.state === 'read').length,
    generatedEnd, truncated: end > generatedEnd,
  };
}
