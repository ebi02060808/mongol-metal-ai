/**
 * Server-side Meta Messenger transport adapter.
 * Dependencies are injected so tests can exercise transport behavior without
 * contacting Meta or requiring production credentials.
 */
export function createMetaMessengerClient({
  fetchImpl,
  accessToken,
  logger = console,
  FormDataCtor = globalThis.FormData,
  BlobCtor = globalThis.Blob
} = {}) {
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl is required");
  if (typeof accessToken !== "string" || !accessToken.trim()) {
    throw new TypeError("accessToken is required");
  }

  async function sendMessage(senderId, messageText) {
    const response = await fetchImpl(
      `https://graph.facebook.com/v26.0/me/messages?access_token=${accessToken}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: { id: senderId },
          message: { text: messageText }
        })
      }
    );

    const result = await response.json();
    if (!response.ok) {
      logger.error?.("Messenger send failed:", { status: response.status });
    }
    return result;
  }

  async function sendFileAttachment(senderId, fileBuffer, fileName) {
    if (typeof FormDataCtor !== "function" || typeof BlobCtor !== "function") {
      throw new TypeError("FormData and Blob constructors are required");
    }

    const form = new FormDataCtor();
    form.append("message", JSON.stringify({
      attachment: { type: "file", payload: { is_reusable: true } }
    }));
    form.append("filedata", new BlobCtor([fileBuffer], { type: "application/pdf" }), fileName);

    const uploadResponse = await fetchImpl(
      "https://graph.facebook.com/v26.0/me/message_attachments?access_token=" + accessToken,
      { method: "POST", body: form }
    );
    const uploadResult = await uploadResponse.json();
    logger.info?.("Messenger PDF upload completed:", {
      ok: uploadResponse.ok,
      hasAttachmentId: Boolean(uploadResult?.attachment_id)
    });

    if (!uploadResponse.ok || uploadResult.error || !uploadResult.attachment_id) {
      throw new Error(uploadResult.error?.message || "PDF Messenger-т байршуулагдсангүй");
    }

    const sendResponse = await fetchImpl(
      "https://graph.facebook.com/v26.0/me/messages?access_token=" + accessToken,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: { id: senderId },
          message: { attachment: { type: "file", payload: { attachment_id: uploadResult.attachment_id } } }
        })
      }
    );
    const sendResult = await sendResponse.json();
    logger.info?.("Messenger PDF send completed:", { ok: sendResponse.ok });

    if (!sendResponse.ok || sendResult.error) {
      throw new Error(sendResult.error?.message || "PDF Messenger-т илгээгдсэнгүй");
    }
    return sendResult;
  }

  return Object.freeze({ sendMessage, sendFileAttachment });
}
