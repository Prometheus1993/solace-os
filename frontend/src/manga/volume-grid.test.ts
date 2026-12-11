import { expect, it } from 'vitest';
import { buildVolumeGrid, type MangaVolume } from './volume-grid.ts';

const volume = (number: number | null, copyId: number | null, readStatus: MangaVolume['readStatus'] = null): MangaVolume => ({
  number, copyId, readStatus, title: null, readDate: null, format: null,
});

it('fills gaps through the highest recorded whole volume and shows each recorded special number once', () => {
  const grid = buildVolumeGrid(null, [volume(0, 1, 'read'), volume(4.5, 2, 'reading'), volume(4.5, 3, 'unread'), volume(5, null)]);
  expect(grid.tiles.map(({ number, state }) => [number, state])).toEqual([
    [0, 'read'], [1, 'missing'], [2, 'missing'], [3, 'missing'], [4, 'missing'], [4.5, 'reading'], [5, 'missing'],
  ]);
  expect(grid).toMatchObject({ owned: 2, read: 1, total: null });
});

it('keeps owned extras separate from the known run', () => {
  const grid = buildVolumeGrid(3, [volume(2, 1, 'unread'), volume(4, 2, 'read')]);
  expect(grid.tiles.map(({ number, state }) => [number, state])).toEqual([
    [1, 'missing'], [2, 'unread'], [3, 'missing'], [4, 'read'],
  ]);
  expect(grid).toMatchObject({ owned: 1, extras: 1, read: 1, total: 3 });
});

it('shows a single one-shot tile for both empty and legacy numbered records', () => {
  expect(buildVolumeGrid(1, []).tiles).toMatchObject([{ number: null, label: 'One-shot', state: 'missing' }]);
  expect(buildVolumeGrid(1, [volume(null, null), volume(1, 2, 'read')]).tiles)
    .toMatchObject([{ number: 1, label: 'One-shot', copyId: 2, state: 'read' }]);
});
