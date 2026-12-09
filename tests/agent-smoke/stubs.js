export function ref(v){ return { value: v } }
export function computed(f){ return { get value(){ return f() } } }
export function watch(){ }
export function reactive(o){ return o }
export function nextTick(f){ return Promise.resolve().then(f) }
export function readonly(o){ return o }
export function shallowRef(v){ return { value: v } }
export function toRaw(o){ return o }
export function markRaw(o){ return o }
export function onMounted(){ }
export function onBeforeUnmount(){ }
export function onUnmounted(){ }
export function effectScope(){ return { run: f => f(), stop(){} } }
export function isRef(r){ return r && typeof r === 'object' && 'value' in r }
export function unref(r){ return isRef(r) ? r.value : r }
export function triggerRef(){ }
export function defineComponent(o){ return o }
export function h(){ return null }
