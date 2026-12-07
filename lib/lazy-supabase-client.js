// Creates a Supabase client only when the route first uses it.
// The proxy binds top-level methods to the real client so Supabase internals
// retain their expected receiver while query builders remain untouched.
export function createLazySupabaseClient({ createClientImpl, url, key }) {
  let client;

  function getClient() {
    if (client) return client;
    if (typeof createClientImpl !== "function") {
      throw new Error("Supabase client factory is not configured.");
    }
    if (typeof url !== "string" || !url.trim() || typeof key !== "string" || !key.trim()) {
      throw new Error("Supabase server configuration is missing.");
    }
    client = createClientImpl(url, key);
    if (!client || (typeof client !== "object" && typeof client !== "function")) {
      throw new Error("Supabase client factory returned an invalid client.");
    }
    return client;
  }

  return new Proxy(Object.create(null), {
    get(_target, property) {
      const value = Reflect.get(getClient(), property, getClient());
      return typeof value === "function" ? value.bind(getClient()) : value;
    },
    set(_target, property, value) {
      return Reflect.set(getClient(), property, value, getClient());
    },
    has(_target, property) {
      return Reflect.has(getClient(), property);
    }
  });
}
