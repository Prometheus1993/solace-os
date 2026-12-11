import { $, text, listButton, show } from './pda-ui.js';
import { getJson, postJsonFull } from './tabs/parts.tsx';
import { formatEur as formatPrice, todayIso } from './tokens.ts';

const normalize = (value) => (value ?? '').trim().toLocaleLowerCase();
const sameSeries = (entry, candidate) => normalize(entry.title) === normalize(candidate.title) &&
  (!candidate.publisher || normalize(entry.publisher) === normalize(candidate.publisher));
const volumeLabel = (number) => number === null ? 'One-shot' : `Volume ${number}`;
const volumeFor = (entry, number) => entry.volumes.find((volume) => volume.number === number);
const ownedCount = (entry) => entry.volumes.filter((volume) => volume.purchase).length;
const newRequestId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');

export function initManga() {
  let collection = [];
  let series;
  let draft;
  let review;
  let collectionRevision = 0;
  let catalogRevision = 0;
  let quoteRevision = 0;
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
    series = entry;
    $('detail-title').textContent = entry.title;
    $('detail-author').textContent = [entry.author, entry.edition].filter(Boolean).join(' · ');
    $('detail-author').hidden = !$('detail-author').textContent;
    $('purchase-success').textContent = '';
    $('owned-count').textContent = `${ownedCount(entry)} owned`;
    renderVolumes(false);
    show('detail');
  }

  function renderVolumes(missingOnly) {
    $('all-volumes').setAttribute('aria-pressed', String(!missingOnly));
    $('missing-volumes').setAttribute('aria-pressed', String(missingOnly));
    const volumes = [...series.volumes].sort((a, b) => a.number - b.number);
    const shown = missingOnly ? volumes.filter((volume) => !volume.purchase) : volumes;
    const rows = shown.map((volume) => {
      const purchase = volume.purchase;
      const name = volume.number == null ? volume.title || 'One-shot' : `Vol. ${volume.number}`;
      if (!purchase) {
        return listButton(name, 'Not owned', 'Log purchase ›', () => startPurchase(series, 'detail', volume.number));
      }
      const item = text('li', '');
      const row = text('div', '', 'row volume');
      const label = text('div', '');
      label.append(text('strong', name));
      if (volume.title && volume.number != null) label.append(text('small', volume.title));
      const aside = text('div', '', 'amount');
      aside.append(text('span', 'Owned', 'meta owned'));
      const info = [purchase.shop, purchase.date].filter(Boolean).join(' · ');
      if (info) label.append(text('small', info));
      if (purchase.cents != null) {
        aside.append(text('small', formatPrice(purchase.cents), 'price'));
        if (purchase.estimated) aside.append(text('small', 'Estimated', 'warn'));
      }
      row.append(label, aside);
      item.append(row);
      return item;
    });
    $('volumes').replaceChildren(...rows);
    $('volumes').hidden = rows.length === 0;
    $('no-missing-volumes').textContent = missingOnly ? 'No missing volumes in this list.' : 'No volumes recorded yet.';
    $('no-missing-volumes').hidden = rows.length !== 0;
  }

  $('all-volumes').addEventListener('click', () => renderVolumes(false));
  $('missing-volumes').addEventListener('click', () => renderVolumes(true));
  $('add-purchase').addEventListener('click', () => startPurchase(series, 'detail'));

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
  $('purchase-dialog').addEventListener('close', () => { quoteRevision++; });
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

  function startPurchase(candidate, from, number) {
    const matches = candidate.id ? [candidate] : collection.filter((entry) => sameSeries(entry, candidate));
    const existing = matches.length === 1 ? matches[0] : null;
    const entry = existing ?? candidate;
    const editingTitle = from === 'manual' && draft?.from === 'manual';
    quoteRevision++;
    draft = { entry, from, oneShot: number === null };
    if (!editingTitle) review = null;
    $('purchase-series').textContent = entry.title;
    $('purchase-edition').textContent = entry.edition ?? '';
    $('purchase-edition').hidden = !entry.edition;
    $('purchase-error').textContent = '';
    $('purchase-back').hidden = from !== 'manual';
    if (!editingTitle) {
      $('purchase-form').reset();
      $('purchase-volume').value = number ?? (existing ? '' : 1);
    }
    $('purchase-volume').disabled = draft.oneShot;
    $('purchase-volume').closest('label').hidden = draft.oneShot;
    $('price-hint').textContent = 'Leave blank to see the estimate for this volume.';
    showPurchaseStep('purchase');
  }

  $('purchase-back').addEventListener('click', () => {
    quoteRevision++;
    showPurchaseStep('manual');
  });
  $('review-back').addEventListener('click', () => showPurchaseStep('purchase'));
  $('purchase-form').addEventListener('input', () => {
    quoteRevision++;
    $('purchase-error').textContent = '';
    $('price-hint').textContent = 'Leave blank to see the estimate for this volume.';
  });

  $('purchase-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const revision = ++quoteRevision;
    const { entry } = draft;
    const number = draft.oneShot ? null : Number($('purchase-volume').value);
    const price = $('purchase-price').value.trim().replace(',', '.');
    const paid = price ? Math.round(Number(price) * 100) : null;
    if (number !== null && (!Number.isSafeInteger(number) || number < 1)) {
      $('purchase-error').textContent = 'Enter a positive whole volume number.';
      $('purchase-volume').focus();
      return;
    }
    if (volumeFor(entry, number)?.purchase) {
      $('purchase-error').textContent = `${volumeLabel(number)} is already owned.`;
      $(draft.oneShot ? 'purchase-dialog-title' : 'purchase-volume').focus();
      return;
    }
    if (price && (!/^\d+(?:\.\d{1,2})?$/.test(price) || !Number.isSafeInteger(paid) || paid < 1)) {
      $('purchase-error').textContent = 'Enter a price above €0 with up to two decimal places.';
      $('purchase-price').focus();
      return;
    }
    const identity = entry.id ? { seriesId: entry.id } : {
      title: entry.title, author: entry.author || null, publisher: entry.publisher || null,
      coverUrl: entry.coverUrl || null, totalVolumesKnown: entry.isSeries ? entry.totalVolumes : null,
    };
    const body = { ...identity, volumeNumber: number, priceCents: paid };
    $('purchase-error').textContent = '';
    $('price-hint').textContent = 'Checking this volume…';
    const quote = await postJsonFull('/api/pda-quote', body);
    if (revision !== quoteRevision || !$('purchase-dialog').open) return;
    $('price-hint').textContent = 'Leave blank to see the estimate for this volume.';
    if (!quote || quote.error || quote.owned) {
      $('purchase-error').textContent = quote?.owned ? `${volumeLabel(number)} is already owned.` :
        quote?.error || 'Couldn’t check this volume. Retry with Review purchase.';
      return;
    }
    // Editing and reviewing unchanged input after a lost response must replay the same operation.
    const signature = JSON.stringify(body);
    const requestId = review?.signature === signature ? review.requestId : newRequestId();
    review = { signature, requestId, body };
    const cents = paid ?? quote.priceCents;
    $('review-series').textContent = entry.title;
    $('review-edition').textContent = entry.edition || '';
    $('review-edition').hidden = $('review-edition-label').hidden = !entry.edition;
    $('review-volume').textContent = number ?? 'One-shot';
    $('review-price').textContent = cents == null ? 'No price available' : `${formatPrice(cents)} · ${paid == null ? 'Estimated' : 'Paid'}`;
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
    let volume = volumeFor(entry, number);
    if (!volume) {
      volume = { number };
      entry.volumes.push(volume);
    }
    volume.purchase = { cents: saved.priceCents, estimated: saved.estimated, date: saved.date ?? todayIso() };
    $('purchase-dialog').close();
    if (draft.from === 'detail') {
      $('owned-count').textContent = `${ownedCount(entry)} owned`;
      $('purchase-success').textContent = `Purchase saved. ${volumeLabel(number)} is now Owned.`;
      renderVolumes(false);
      $('purchase-success').focus();
    } else {
      $('series-search').value = entry.title;
      renderCollection();
      $('manga-success').textContent = `Purchase saved. ${entry.title} · ${volumeLabel(number)} is now Owned.`;
      $('manga-success').focus();
    }
  });

  return loadCollection;
}
