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
