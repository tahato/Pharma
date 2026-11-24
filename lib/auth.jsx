import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState } from "react";
import { endSession, startSession } from "@/lib/api";
import { backend } from "@/lib/backend";
import { loadServerUrl, saveServerUrl, subscribeServerUrl } from "@/lib/serverUrl";
import { clearSession, getSession, loadSession, subscribeSession } from "@/lib/session";

const AuthContext = createContext(null);

async function fetchProfile(userId) {
  const { data, error } = await backend
    .from("profiles")
    .select("id, username, full_name, role")
    .eq("id", userId)
    .single();
  if (error) throw error;
  return data;
}

// The screens expect { data, error } like before: an Error whose message is the
// server's code (invalid_credentials, username_taken, ...) goes to errorKey().
async function attempt(run) {
  try {
    return { data: { session: await run() }, error: null };
  } catch (error) {
    return { data: null, error };
  }
}

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState(null);
  const [serverUrl, setServerUrl] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      const url = await loadServerUrl();
      await loadSession();
      if (!alive) return;
      setServerUrl(url);
      setSession(getSession());
      setLoading(false);
    })();
    const offSession = subscribeSession((next) => {
      setSession(next);
      if (!next) queryClient.clear();
    });
    const offServer = subscribeServerUrl(setServerUrl);
    return () => {
      alive = false;
      offSession();
      offServer();
    };
  }, [queryClient]);

  const profile = useQuery({
    queryKey: ["profile", session?.user.id],
    queryFn: () => fetchProfile(session.user.id),
    enabled: !!session,
  });

  const value = {
    session,
    loading,
    serverUrl,
    profile: profile.data ?? null,
    isOwner: profile.data?.role === "owner",
    signIn: (username, password) => attempt(() => startSession("/auth/login", username, password)),
    // The database makes the first account the owner and later ones active staff.
    signUp: (username, password) => attempt(() => startSession("/auth/register", username, password)),
    signOut: () => endSession(),
    // A session belongs to one server: changing the address signs everyone out.
    changeServer: async (address) => {
      const url = await saveServerUrl(address);
      await clearSession();
      queryClient.clear();
      return url;
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
