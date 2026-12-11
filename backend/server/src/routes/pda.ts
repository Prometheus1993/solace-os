import { listPdaCollection, priceTablePath, readPriceTable } from '@solace/data';
import type { Deps } from '../deps.ts';
import { BadRequest, json, jsonBody, type Body, type Routes } from '../http.ts';
import { need, optPosInt, str } from '../validate.ts';

function inputOf(body: Body) {
  const positive = (key: string) => {
    const value = optPosInt(body, key);
    if (value !== null && !Number.isSafeInteger(value)) throw new BadRequest(`Invalid ${key}`);
    return value;
  };
  const seriesId = positive('seriesId');
  const title = str(body['title']);
  if (seriesId === null && !title) throw new BadRequest('Enter a series title.');
  const volumeNumber = body['volumeNumber'] === null && seriesId !== null
    ? null
    : need(positive('volumeNumber'), 'Enter a whole volume number above zero.');
  return { seriesId, title, author: str(body['author']), publisher: str(body['publisher']),
    coverUrl: str(body['coverUrl']), totalVolumesKnown: positive('totalVolumesKnown'),
    volumeNumber, priceCents: positive('priceCents') };
}

export function pdaRoutes({ repo, clock }: Deps): Routes {
  return {
    '/api/pda-collection': { GET: async ({ res }) => json(res, 200, await listPdaCollection(repo)) },
    '/api/pda-quote': { POST: async ({ req, res }) => {
      const result = repo.archivePurchases.quote(inputOf(await jsonBody(req)), readPriceTable(priceTablePath()));
      json(res, 'error' in result ? 400 : 200, result);
    } },
    '/api/pda-purchase': { POST: async ({ req, res }) => {
      const body = await jsonBody(req);
      const id = need(str(body['requestId']), 'Missing purchase request ID.');
      if (!/^[\w-]{1,128}$/.test(id)) throw new BadRequest('Invalid purchase request ID.');
      // Older cached clients send priceCents explicitly, including null for an estimate.
      const table = 'priceCents' in body ? readPriceTable(priceTablePath()) : null;
      const result = repo.archivePurchases.buy(inputOf(body), id, clock.today(), table);
      if ('error' in result) json(res, result.status, { error: result.error });
      else json(res, 200, result);
    } },
  };
}
