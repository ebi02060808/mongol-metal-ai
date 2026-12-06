/**
 * Select event envelopes that can reach the existing Messenger event handler.
 * This is a pure boundary: it does not access Supabase, Storage, or Meta.
 */
export function selectProcessableMetaWebhookEvents(entries) {
  if (!Array.isArray(entries)) return [];

  const selected = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    if (!Array.isArray(entry.messaging)) continue;

    for (const event of entry.messaging) {
      if (!event || typeof event !== "object" || Array.isArray(event)) continue;
      if (!event.sender) continue;

      // Keep the legacy route's supported paths: payload postbacks and messages.
      if (!event.postback?.payload && !event.message) continue;
      selected.push(event);
    }
  }

  return selected;
}
