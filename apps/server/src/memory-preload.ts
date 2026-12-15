import type { MemoryContext } from './memory.ts';

// Reads memory while the user is still talking, so the turn does not wait for it. What was read ahead is used only if it
// is still what the database holds: a save made from an old version is refused, and the turn would be lost.
export type MemoryPreloadOptions = {
  load: (signal: AbortSignal) => Promise<MemoryContext>;
  // Resolves once everything already said is written (the previous turn, and the cut of an interrupted reply).
  settled: () => Promise<unknown>;
  // Changes with every write to memory, from any conversation on this server.
  writes: () => number;
  maxAgeMs?: number; patienceMs?: number; now?: () => number;
};
type Ahead = { context: Promise<MemoryContext>; controller: AbortController; at: number; writes?: number; failed?: boolean };

export function createMemoryPreload({ load, settled, writes, maxAgeMs = 60_000, patienceMs = 2500, now = Date.now }: MemoryPreloadOptions) {
  let ahead: Ahead | undefined, known: { item: Ahead; context: MemoryContext } | undefined;
  const fresh = (item: Ahead) => !item.failed && now() - item.at < maxAgeMs && (item.writes === undefined || item.writes === writes());
  function drop() { ahead?.controller.abort(); ahead = undefined; }
  return {
    // The user started talking. Noises and repeated notices reuse the reading already under way.
    start() {
      if (ahead && fresh(ahead)) return;
      drop();
      const controller = new AbortController(), item: Ahead = { controller, at: now(), context: undefined as never };
      item.context = settled().then(() => {
        controller.signal.throwIfAborted();
        item.writes = writes(); item.at = now();
        return load(controller.signal);
      });
      item.context.then((context) => { known = { item, context }; }, () => { item.failed = true; });
      ahead = item;
    },
    drop,
    // What the reading ahead found, if it is done and still current.
    peek(): MemoryContext | undefined { return known && known.item === ahead && fresh(known.item) ? known.context : undefined; },
    // The turn needs memory: what was read ahead, or a new reading when there is none, it is outdated, failed or is late.
    async take(signal: AbortSignal): Promise<MemoryContext> {
      const item = ahead;
      if (!item || !fresh(item)) { drop(); return load(signal); }
      const stop = () => item.controller.abort();
      let timer: ReturnType<typeof setTimeout> | undefined, second: Promise<MemoryContext> | undefined;
      signal.addEventListener('abort', stop, { once: true });
      try {
        const late = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), patienceMs); });
        let context = await Promise.race([item.context.catch(() => undefined), late]);
        signal.throwIfAborted();
        if (context && item.writes === writes()) return context;
        // Late, failed, or someone wrote in the meantime. A late one may still win the race, if nothing was written since.
        second = load(signal);
        if (context || item.failed) return await second;
        return await Promise.any([second, item.context.then((found) => { if (item.writes !== writes()) throw new Error('Memória: leitura desatualizada.'); return found; })])
          .catch(() => second!);
      } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); if (ahead === item && !fresh(item)) ahead = undefined; }
    },
  };
}
