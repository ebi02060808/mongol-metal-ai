/**
 * Injectable Messenger image download + Storage upload boundary.
 * Preserves the legacy allow-list, redirect policy, size cap, and object naming.
 */
export function createMessengerPhotoStorageService({
  fetchImpl,
  storage,
  BufferCtor = Buffer,
  timeoutSignalFactory = milliseconds => AbortSignal.timeout(milliseconds),
  now = () => Date.now(),
  randomUUIDImpl
} = {}) {
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function");
  if (!storage || typeof storage.upload !== "function") throw new TypeError("storage must expose upload()");
  if (typeof BufferCtor?.from !== "function" || typeof BufferCtor?.concat !== "function") {
    throw new TypeError("BufferCtor must expose from() and concat()");
  }
  if (typeof timeoutSignalFactory !== "function") throw new TypeError("timeoutSignalFactory must be a function");
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (typeof randomUUIDImpl !== "function") throw new TypeError("randomUUIDImpl must be a function");

  return async function saveMessengerPhoto(orderId, attachment) {
    const imageUrl = attachment?.payload?.url;
    if (!imageUrl) throw new Error("Зургийн URL олдсонгүй");

    let parsedUrl;
    try {
      parsedUrl = new URL(imageUrl);
    } catch {
      throw new Error("Зургийн URL буруу байна");
    }

    const host = parsedUrl.hostname.toLowerCase();
    const allowedHost = host === "lookaside.fbsbx.com" ||
      host === "platform-lookaside.fbsbx.com" ||
      host.endsWith(".fbcdn.net");

    if (parsedUrl.protocol !== "https:" || !allowedHost ||
        parsedUrl.username || parsedUrl.password ||
        (parsedUrl.port && parsedUrl.port !== "443")) {
      throw new Error("Зургийн хаяг зөвшөөрөгдөөгүй");
    }

    const response = await fetchImpl(parsedUrl.href, {
      redirect: "error",
      signal: timeoutSignalFactory(15000)
    });
    if (!response.ok) throw new Error("Зургийг татаж чадсангүй");

    const contentType = (response.headers.get("content-type") || "")
      .split(";")[0].trim().toLowerCase();
    const extensions = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp"
    };
    if (!extensions[contentType]) throw new Error("Зургийн формат зөвшөөрөгдөөгүй");

    const maxSize = 10 * 1024 * 1024;
    const contentLength = Number(response.headers.get("content-length"));
    if (contentLength > maxSize) throw new Error("Зургийн хэмжээ 10 MB-аас их байна");
    if (!response.body) throw new Error("Зургийн өгөгдөл олдсонгүй");

    const reader = response.body.getReader();
    const chunks = [];
    let totalSize = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalSize += value.length;
        if (totalSize > maxSize) {
          await reader.cancel();
          throw new Error("Зургийн хэмжээ 10 MB-аас их байна");
        }
        chunks.push(BufferCtor.from(value));
      }
    } finally {
      reader.releaseLock();
    }

    const imageBuffer = BufferCtor.concat(chunks);
    const fileName = `${orderId}/${now()}-${randomUUIDImpl()}.${extensions[contentType]}`;
    const { error } = await storage.upload("messenger-photos", fileName, imageBuffer, {
      contentType,
      upsert: false
    });
    if (error) throw error;
    return fileName;
  };
}
