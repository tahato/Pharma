import { supabase } from "@/lib/supabase";

export async function fetchSuppliers() {
  const { data, error } = await supabase
    .from("suppliers")
    .select("id, name, phone")
    .order("name");
  if (error) throw error;
  return data;
}

// Owner only. Without id it creates a supplier, with id it edits it.
export async function saveSupplier({ id, name, phone }) {
  const values = { name: name.trim(), phone: phone?.trim() || null };
  const { error } = id
    ? await supabase.from("suppliers").update(values).eq("id", id)
    : await supabase.from("suppliers").insert(values);
  if (error) throw error;
}

// Owner only. Past deliveries keep their cost; they just lose the supplier name.
export async function deleteSupplier(id) {
  const { error } = await supabase.from("suppliers").delete().eq("id", id);
  if (error) throw error;
}
