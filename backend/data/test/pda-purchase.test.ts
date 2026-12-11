import { describe, expect, it } from 'vitest';
import { parsePriceTable } from '@solace/core';
import { migrate, openDatabase, SqliteRepository } from '../src/index.ts';

const table = parsePriceTable({
  version: 1, defaultCents: 1000, oneShotCents: 1200, publisherStandard: {},
  publisherEdition: {}, seriesOverrides: {},
  seriesVolumeOverrides: { 'Test shelf': [{ from: 7, to: 7, cents: 1750 }] },
});
const input = {
  seriesId: null, title: 'Test shelf', author: null, publisher: null, coverUrl: null,
  totalVolumesKnown: null, volumeNumber: 7, priceCents: null,
};
const day = '2026-12-11';

describe('PDA purchase', () => {
  it('quotes the chosen volume and replays its saved receipt without buying twice', () => {
    const db = openDatabase(':memory:');
    try {
      migrate(db);
      const { archivePurchases } = new SqliteRepository(db);
      expect(archivePurchases.quote(input, table)).toEqual({ priceCents: 1750, owned: false });
      const receipt = archivePurchases.buy(input, 'request-a', day, table);
      expect(receipt).toMatchObject({ priceCents: 1750, estimated: true, date: day });
      expect(archivePurchases.buy(input, 'request-a', '2026-12-12', table)).toEqual(receipt);
      expect(archivePurchases.buy({ ...input, volumeNumber: 8 }, 'request-a', day, table)).toMatchObject({ status: 409 });
      expect(archivePurchases.buy(input, 'request-b', day, table)).toMatchObject({ status: 409 });
      expect(db.prepare('SELECT volume_number FROM volumes').all()).toEqual([{ volume_number: 7 }]);
      expect(db.prepare('SELECT total_price FROM purchases').all()).toEqual([{ total_price: 1750 }]);
    } finally { db.close(); }
  });

  it('rolls back a newly created series when recording its first purchase fails', async () => {
    const db = openDatabase(':memory:');
    try {
      migrate(db);
      const repo = new SqliteRepository(db);
      db.exec(`CREATE TRIGGER reject_pda_receipt BEFORE INSERT ON pda_purchase_requests BEGIN
        SELECT RAISE(ABORT, 'receipt write failed');
      END;`);
      expect(() => repo.archivePurchases.buy(input, 'request-a', day, table)).toThrow('receipt write failed');
      expect(await repo.listSeries()).toEqual([]);
      expect(await repo.listVolumes()).toEqual([]);
      expect(await repo.listCopies()).toEqual([]);
      expect(await repo.listPurchases()).toEqual([]);
    } finally { db.close(); }
  });
});
