const p = new Proxy(function(){}, { get: (t, k) => k === 'then' ? undefined : p, apply: () => p, construct: () => p })
export default p
export const openDB = () => Promise.resolve({})
export const FSRS = p, createEmptyCard = p, generatorParameters = p, Rating = p, State = p
