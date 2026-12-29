// Netlify Blobs subset for local tests. Each read is a snapshot, never a live reference.
export function createStore(seed = {}) {
  const rows = new Map();
  let version = 0;
  const put = (key, data, metadata = {}) => {
    const etag = '"' + (++version) + '"';
    rows.set(key, { data: structuredClone(data), etag, metadata: structuredClone(metadata) });
    return { modified: true, etag };
  };
  for (const [key, data] of Object.entries(seed)) put(key, data);
  return {
    async get(key) {
      return structuredClone(rows.get(key)?.data ?? null);
    },
    async getWithMetadata(key) {
      return structuredClone(rows.get(key) ?? null);
    },
    async setJSON(key, data, { onlyIfMatch, onlyIfNew, metadata } = {}) {
      const current = rows.get(key);
      if ((onlyIfNew && current) || (onlyIfMatch !== undefined && current?.etag !== onlyIfMatch)) {
        return { modified: false, etag: current?.etag };
      }
      return put(key, data, metadata);
    },
    async delete(key) {
      rows.delete(key);
    },
    list({ prefix = "", paginate = false } = {}) {
      const blobs = [...rows].filter(([key]) => key.startsWith(prefix))
        .map(([key, { etag }]) => ({ key, etag }));
      const result = { blobs, directories: [] };
      return paginate ? (async function* () { yield result; })() : Promise.resolve(result);
    }
  };
}
