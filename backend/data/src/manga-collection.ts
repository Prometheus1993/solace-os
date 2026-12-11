import { volumePricePaid, type Copy, type MangaCollection, type Repository } from '@solace/core';

export async function listMangaCollection(repo: Repository): Promise<MangaCollection> {
  const [series, volumes, copies, purchases, purchaseItems] = await Promise.all([
    repo.listSeries(), repo.listVolumes(), repo.listCopies(), repo.listPurchases(), repo.listPurchaseItems(),
  ]);
  const manga = new Map<number, MangaCollection['series'][number]>();
  for (const entry of series) {
    if (entry.type === 'manga') {
      manga.set(entry.id, { id: entry.id, title: entry.canonicalTitle, author: entry.author, copies: [] });
    }
  }
  const byVolume = new Map(volumes.map((volume) => [volume.id, volume]));
  const byPurchase = new Map(purchases.map((purchase) => [purchase.id, purchase]));
  const purchaseCopies = new Map<number, Copy[]>();
  for (const copy of copies) {
    if (copy.purchaseId === null) continue;
    const siblings = purchaseCopies.get(copy.purchaseId);
    if (siblings) siblings.push(copy);
    else purchaseCopies.set(copy.purchaseId, [copy]);
  }
  for (const copy of copies) {
    if (!copy.owned) continue;
    const volume = byVolume.get(copy.volumeId);
    const entry = volume && manga.get(volume.seriesId);
    if (!volume || !entry) continue;
    const purchase = copy.purchaseId === null ? undefined : byPurchase.get(copy.purchaseId);
    const price = purchase && volumePricePaid(volume.id, purchaseCopies.get(purchase.id) ?? [], [purchase], purchaseItems);
    entry.copies.push({
      id: copy.id,
      volumeNumber: volume.volumeNumber,
      title: volume.title,
      acquiredDate: purchase?.date ?? copy.acquiredDate,
      shop: purchase?.estimated ? null : purchase?.source ?? null,
      pricePaid: price ? { amountCents: price.amountCents, estimated: price.estimated } : null,
    });
  }
  const owned = Array.from(manga.values()).filter((entry) => entry.copies.length > 0);
  for (const entry of owned) entry.copies.sort((a, b) => (a.volumeNumber ?? 0) - (b.volumeNumber ?? 0) || a.id - b.id);
  return { series: owned.sort((a, b) => a.title.localeCompare(b.title)) };
}
