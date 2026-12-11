import { detectEdition, volumePricePaid, type Copy, type MangaCollection, type MangaCollectionCopy, type Repository } from '@solace/core';

function groupBy<T, K>(rows: T[], keyOf: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

async function readCollection(repo: Repository) {
  const [series, volumes, copies, purchases, purchaseItems] = await Promise.all([
    repo.listSeries(), repo.listVolumes(), repo.listCopies(), repo.listPurchases(), repo.listPurchaseItems(),
  ]);
  const purchaseById = new Map(purchases.map((purchase) => [purchase.id, purchase]));
  const purchaseCopies = groupBy(copies, (copy) => copy.purchaseId);
  const copiesByVolume = groupBy(copies.filter((copy) => copy.owned), (copy) => copy.volumeId);
  const volumesBySeries = groupBy(volumes, (volume) => volume.seriesId);

  return series.filter((entry) => entry.type === 'manga')
    .sort((a, b) => a.canonicalTitle.localeCompare(b.canonicalTitle))
    .map((entry) => ({
      entry,
      volumes: (volumesBySeries.get(entry.id) ?? []).map((volume) => {
        const owned = (copiesByVolume.get(volume.id) ?? []).map((copy: Copy): MangaCollectionCopy => {
          const purchase = copy.purchaseId === null ? undefined : purchaseById.get(copy.purchaseId);
          const price = purchase && volumePricePaid(volume.id, purchaseCopies.get(purchase.id) ?? [], [purchase], purchaseItems);
          return {
            id: copy.id, volumeNumber: volume.volumeNumber, title: volume.title,
            acquiredDate: purchase?.date ?? copy.acquiredDate, shop: purchase?.estimated ? null : purchase?.source ?? null,
            pricePaid: price ? { amountCents: price.amountCents, estimated: price.estimated } : null,
          };
        });
        return { volume, owned };
      }),
    }));
}

export async function listMangaCollection(repo: Repository): Promise<MangaCollection> {
  const rows = await readCollection(repo);
  return { series: rows.map(({ entry, volumes }) => ({
    id: entry.id, title: entry.canonicalTitle, author: entry.author,
    copies: volumes.flatMap(({ owned }) => owned).sort((a, b) => (a.volumeNumber ?? 0) - (b.volumeNumber ?? 0) || a.id - b.id),
  })).filter((entry) => entry.copies.length > 0) };
}

interface PdaVolume {
  number: number | null;
  title: string | null;
  purchase?: { cents: number | null; estimated: boolean; date: string | null; shop: string | null };
}

export async function listPdaCollection(repo: Repository) {
  const rows = await readCollection(repo);
  return { series: rows.map(({ entry, volumes }) => {
    const visible: PdaVolume[] = [];
    const numbers = new Set<number | null>();
    for (const { volume, owned } of volumes) {
      numbers.add(volume.volumeNumber);
      const item = { number: volume.volumeNumber, title: volume.title };
      if (!owned.length) visible.push(item);
      for (const copy of owned) visible.push({ ...item, purchase: {
        cents: copy.pricePaid?.amountCents ?? null, estimated: copy.pricePaid?.estimated ?? false,
        date: copy.acquiredDate, shop: copy.shop,
      } });
    }
    // Virtual placeholders are bounded for books with implausibly large external counts.
    // Every concrete record is returned regardless of its number.
    for (let n = 1; n <= Math.min(entry.totalVolumesKnown ?? 0, 1000); n++) {
      if (!numbers.has(n)) visible.push({ number: n, title: null });
    }
    const edition = detectEdition(entry.canonicalTitle);
    return { id: entry.id, title: entry.canonicalTitle, author: entry.author ?? '', publisher: entry.englishPublisher,
      edition: [entry.englishPublisher, edition === 'standard' ? '' : edition].filter(Boolean).join(' · '),
      volumes: visible.sort((a, b) => (a.number ?? 0) - (b.number ?? 0)) };
  }) };
}
