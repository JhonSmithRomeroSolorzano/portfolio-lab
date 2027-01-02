/** A queued cross-tab notification can predate a newer local choice. */
export function storedPreference(
  event: StorageEvent,
  key: string,
  view: Window,
) {
  if (event.key !== key && event.key !== null) return;
  try {
    const storage = view.localStorage;
    if (event.storageArea === storage) return storage.getItem(key);
  } catch {
    // Ignore unreadable storage. Only a successful null read means removal.
  }
}
