import { api } from "@/lib/api";
import { backend } from "@/lib/backend";

export async function fetchTeam() {
  const { data, error } = await backend
    .from("profiles")
    .select("id, username, full_name, role, active")
    .order("role")
    .order("username");
  if (error) throw error;
  return data;
}

// Accounts are managed by the pharmacy server (owner only). Failures throw an
// Error whose message is the server's code (username_taken, weak_password, ...).
export const createStaff = ({ username, password }) =>
  api("/admin/users", { body: { username, password } });

export const setPassword = (userId, password) =>
  api(`/admin/users/${userId}/password`, { body: { password } });

export const setActive = (userId, active) =>
  api(`/admin/users/${userId}/active`, { body: { active } });

export async function setRole(userId, role) {
  const { error } = await backend.rpc("set_user_role", {
    p_user_id: userId,
    p_role: role,
  });
  if (error) throw error;
}
