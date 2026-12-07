/**
 * Injectable Supabase Storage boundary. Resolves the storage client only when
 * an operation runs and preserves the existing provider arguments/results.
 */
export function createMessengerStorageAdapter({ getStorage } = {}) {
  if (typeof getStorage !== "function") throw new TypeError("getStorage must be a function");
  function bucket(name) {
    if (typeof name !== "string" || !name.trim()) throw new TypeError("Storage bucket name is required");
    const storage = getStorage();
    if (!storage || typeof storage.from !== "function") throw new TypeError("Storage client must expose from()");
    const selected = storage.from(name);
    if (!selected) throw new TypeError("Storage bucket is unavailable");
    return selected;
  }
  return Object.freeze({
    async download(bucketName, objectPath) {
      if (typeof objectPath !== "string" || !objectPath) throw new TypeError("Storage object path is required");
      const selected = bucket(bucketName);
      if (typeof selected.download !== "function") throw new TypeError("Storage bucket must expose download()");
      return selected.download(objectPath);
    },
    async upload(bucketName, objectPath, file, options) {
      if (typeof objectPath !== "string" || !objectPath) throw new TypeError("Storage object path is required");
      const selected = bucket(bucketName);
      if (typeof selected.upload !== "function") throw new TypeError("Storage bucket must expose upload()");
      return selected.upload(objectPath, file, options);
    }
  });
}
