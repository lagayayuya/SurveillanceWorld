// A small IndexedDB for the tests: databases of one store or more, by key path, requests answered
// at the next microtask, a transaction complete once nothing is asked in it any more. What is stored
// is a copy, as a browser's.
type Any = Record<string, unknown>;
type Req = { result: unknown; error: null; onsuccess: (() => void) | null; onerror: null };

export function fakeIndexedDB() {
  const all = new Map<string, Map<string, { keyPath: string; rows: Map<string, Any> }>>();
  const open = (name: string) => {
    const req = { result: null as unknown, error: null, onsuccess: null, onerror: null, onupgradeneeded: null } as unknown as
      Req & { onupgradeneeded: (() => void) | null };
    const fresh = !all.has(name);
    const stores = all.get(name) ?? new Map();
    all.set(name, stores);
    req.result = {
      createObjectStore: (s: string, o: { keyPath: string }) =>
        stores.set(s, { keyPath: o.keyPath, rows: new Map() }),
      close() {},
      transaction: () => {
        const t = { oncomplete: null as (() => void) | null, onerror: null, onabort: null, objectStore: (s: string) => store(s) };
        let asked = 0;
        const later = () =>
          setTimeout(() => {
            if (asked === 0) t.oncomplete?.();
          }, 0);
        const run = (f: () => unknown): Req => {
          const r: Req = { result: undefined, error: null, onsuccess: null, onerror: null };
          asked += 1;
          queueMicrotask(() => {
            r.result = f();
            r.onsuccess?.();
            asked -= 1;
            if (!asked) later();
          });
          return r;
        };
        const store = (s: string) => {
          const { keyPath, rows } = stores.get(s) as { keyPath: string; rows: Map<string, Any> };
          return {
            getAll: () => run(() => structuredClone([...rows.values()])),
            getKey: (k: string) => run(() => (rows.has(k) ? k : undefined)),
            put: (row: Any) => {
              const copy = structuredClone(row);
              return run(() => void rows.set(String(copy[keyPath]), copy));
            },
            delete: (k: string) => run(() => void rows.delete(k)),
          };
        };
        later();
        return t;
      },
    };
    queueMicrotask(() => {
      if (fresh) req.onupgradeneeded?.();
      req.onsuccess?.();
    });
    return req;
  };
  return { open, rows: (db: string, store: string) => [...(all.get(db)?.get(store)?.rows.values() ?? [])] };
}
