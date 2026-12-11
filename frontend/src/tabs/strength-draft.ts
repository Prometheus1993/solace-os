import type { FormExercise, FormSet, StrengthForm } from './strength-form.ts';

const KEY = 'solace.strength-draft.v1';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSet(value: unknown): value is FormSet {
  return isRecord(value) && typeof value.reps === 'string' && typeof value.kg === 'string' &&
    (value.secs === undefined || typeof value.secs === 'string');
}

function isExercise(value: unknown): value is FormExercise {
  return isRecord(value) && typeof value.name === 'string' &&
    Array.isArray(value.sets) && value.sets.length > 0 && value.sets.every(isSet);
}

export function readStrengthDraft(): StrengthForm | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (isRecord(value) && typeof value.date === 'string' && typeof value.notes === 'string' &&
        Array.isArray(value.exercises) && value.exercises.length > 0 && value.exercises.every(isExercise)) {
      return { date: value.date, notes: value.notes, exercises: value.exercises };
    }
  } catch {
    // A corrupt or unavailable store should still allow an online session.
  }
  return null;
}

export function writeStrengthDraft(form: StrengthForm): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(form));
    return true;
  } catch {
    return false;
  }
}

export function clearStrengthDraft(form: StrengthForm): void {
  try {
    // A different tab may have written a newer draft while this save was in flight.
    if (localStorage.getItem(KEY) === JSON.stringify(form)) localStorage.removeItem(KEY);
  } catch {
    // The session has already been saved on the server.
  }
}
