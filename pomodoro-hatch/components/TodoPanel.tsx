"use client";

import { useState } from "react";
import { addTodo, clearTodos, deleteTodo, setTodoDone } from "@/app/actions/todos";
import { MAX_TODO_LENGTH, type Todo } from "@/lib/game";

export default function TodoPanel({ initialTodos }: { initialTodos: Todo[] }) {
  const [todos, setTodos] = useState(initialTodos);
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    if (adding || text.trim().length === 0) return;

    setAdding(true);
    setError(null);
    const result = await addTodo(text);
    setAdding(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    setTodos((current) => [...current, result.todo]);
    setText("");
  }

  // "Optimistic" update: change the screen first so it feels instant, then
  // tell the server. If the server says no, put it back.
  async function onToggle(todo: Todo) {
    const next = !todo.done;
    setTodos((c) => c.map((t) => (t.id === todo.id ? { ...t, done: next } : t)));

    const result = await setTodoDone(todo.id, next);
    if (!result.ok) {
      setTodos((c) =>
        c.map((t) => (t.id === todo.id ? { ...t, done: todo.done } : t)),
      );
      setError(result.error);
    }
  }

  // Wipes the whole list right away (no confirmation).
  async function onClear() {
    if (todos.length === 0) return; // nothing to erase

    const before = todos;
    setTodos([]);
    setError(null);

    const result = await clearTodos();
    if (!result.ok) {
      setTodos(before);
      setError(result.error);
    }
  }

  async function onDelete(todo: Todo) {
    setTodos((c) => c.filter((t) => t.id !== todo.id));

    const result = await deleteTodo(todo.id);
    if (!result.ok) {
      setTodos((c) => [...c, todo]);
      setError(result.error);
    }
  }

  return (
    <section
      aria-labelledby="todo-heading"
      className="flex min-h-0 flex-col rounded-2xl border-2 border-[#CFDCC9] bg-white/70 p-4"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2
          id="todo-heading"
          className="text-base font-medium"
          style={{ fontFamily: "var(--font-fredoka)" }}
        >
          To-do
        </h2>
        <button
          type="button"
          onClick={onClear}
          className="rounded-full bg-[#6E4A86] px-3 py-1 text-xs font-semibold text-white outline-none transition hover:bg-[#59396D] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86]"
        >
          Clear
        </button>
      </div>

      <form onSubmit={onAdd} className="mb-2 flex gap-2">
        <label htmlFor="todo-text" className="sr-only">
          New to-do item
        </label>
        <input
          id="todo-text"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_TODO_LENGTH}
          placeholder="Add an item"
          className="min-w-0 flex-1 rounded-xl border-2 border-[#CFDCC9] bg-white/70 px-3 py-1.5 text-sm outline-none transition placeholder:text-[#25332B]/40 focus-visible:border-[#6E4A86]"
        />
        <button
          type="submit"
          disabled={adding}
          className="rounded-xl bg-[#6E4A86] px-3 py-1.5 text-sm font-semibold text-white outline-none transition hover:bg-[#59396D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86] disabled:opacity-60"
        >
          Add
        </button>
      </form>

      {error && (
        <p role="alert" className="mb-2 text-xs font-semibold text-[#9B2C2C]">
          {error}
        </p>
      )}

      {todos.length === 0 ? (
        <p className="text-sm">Nothing to do. Nice.</p>
      ) : (
        <ul className="flex min-h-0 max-h-28 flex-col gap-1 overflow-y-auto">
          {todos.map((todo) => (
            <li key={todo.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                id={`todo-${todo.id}`}
                checked={todo.done}
                onChange={() => onToggle(todo)}
                className="h-4 w-4 shrink-0 accent-[#6E4A86]"
              />
              <label
                htmlFor={`todo-${todo.id}`}
                className={`min-w-0 flex-1 break-words ${todo.done ? "line-through opacity-60" : ""}`}
              >
                {todo.text}
              </label>
              <button
                type="button"
                onClick={() => onDelete(todo)}
                aria-label={`Delete ${todo.text}`}
                className="shrink-0 rounded px-1 text-base leading-none outline-none hover:text-[#9B2C2C] focus-visible:outline-2 focus-visible:outline-[#6E4A86]"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
