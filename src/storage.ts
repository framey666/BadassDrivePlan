export interface StorageStatus {
  persisted: boolean | 'unsupported';
}

/** Ask the browser not to evict our data. Best effort; result shown to the user. */
export async function requestPersistence(nav: Navigator = navigator): Promise<StorageStatus> {
  if (!nav.storage?.persist) return { persisted: 'unsupported' };
  const already = await nav.storage.persisted();
  if (already) return { persisted: true };
  return { persisted: await nav.storage.persist() };
}
