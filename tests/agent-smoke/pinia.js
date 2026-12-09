const cache = {}
export function defineStore(id, setup){ return () => (cache[id] ||= setup()) }
