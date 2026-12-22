import type { Operation } from './operation';

const KEY = 'liniya-fronta:operation';

export function writeOperation(op: Operation) {
  try {
    localStorage.setItem(KEY, JSON.stringify(op));
  } catch {
    /* хранилище закрыто или переполнено — играем без сохранения */
  }
}

export function readOperation(): Operation | null {
  try {
    const op = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Operation | null;
    return op && op.v === 1 && Array.isArray(op.divisions) && op.phase !== 'over' ? op : null;
  } catch {
    return null;
  }
}

export function clearOperation() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* нечего чистить */
  }
}
