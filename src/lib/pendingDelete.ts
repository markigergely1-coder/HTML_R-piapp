/**
 * Visszavonható törlés: a rekord a felületről azonnal eltűnik, de az
 * adatbázisból csak a várakozási idő után törlődik.
 *
 * FONTOS: a visszavonás ezért NEM hozza létre újra a rekordot. Egy új
 * `cancelled_sessions` dokumentum azonnal push értesítést küldene mindenkinek
 * (lásd functions/src/notifications.ts → onCancellation).
 */

export interface PendingDelete {
  /** Pl. "Kiss Anna törölve" */
  message: string;
  /** A tényleges törlés az adatbázisból. */
  commit: () => Promise<void>;
  /** Visszateszi a rekordot a felületre (visszavonáskor vagy sikertelen törléskor). */
  restore: () => void;
}

export interface DeleteQueue {
  schedule(item: PendingDelete): void;
  undo(): void;
  /** Azonnal végrehajtja a függő törlést (pl. oldalváltáskor). */
  flush(): Promise<void>;
}

export function createDeleteQueue(
  delayMs: number,
  onChange: (item: PendingDelete | null) => void,
  onError: (err: unknown) => void,
): DeleteQueue {
  let current: PendingDelete | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function take(): PendingDelete | null {
    const item = current;
    clearTimeout(timer);
    current = null;
    if (item) onChange(null);
    return item;
  }

  async function flush() {
    const item = take();
    if (!item) return;
    try {
      await item.commit();
    } catch (err) {
      item.restore();
      onError(err);
    }
  }

  return {
    schedule(item) {
      void flush();
      current = item;
      timer = setTimeout(() => void flush(), delayMs);
      onChange(item);
    },
    undo() {
      take()?.restore();
    },
    flush,
  };
}
