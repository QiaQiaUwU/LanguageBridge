export const todos = [{ id: 1, text: '占位', due: '', done: false }, { id: 2, text: '背单词', due: '', done: false }]
export async function addTodo(t){ todos.push({ id: todos.length + 9, text: t, due: '', done: false }) }
export async function getTodos(){ return todos }
export async function deleteTodo(id){ const i = todos.findIndex(t => t.id === id); if (i >= 0) todos.splice(i, 1) }
