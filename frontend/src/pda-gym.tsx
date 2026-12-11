import { todayIso } from './tokens.ts';
import { getJson, postJsonFull } from './tabs/parts.tsx';
import { clearStrengthDraft, readStrengthDraft, writeStrengthDraft } from './tabs/strength-draft.ts';
import {
  emptyForm, formFromSession, normalizeName, summarizeSets, toPayload,
  type FormExercise, type StrengthForm,
} from './tabs/strength-form.ts';
import type { StrengthLogList, StrengthLogResult, StrengthLogSession } from '@solace/core';

const API = '/api/strength';
const EDITOR_KEY = 'solace.pda-gym-editor.v1';

interface Editor {
  name: string;
  count: string;
  reps: string;
  vary: boolean;
  weights: string[];
  overrides: string[];
  index: number | null;
}

function blankEditor(): Editor {
  return { name: '', count: '3', reps: '', vary: false, weights: [], overrides: [], index: null };
}

function readEditor(snapshot: string): Editor {
  try {
    const saved = JSON.parse(localStorage.getItem(EDITOR_KEY) ?? 'null');
    const entry = saved?.editor;
    if (saved?.snapshot === snapshot && entry && typeof entry.name === 'string' &&
        typeof entry.count === 'string' && typeof entry.reps === 'string' && typeof entry.vary === 'boolean' &&
        (entry.index === null || Number.isInteger(entry.index)) &&
        [entry.weights, entry.overrides].every((values) => Array.isArray(values) && values.every((v) => typeof v === 'string'))) {
      return entry;
    }
  } catch { /* Storage can be unavailable in private browsing. */ }
  return blankEditor();
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  node.className = className;
  return node;
}

function button(label: string, action: () => void, className = '') {
  const node = element('button', label, className);
  node.type = 'button';
  node.onclick = action;
  return node;
}

function summary(exercise: FormExercise) {
  return exercise.sets.map((set) => set.secs === undefined
    ? `${set.reps || '—'} × ${set.kg || '—'} kg`
    : `${set.secs || '—'} s`).join(' · ');
}

export function initGym() {
  const id = (name: string) => document.getElementById(name)!;
  const input = (name: string) => id(name) as HTMLInputElement;
  const control = (name: string) => id(name) as HTMLButtonElement;
  const form = id('exercise-form') as HTMLFormElement;
  const history = id('history') as HTMLDialogElement;
  const status = id('gym-status');
  const error = id('gym-error');

  const legacy = readStrengthDraft();
  let persistedForm = legacy;
  let persistedEditor: string | null = null;
  let date = legacy?.date ?? todayIso();
  let notes = legacy?.notes ?? '';
  let exercises = (legacy?.exercises ?? []).filter((ex) => ex.name || ex.sets.some((s) => s.kg || s.reps || s.secs));
  let editor = readEditor(JSON.stringify(legacy));
  if (editor.index !== null && !exercises[editor.index]) editor.index = null;
  let sessions: StrengthLogSession[] = [];
  let historyRequest = 0;
  let saving = false;
  let sameDay = false;
  const sessionForm = (): StrengthForm => ({ date, notes, exercises: exercises.length ? exercises : emptyForm(date).exercises });
  const dirty = () => editor.index !== null || Boolean(editor.name || editor.reps || editor.count !== '3' ||
    editor.vary || editor.weights.some(Boolean) || editor.overrides.some(Boolean));

  function persist() {
    sameDay = false;
    control('save-session').textContent = 'Save session';
    const current = sessionForm();
    const stored = writeStrengthDraft(current);
    if (stored) persistedForm = current;
    try {
      const snapshot = JSON.stringify({ snapshot: JSON.stringify(current), editor });
      localStorage.setItem(EDITOR_KEY, snapshot);
      persistedEditor = snapshot;
      if (!stored) throw new Error();
    } catch { status.textContent = 'Local draft storage is unavailable. Keep this page open until you save.'; }
  }

  function showFields() {
    const field = input('sets-input');
    const count = field.validity.valid ? Number(field.value) : 0;
    const container = id('set-inputs');
    container.replaceChildren();
    for (let i = 0; i < count; i++) {
      const card = element('div', '', 'set-card compact');
      const weight = element('input');
      weight.dataset.weight = '';
      weight.inputMode = 'decimal';
      weight.autocomplete = 'off';
      weight.required = true;
      weight.value = editor.weights[i] ?? '';
      weight.setAttribute('aria-label', `Set ${i + 1} weight (kg)`);
      weight.oninput = () => { editor.weights[i] = weight.value; };
      const label = element('label', `Set ${i + 1}`);
      label.append(weight);
      card.append(label);
      if (editor.vary) {
        const reps = element('input');
        reps.dataset.reps = '';
        reps.type = 'number';
        reps.inputMode = 'numeric';
        reps.min = '1';
        reps.max = '100';
        reps.placeholder = editor.reps;
        reps.value = editor.overrides[i] ?? '';
        reps.setAttribute('aria-label', `Set ${i + 1} reps`);
        reps.oninput = () => { editor.overrides[i] = reps.value; };
        const repsLabel = element('label', 'Reps');
        repsLabel.append(reps);
        card.append(repsLabel);
      }
      container.append(card);
    }
  }

  function renderEditor() {
    input('exercise').value = editor.name;
    input('sets-input').value = editor.count;
    input('reps').value = editor.reps;
    input('vary-reps').checked = editor.vary;
    id('clear-exercise').hidden = !dirty();
    id('clear-exercise').textContent = editor.index === null ? 'Clear' : 'Cancel edit';
    id('log-exercise').textContent = editor.index === null ? 'Log exercise' : 'Update exercise';
    id('recent-exercises').hidden = editor.index !== null || !id('recent-exercises').childElementCount;
    showFields();
  }

  function loadExercise(ex: FormExercise, index: number | null) {
    if (dirty()) {
      error.textContent = 'Log or clear your current entry first.';
      return;
    }
    const reps = ex.sets[0]?.reps ?? '';
    editor = {
      name: ex.name, index, count: String(ex.sets.length), reps,
      vary: ex.sets.some((s) => s.reps !== reps),
      weights: index === null ? [] : ex.sets.map((s) => s.kg),
      overrides: ex.sets.map((s) => s.reps === reps ? '' : s.reps),
    };
    error.textContent = '';
    renderEditor();
    persist();
    if (index !== null) input('exercise').focus();
  }

  function recentChoices() {
    const recent = new Map<string, FormExercise>();
    const available = [...exercises].reverse().concat(sessions.flatMap((s) => formFromSession(s, 'edit', date).exercises));
    for (const ex of available) {
      const key = normalizeName(ex.name).toLowerCase();
      if (key && !recent.has(key) && ex.sets.length <= 50 && ex.sets.every((s) => s.secs === undefined)) recent.set(key, ex);
      if (recent.size === 3) break;
    }
    const container = id('recent-exercises');
    container.replaceChildren();
    if (recent.size) container.append(element('span', 'Recent', 'hint'), ...[...recent.values()].map((ex) => button(ex.name, () => loadExercise(ex, null))));
    container.hidden = recent.size === 0 || editor.index !== null;
  }

  function renderSession() {
    const list = id('logged-exercises');
    list.replaceChildren(...exercises.map((ex, index) => {
      const item = element('li', '', 'logged-exercise compact');
      const line = element('div', '', 'row');
      const actions = element('div', '', 'actions exercise-actions');
      if (ex.sets.every((s) => s.secs === undefined)) {
        const edit = button('Edit', () => loadExercise(ex, index), 'link');
        edit.setAttribute('aria-label', `Edit ${ex.name}`);
        actions.append(edit);
      }
      const remove = button('Remove', () => {
        if (editor.index === index) editor = blankEditor();
        else if (editor.index !== null && editor.index > index) editor.index--;
        exercises.splice(index, 1);
        renderSession();
        renderEditor();
        persist();
      }, 'link');
      remove.setAttribute('aria-label', `Remove ${ex.name}`);
      actions.append(remove);
      line.append(element('h3', ex.name || 'Unnamed exercise'), actions);
      item.append(line, element('p', summary(ex), 'hint'));
      return item;
    }));
    list.hidden = !exercises.length;
    id('no-exercises').hidden = Boolean(exercises.length);
    id('exercise-count').textContent = exercises.length ? `${exercises.length} exercise${exercises.length === 1 ? '' : 's'}` : '';
    control('save-session').disabled = saving || !exercises.length;
    recentChoices();
  }

  form.addEventListener('input', (e) => {
    editor.name = input('exercise').value;
    editor.count = input('sets-input').value;
    editor.reps = input('reps').value;
    editor.vary = input('vary-reps').checked;
    if ([input('sets-input'), input('vary-reps'), input('reps')].includes(e.target as HTMLInputElement)) showFields();
    id('clear-exercise').hidden = !dirty();
    error.textContent = '';
    persist();
  });

  control('clear-exercise').onclick = () => {
    editor = blankEditor();
    error.textContent = '';
    renderEditor();
    persist();
    input('exercise').focus();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const name = normalizeName(editor.name);
    const ex: FormExercise = { name, sets: Array.from({ length: Number(editor.count) }, (_, i) => ({
      kg: editor.weights[i] ?? '', reps: (editor.vary && editor.overrides[i]) || editor.reps,
    })) };
    const result = toPayload({ date, notes, exercises: [ex] });
    if (!result.ok) { error.textContent = result.error; return; }
    if (editor.index === null) exercises.push(ex);
    else exercises[editor.index] = ex;
    editor = blankEditor();
    status.textContent = `${name} logged.`;
    renderEditor();
    renderSession();
    persist();
  };

  function renderHistory() {
    const list = id('sessions');
    list.replaceChildren(...sessions.map((session) => {
      const item = element('li', '', 'panel compact');
      const heading = element('div', '', 'row');
      heading.append(element('h3', session.date), element('span', `${session.exercises.length} exercise${session.exercises.length === 1 ? '' : 's'}`, 'meta marker'));
      item.append(heading);
      if (session.notes) item.append(element('p', session.notes, 'hint'));
      for (const ex of session.exercises) {
        const row = element('div');
        row.append(element('strong', ex.name), element('p', summarizeSets(ex.sets), 'hint exercise-weights'));
        item.append(row);
      }
      return item;
    }));
    if (!sessions.length) list.append(element('li', 'No saved sessions yet.', 'hint'));
  }

  async function refreshHistory() {
    const request = ++historyRequest;
    if (!sessions.length) id('sessions').replaceChildren(element('li', 'Loading sessions…', 'hint'));
    const result = await getJson<StrengthLogList>(API);
    if (request !== historyRequest) return;
    if (result) {
      sessions = result.sessions;
      renderHistory();
      recentChoices();
    } else {
      renderHistory();
      if (!sessions.length) id('sessions').replaceChildren();
      const item = element('li', 'Couldn’t refresh history. ', 'panel');
      item.append(button('Retry', () => void refreshHistory()));
      id('sessions').prepend(item);
    }
  }
  control('open-history').onclick = () => {
    history.showModal();
    id('history-title').focus();
    void refreshHistory();
  };
  control('save-session').onclick = async () => {
    if (saving) return;
    if (dirty()) {
      error.textContent = 'Log or clear the current exercise before saving the session.';
      input('exercise').focus();
      return;
    }
    const current = sessionForm();
    const result = toPayload(current);
    if (!result.ok) { error.textContent = result.error; return; }
    saving = true;
    const controls = [...id('gym').querySelectorAll<HTMLButtonElement | HTMLInputElement>('button:enabled,input:enabled')];
    controls.forEach((node) => { node.disabled = true; });
    status.textContent = 'Saving session…';
    const response = await postJsonFull<StrengthLogResult | { error: string }>(API, { ...result.payload, allowSameDay: sameDay });
    saving = false;
    controls.forEach((node) => { node.disabled = false; });
    if (!response || !('ok' in response) || !response.ok) {
      sameDay = response?.error === 'same_day';
      status.textContent = sameDay ? `Another session exists on ${date}. Save this as a separate session?` :
        response?.error ?? 'Connection lost. Your session is ready to retry.';
      control('save-session').textContent = sameDay ? 'Save separate session' : 'Retry save';
      return;
    }
    if (persistedForm) clearStrengthDraft(persistedForm);
    persistedForm = null;
    try {
      if (localStorage.getItem(EDITOR_KEY) === persistedEditor) localStorage.removeItem(EDITOR_KEY);
    } catch { /* The session was saved even if local storage is unavailable. */ }
    persistedEditor = null;
    sameDay = false;
    exercises = [];
    editor = blankEditor();
    date = todayIso();
    notes = '';
    status.textContent = response.status === 'already_logged' ? 'Session already saved.' : 'Session saved.';
    control('save-session').textContent = 'Save session';
    renderEditor();
    renderSession();
    void refreshHistory();
    id('gym-title').focus();
  };

  renderEditor();
  renderSession();
  void refreshHistory();
}
