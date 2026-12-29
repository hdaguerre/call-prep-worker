// In-memory stand-in for the parts of Workers KV the app uses: get, put with metadata, delete, list with prefix and cursor.
type Entry = { value: string; metadata?: unknown };

export function fakeKV(pageSize = 1000) {
  const store = new Map<string, Entry>();
  const kv = {
    async get(key: string, type?: "json") {
      const e = store.get(key);
      if (!e) return null;
      return type === "json" ? JSON.parse(e.value) : e.value;
    },
    async put(key: string, value: string, opts?: { metadata?: unknown }) {
      store.set(key, { value, metadata: opts?.metadata });
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list({ prefix = "", cursor }: { prefix?: string; cursor?: string } = {}) {
      const names = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = names.slice(start, start + pageSize);
      const done = start + pageSize >= names.length;
      return {
        keys: page.map((name) => ({ name, metadata: store.get(name)!.metadata })),
        list_complete: done,
        cursor: done ? undefined : String(start + pageSize),
      };
    },
  };
  return { kv: kv as unknown as KVNamespace, store };
}
