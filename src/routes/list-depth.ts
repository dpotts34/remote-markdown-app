import { replaceHistoryState } from './scroll';

export const VISIBLE_ROWS_KEY = 'remoteMarkdownVisibleRows';
export const INITIAL_VISIBLE_ROWS = 100;

export function readVisibleRows(): number {
  const value = history.state && typeof history.state === 'object'
    ? (history.state as Record<string, unknown>)[VISIBLE_ROWS_KEY]
    : undefined;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= INITIAL_VISIBLE_ROWS ? value : INITIAL_VISIBLE_ROWS;
}

export function saveVisibleRows(count: number): void {
  replaceHistoryState({ [VISIBLE_ROWS_KEY]: count });
}
