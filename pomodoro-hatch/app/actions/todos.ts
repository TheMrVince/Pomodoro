"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_TODOS, MAX_TODO_LENGTH, type Todo } from "@/lib/game";

export type AddTodoResult =
  | { ok: true; todo: Todo }
  | { ok: false; error: string };

export type TodoResult = { ok: true } | { ok: false; error: string };

// Shared first step: who is asking? Returns the verified user id or null.
async function getUserId(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims?.sub ?? null;
}

export async function addTodo(text: string): Promise<AddTodoResult> {
  const clean = typeof text === "string" ? text.trim() : "";
  if (clean.length === 0) {
    return { ok: false, error: "Type something first." };
  }
  if (clean.length > MAX_TODO_LENGTH) {
    return { ok: false, error: `Keep it under ${MAX_TODO_LENGTH} characters.` };
  }

  const userId = await getUserId();
  if (!userId) return { ok: false, error: "Please log in first." };

  const admin = createAdminClient();

  // A cap per user, so nobody can fill the table with junk.
  const { count } = await admin
    .from("todos")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);

  if ((count ?? 0) >= MAX_TODOS) {
    return { ok: false, error: "Your list is full. Delete something first." };
  }

  const { data, error } = await admin
    .from("todos")
    .insert({ user_id: userId, text: clean })
    .select("id, text, done")
    .single();

  if (error || !data) {
    console.error("addTodo: could not save", error);
    return { ok: false, error: "Could not add that item." };
  }

  return { ok: true, todo: data };
}

export async function setTodoDone(
  todoId: string,
  done: boolean,
): Promise<TodoResult> {
  if (typeof todoId !== "string" || typeof done !== "boolean") {
    return { ok: false, error: "Invalid request." };
  }

  const userId = await getUserId();
  if (!userId) return { ok: false, error: "Please log in first." };

  // .eq("user_id", ...) means someone else's item id changes nothing.
  const admin = createAdminClient();
  const { error } = await admin
    .from("todos")
    .update({ done })
    .eq("id", todoId)
    .eq("user_id", userId);

  if (error) {
    console.error("setTodoDone: could not update", error);
    return { ok: false, error: "Could not update that item." };
  }
  return { ok: true };
}

// Removes ALL of this user's to-do items (the "Clear" button).
export async function clearTodos(): Promise<TodoResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "Please log in first." };

  // Filtering by the verified user_id means only THEIR rows can ever go.
  const admin = createAdminClient();
  const { error } = await admin.from("todos").delete().eq("user_id", userId);

  if (error) {
    console.error("clearTodos: could not delete", error);
    return { ok: false, error: "Could not clear your list." };
  }
  return { ok: true };
}

export async function deleteTodo(todoId: string): Promise<TodoResult> {
  if (typeof todoId !== "string") {
    return { ok: false, error: "Invalid request." };
  }

  const userId = await getUserId();
  if (!userId) return { ok: false, error: "Please log in first." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("todos")
    .delete()
    .eq("id", todoId)
    .eq("user_id", userId);

  if (error) {
    console.error("deleteTodo: could not delete", error);
    return { ok: false, error: "Could not delete that item." };
  }
  return { ok: true };
}
