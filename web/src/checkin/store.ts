import { useSyncExternalStore } from 'react';
import type { CheckinRecord, SaveCheckinInput, UpdateCheckinInput } from './model';
import { CHECKIN_STORAGE_KEY, createCheckinRepository } from './repository';
import { createIndexedDbPhotoPort } from './photoStorage';
import { createCheckinJournal } from './journal';

const repository = createCheckinRepository({ storage: () => window.localStorage });
const journal = createCheckinJournal({
  repository,
  photos: createIndexedDbPhotoPort(),
  withWriteLock: async (operation) => {
    if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request('travelmap-checkin-journal', operation);
    return operation();
  },
});
let listening = false;
function subscribe(listener: () => void) {
  if (!listening && typeof window !== 'undefined') {
    listening = true;
    window.addEventListener('storage', (event) => {
      if (event.key === CHECKIN_STORAGE_KEY || event.key === null) repository.refresh();
    });
  }
  return repository.subscribe(listener);
}

export function useCheckins(): readonly CheckinRecord[] {
  return useSyncExternalStore(subscribe, repository.getSnapshot);
}

export function useCheckinError(): string | null {
  return useSyncExternalStore(subscribe, repository.getError);
}

export function getCheckinError(): string | null { return repository.getError(); }
export function saveCheckin(input: SaveCheckinInput): Promise<{ record: CheckinRecord; duplicate: boolean }> {
  return journal.save(input);
}
export function updateCheckin(id: string, input: UpdateCheckinInput): Promise<CheckinRecord> { return journal.update(id, input); }
export function removeCheckin(id: string): Promise<void> { return journal.remove(id); }
export function exportCheckins(): Promise<string> { return journal.exportJson(); }
export function importCheckins(raw: string): Promise<number> { return journal.importJson(raw); }
export function readCheckinPhoto(id: string): Promise<string> { return journal.readPhoto(id); }
