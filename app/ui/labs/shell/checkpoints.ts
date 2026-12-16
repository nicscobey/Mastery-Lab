// Test panel (?dev=1): the lab saves its state at the start of each step of
// Salty's guide, so jumping back to a step puts back the bench as the
// student actually left it (their own readings and all). A tiny store, so a
// checkpoint can be saved from an effect without setting React state there.

export type Checkpoint<T> = { id: number; key: string; label: string; state: T };

export function createCheckpoints<T>() {
  let list: Checkpoint<T>[] = [];
  let count = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    getState: () => list,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Saves a checkpoint for `key` (a step, say), unless the latest is already for it. */
    mark(key: string, label: () => string, state: T) {
      if (list.at(-1)?.key === key) return;
      count += 1;
      list = [...list, { id: count, key, label: label(), state }];
      emit();
    },
    /** Back to a checkpoint: it stays (now the latest), the ones after it go. */
    rewind(id: number): Checkpoint<T> | null {
      const i = list.findIndex((c) => c.id === id);
      if (i < 0) return null;
      list = list.slice(0, i + 1);
      emit();
      return list[i];
    },
    /** Keeps only the checkpoints `keep` says to (say, those before a step jumped back to). */
    keep(keep: (c: Checkpoint<T>) => boolean) {
      list = list.filter(keep);
      emit();
    },
    clear() {
      list = [];
      emit();
    },
  };
}
