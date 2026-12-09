export class AiError extends Error {}
export const calls = []
export const replies = []
export async function askAiWithTools(prompt, tools, exec, system){ calls.push({ prompt, tools, system }); const r = replies.shift(); if (typeof r === 'function') return r(exec); return r || { text: '做完了', toolCalls: [] } }
export async function askAi(){ return '' }
export function isAiConfigured(){ return true }
