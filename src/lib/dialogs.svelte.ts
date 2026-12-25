/**
 * Közös megerősítő ablak és visszavonható törlés.
 * A megjelenítést a `components/Dialogs.svelte` végzi (az App.svelte-ben él).
 */
import { createDeleteQueue, type PendingDelete } from './pendingDelete';

export interface ConfirmOptions {
  title: string;
  text: string;
  confirmLabel: string;
}

const UNDO_MS = 7000;
const ERROR_MS = 5000;

export const dialogs = $state<{
  confirm: ConfirmOptions | null;
  undoMessage: string | null;
  error: string | null;
}>({ confirm: null, undoMessage: null, error: null });

let answer: ((ok: boolean) => void) | null = null;

/** Rákérdez; `true`, ha a felhasználó megerősítette. */
export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  answer?.(false);
  dialogs.confirm = options;
  return new Promise((resolve) => { answer = resolve; });
}

export function answerConfirm(ok: boolean): void {
  const resolve = answer;
  answer = null;
  dialogs.confirm = null;
  resolve?.(ok);
}

const queue = createDeleteQueue(
  UNDO_MS,
  (item) => {
    dialogs.undoMessage = item?.message ?? null;
    if (item) dialogs.error = null;
  },
  (err) => {
    console.warn('[dialogs] Törlés sikertelen:', err);
    const code = (err as { code?: string })?.code;
    const msg = `A törlés nem sikerült, az elem visszakerült.${code ? ` (${code})` : ''}`;
    dialogs.error = msg;
    setTimeout(() => { if (dialogs.error === msg) dialogs.error = null; }, ERROR_MS);
  },
);

export const deleteWithUndo = (item: PendingDelete): void => queue.schedule(item);
export const undoDelete = (): void => queue.undo();
/** Újratöltés vagy oldalváltás előtt kell, különben a törölt elem visszakerülne a listába. */
export const flushPendingDelete = (): Promise<void> => queue.flush();
