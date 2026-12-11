import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrate, openDatabase, SqliteRepository } from '../src/index.ts';

const input = {
  seriesId: null, title: 'Test shelf', author: null, publisher: null, coverUrl: null,
  totalVolumesKnown: null, volumeNumber: 7,
};
const day = '2026-12-11';

describe('PDA purchase', () => {
  it('marks the chosen volume owned without recording a price, and safely replays its receipt', () => {
    const db = openDatabase(':memory:');
    try {
      migrate(db);
      const { archivePurchases } = new SqliteRepository(db);
      expect(archivePurchases.quote(input)).toEqual({ priceCents: null, owned: false });
      const receipt = archivePurchases.buy(input, 'request-a', day);
      expect(receipt).toMatchObject({ priceCents: null, estimated: false, date: day });
      expect(archivePurchases.buy(input, 'request-a', '2026-12-12')).toEqual(receipt);
      expect(archivePurchases.buy({ ...input, volumeNumber: 8 }, 'request-a', day)).toMatchObject({ status: 409 });
      expect(archivePurchases.buy(input, 'request-b', day)).toMatchObject({ status: 409 });
      expect(db.prepare('SELECT volume_number FROM volumes').all()).toEqual([{ volume_number: 7 }]);
      expect(db.prepare('SELECT total_price FROM purchases').all()).toEqual([]);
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
      expect(() => repo.archivePurchases.buy(input, 'request-a', day)).toThrow('receipt write failed');
      expect(await repo.listSeries()).toEqual([]);
      expect(await repo.listVolumes()).toEqual([]);
      expect(await repo.listCopies()).toEqual([]);
      expect(await repo.listPurchases()).toEqual([]);
    } finally { db.close(); }
  });
});

it('migration 24 clears legacy manga amounts while retaining ownership, history and mixed-purchase book shares', () => {
  const db = openDatabase(':memory:');
  try {
    migrate(db, MIGRATIONS.filter(({ version }) => version <= 23));
    db.exec(`
      INSERT INTO series (id, canonical_title, type, created_at) VALUES
        (1, 'Manga', 'manga', 0), (2, 'Book', 'book', 0);
      INSERT INTO volumes (id, series_id, volume_number, created_at) VALUES
        (1, 1, 7, 0), (2, 1, 8, 0), (3, 2, NULL, 0), (4, 2, NULL, 0),
        (5, 1, 9, 0), (6, 2, NULL, 0);
      INSERT INTO purchases (id, date, source, total_price, estimated, notes, type, created_at) VALUES
        (1, '2026-12-11', 'price_table', 1550, 1, 'price-table: publisher detail', 'single', 0),
        (2, '2026-12-11', 'Shop', 4000, 0, 'Order details', 'box', 0),
        (3, '2026-12-11', 'Bookshop', 999, 0, NULL, 'single', 0),
        (4, '2026-12-11', 'Mixed shop', 2700, 0, NULL, 'box', 0);
      INSERT INTO purchase_items (purchase_id, volume_id, allocated_price) VALUES
        (1, 1, 1550), (2, 2, 2200), (2, 3, 1800), (3, 4, 999);
      INSERT INTO copies (id, volume_id, owned, read_status, acquired_date, purchase_id, created_at) VALUES
        (1, 1, 1, 'read', '2026-12-11', 1, 0), (2, 2, 1, 'reading', '2026-12-11', 2, 0),
        (3, 3, 1, 'unread', '2026-12-11', 2, 0), (4, 4, 1, 'read', '2026-12-11', 3, 0),
        (5, 5, 1, 'unread', '2026-12-11', 4, 0), (6, 6, 1, 'unread', '2026-12-11', 4, 0);
    `);
    db.prepare('INSERT INTO pda_purchase_requests (request_id, copy_id, fingerprint, receipt) VALUES (?, ?, ?, ?)')
      .run('old-request', 1, JSON.stringify({ ...input, priceCents: 1550 }), JSON.stringify({ seriesId: 1, priceCents: 1550, estimated: true, date: day }));

    expect(migrate(db).applied).toEqual([24]);
    expect(db.prepare('SELECT total_price, source, notes FROM purchases ORDER BY id').all()).toEqual([
      { total_price: null, source: null, notes: null },
      { total_price: 1800, source: 'Shop', notes: 'Order details' },
      { total_price: 999, source: 'Bookshop', notes: null },
      { total_price: 1350, source: 'Mixed shop', notes: null },
    ]);
    expect(db.prepare('SELECT volume_id, allocated_price FROM purchase_items ORDER BY volume_id').all()).toEqual([
      { volume_id: 1, allocated_price: null }, { volume_id: 2, allocated_price: null },
      { volume_id: 3, allocated_price: 1800 }, { volume_id: 4, allocated_price: 999 },
      { volume_id: 6, allocated_price: 1350 },
    ]);
    expect(db.prepare('SELECT owned, read_status, acquired_date, purchase_id FROM copies WHERE id = 1').get())
      .toEqual({ owned: 1, read_status: 'read', acquired_date: day, purchase_id: 1 });

    const { archivePurchases } = new SqliteRepository(db);
    expect(archivePurchases.buy(input, 'old-request', day))
      .toEqual({ seriesId: 1, priceCents: null, estimated: false, date: day });
    expect(db.prepare('SELECT COUNT(*) AS count FROM copies').get()).toEqual({ count: 6 });
  } finally { db.close(); }
});
