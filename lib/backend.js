import "react-native-url-polyfill/auto";
import { PostgrestClient } from "@supabase/postgrest-js";
import { authFetch } from "@/lib/api";
import { getServerUrl } from "@/lib/serverUrl";

// Data client: the same .from() / .rpc() calls the services always used, sent to
// the pharmacy server (which forwards them to PostgREST). Only the PostgREST
// client library is used; there is no Supabase service behind it.
let client = null;
let clientUrl = null;

function current() {
  const url = getServerUrl();
  if (!url) throw new Error("server_not_set");
  if (!client || clientUrl !== url) {
    clientUrl = url;
    client = new PostgrestClient(`${url}/rest/v1`, { fetch: authFetch });
  }
  return client;
}

export const backend = {
  from: (table) => current().from(table),
  rpc: (fn, args, options) => current().rpc(fn, args, options),
};
