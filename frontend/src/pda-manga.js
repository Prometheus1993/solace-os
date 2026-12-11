import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { $, text, listButton, show } from './pda-ui.js';
import { getJson, postJsonFull } from './tabs/parts.tsx';
import { MangaSeriesDetail, newMangaRequestId } from './manga/MangaSeriesDetail.tsx';
import { todayIso } from './tokens.ts';

const normalize = (value) => (value ?? '').trim().toLocaleLowerCase();
const sameSeries = (entry, candidate) => normalize(entry.title) === normalize(candidate.title) &&
  (!candidate.publisher || normalize(entry.publisher) === normalize(candidate.publisher));
const volumeLabel = (number) => number === null ? 'One-shot' : `Volume ${number}`;
const ownedCount = (entry) => new Set(entry.volumes.filter((volume) => volume.purchase).map((volume) => volume.number)).size;

function syncOwnedVolume(entry, update) {
  const record = entry.volumes.find((volume) => volume.copyId != null && volume.copyId === update.copyId) ??
    entry.volumes.find((volume) => volume.number === update.number && !volume.purchase);
  const next = {
    number: update.number, title: update.title ?? record?.title ?? null, recorded: true,
    copyId: update.copyId, readStatus: update.readStatus, readDate: update.readDate, format: update.format ?? record?.format ?? null,
    purchase: record?.purchase ?? { date: update.acquiredDate, shop: update.shop },
  };
  if (record) Object.assign(record, next);
  else entry.volumes.push(next);
}

export function initManga() {
  let collection = [];
  const detail = createRoot($('manga-detail'));
  let detailVisit = 0;
  let draft;
  let review;
  let collectionRevision = 0;
  let catalogRevision = 0;
  let catalogTimer;

  function renderCollection() {
    const query = normalize($('series-search').value);
    const matches = collection.filter((entry) =>
      [entry.title, entry.author].some((value) => normalize(value).includes(query)));
    $('series-list').replaceChildren(...matches.map((entry) =>
      listButton(entry.title, [entry.author, entry.edition].filter(Boolean).join(' · '), `${ownedCount(entry)} owned ›`, () => openDetail(entry))));
    $('series-list').hidden = matches.length === 0;
    $('no-series').hidden = matches.length !== 0;
    $('no-series').textContent = query ? 'No matches on your shelf.' : 'Your manga shelf is empty.';
    searchEditions(query);
  }

  function searchEditions(query) {
    const revision = ++catalogRevision;
    clearTimeout(catalogTimer);
    $('catalog-results').hidden = query.length < 2;
    $('editions').hidden = true;
    if (query.length < 2) return;
    $('lookup-status').textContent = 'Searching editions…';
    catalogTimer = setTimeout(async () => {
      const result = await getJson(`/api/manga-lookup?title=${encodeURIComponent(query)}`);
      if (revision !== catalogRevision) return;
      if (!result) {
        $('lookup-status').textContent = 'Edition search unavailable. ';
        const retry = text('button', 'Retry', 'link');
        retry.onclick = () => searchEditions(query);
        $('lookup-status').append(retry);
        return;
      }
      const candidates = result.candidates.filter((entry) => !collection.some((item) => sameSeries(item, entry)));
      $('editions').replaceChildren(...candidates.map((candidate) => {
        const author = candidate.author || candidate.matchedAuthor;
        const edition = [candidate.publisher, candidate.edition, candidate.language?.toUpperCase()].filter(Boolean).join(' · ');
        const entry = { ...candidate, edition, author, volumes: [] };
        return listButton(entry.title, [author, edition].filter(Boolean).join(' · '), 'Choose ›', () => startPurchase(entry, 'manga'));
      }));
      $('editions').hidden = candidates.length === 0;
      $('lookup-status').textContent = candidates.length ? '' : 'No catalog editions match.';
    }, 350);
  }

  async function loadCollection() {
    const revision = ++collectionRevision;
    catalogRevision++;
    clearTimeout(catalogTimer);
    $('collection-loading').hidden = false;
    $('collection-error').hidden = true;
    $('collection').hidden = true;
    const result = await getJson('/api/pda-collection');
    if (revision !== collectionRevision) return;
    $('collection-loading').hidden = true;
    $('collection-error').hidden = !!result;
    if (!result) return;
    collection = result.series;
    $('collection').hidden = false;
    renderCollection();
  }

  $('series-search').addEventListener('input', () => {
    $('manga-success').textContent = '';
    renderCollection();
  });
  $('collection-retry').addEventListener('click', loadCollection);
  function openDetail(entry) {
    const series = {
      ...entry,
      volumes: entry.volumes.filter((volume) => volume.recorded).map((volume) => ({
        ...volume, acquiredDate: volume.purchase?.date, shop: volume.purchase?.shop,
      })),
    };
    // show() moves focus to the new detail heading immediately.
    flushSync(() => detail.render(createElement(MangaSeriesDetail, {
      key: ++detailVisit, series, pdaHeadingId: 'detail-title', onVolumeChange: (volume) => syncOwnedVolume(entry, volume),
    })));
    show('detail');
  }

  function showPurchaseStep(step) {
    const dialog = $('purchase-dialog');
    for (const section of dialog.querySelectorAll('section')) section.hidden = section.id !== step;
    const heading = $('purchase-dialog-title');
    heading.textContent = { manual: 'Enter series title', purchase: 'Add purchase', review: 'Review purchase' }[step];
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    heading.focus({ preventScroll: true });
  }

  $('open-manual').addEventListener('click', () => {
    draft = null;
    review = null;
    $('manual-form').reset();
    $('manual-title-input').setCustomValidity('');
    showPurchaseStep('manual');
  });
  $('purchase-dialog').addEventListener('cancel', (event) => {
    if ($('purchase-close').disabled) event.preventDefault();
  });

  $('manual-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('manual-title-input');
    const title = input.value.trim();
    if (!title) {
      input.setCustomValidity('Enter a series title.');
      input.reportValidity();
      return;
    }
    startPurchase({ title, author: $('manual-author').value.trim(), volumes: [] }, 'manual');
  });
  $('manual-title-input').addEventListener('input', (event) => event.target.setCustomValidity(''));

  function startPurchase(candidate, from) {
    const matches = candidate.id ? [candidate] : collection.filter((entry) => sameSeries(entry, candidate));
    const existing = matches.length === 1 ? matches[0] : null;
    const entry = existing ?? candidate;
    const editingTitle = from === 'manual' && draft?.from === 'manual';
    draft = { entry, from };
    if (!editingTitle) review = null;
    $('purchase-series').textContent = entry.title;
    $('purchase-edition').textContent = entry.edition ?? '';
    $('purchase-edition').hidden = !entry.edition;
    $('purchase-error').textContent = '';
    $('purchase-back').hidden = from !== 'manual';
    if (!editingTitle) {
      $('purchase-form').reset();
      $('purchase-volume').value = existing ? '' : 1;
    }
    showPurchaseStep('purchase');
  }

  $('purchase-back').addEventListener('click', () => showPurchaseStep('manual'));
  $('review-back').addEventListener('click', () => showPurchaseStep('purchase'));
  $('purchase-form').addEventListener('input', () => {
    $('purchase-error').textContent = '';
  });

  $('purchase-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const { entry } = draft;
    const number = Number($('purchase-volume').value);
    if (!Number.isSafeInteger(number) || number < 1) {
      $('purchase-error').textContent = 'Enter a positive whole volume number.';
      $('purchase-volume').focus();
      return;
    }
    if (entry.volumes.some((volume) => volume.number === number && volume.purchase)) {
      $('purchase-error').textContent = `${volumeLabel(number)} is already owned.`;
      $('purchase-volume').focus();
      return;
    }
    const identity = entry.id ? { seriesId: entry.id } : {
      title: entry.title, author: entry.author || null, publisher: entry.publisher || null,
      coverUrl: entry.coverUrl || null, totalVolumesKnown: entry.isSeries === false ? 1 : entry.totalVolumes ?? null,
    };
    const body = { ...identity, volumeNumber: number };
    $('purchase-error').textContent = '';
    // Editing and reviewing unchanged input after a lost response must replay the same operation.
    const signature = JSON.stringify(body);
    const requestId = review?.signature === signature ? review.requestId : newMangaRequestId();
    review = { signature, requestId, body };
    $('review-series').textContent = entry.title;
    $('review-edition').textContent = entry.edition || '';
    $('review-edition').hidden = $('review-edition-label').hidden = !entry.edition;
    $('review-volume').textContent = number;
    $('review-note').textContent = entry.id ? 'This marks the volume Owned.' : 'This saves the new series and marks the volume Owned.';
    $('confirm').textContent = 'Confirm purchase';
    $('save-error').textContent = $('save-status').textContent = '';
    showPurchaseStep('review');
  });

  $('confirm').addEventListener('click', async () => {
    if ($('confirm').disabled) return;
    const controls = [$('confirm'), $('review-back'), $('purchase-close')];
    controls.forEach((control) => { control.disabled = true; });
    $('save-error').textContent = '';
    $('save-status').textContent = 'Saving purchase…';
    const saved = await postJsonFull('/api/pda-purchase', { ...review.body, requestId: review.requestId });
    controls.forEach((control) => { control.disabled = false; });
    $('save-status').textContent = '';
    if (!saved?.seriesId) {
      $('save-error').textContent = saved?.error || 'Couldn’t confirm the save. Your entries are still here.';
      $('confirm').textContent = 'Retry';
      $('confirm').focus();
      return;
    }
    const number = review.body.volumeNumber;
    const entry = collection.find((item) => item.id === saved.seriesId) ?? draft.entry;
    if (!collection.includes(entry)) collection.push(entry);
    entry.id = saved.seriesId;
    entry.totalVolumesKnown ??= review.body.totalVolumesKnown ?? null;
    syncOwnedVolume(entry, { number, title: null, copyId: saved.copyId ?? null, readStatus: saved.readStatus ?? 'unread',
      readDate: saved.readDate ?? null, format: null, acquiredDate: saved.date ?? todayIso() });
    $('purchase-dialog').close();
    $('series-search').value = entry.title;
    renderCollection();
    $('manga-success').textContent = `Purchase saved. ${entry.title} · ${volumeLabel(number)} is now Owned.`;
    $('manga-success').focus();
  });

  return loadCollection;
}
