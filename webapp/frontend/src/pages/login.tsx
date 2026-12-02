import { Loader2, Lock, Server } from "lucide-react";
import { useState } from "react";
import { API_BASE } from "../api/config";

interface LoginProps {
  clientIp?: string;
  onSuccess: () => void;
}

export default function Login({ clientIp, onSuccess }: LoginProps) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || "Identifiant ou mot de passe incorrect");
      }
      onSuccess();
    } catch (err: any) {
      setError(err?.message || "Erreur de connexion");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh w-full flex items-center justify-center bg-background text-foreground p-4 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-900/20 via-background to-background">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="p-3 rounded-xl bg-primary/10 border border-primary/20">
            <Server className="w-7 h-7 text-primary" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">
            Virtualization Manager
          </h1>
          <p className="text-xs text-muted-foreground">
            Accès restreint — connectez-vous pour accéder aux VMs
            {clientIp ? ` (IP : ${clientIp})` : ""}
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs text-center">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-user"
              className="block text-xs font-medium text-muted-foreground mb-1.5"
            >
              Identifiant
            </label>
            <input
              id="login-user"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              className="w-full px-3 py-2 text-sm rounded-lg bg-background/60 border border-input focus:outline-none focus:border-primary"
            />
          </div>
          <div>
            <label
              htmlFor="login-pass"
              className="block text-xs font-medium text-muted-foreground mb-1.5"
            >
              Mot de passe
            </label>
            <input
              id="login-pass"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              autoFocus
              placeholder="••••••••"
              className="w-full px-3 py-2 text-sm rounded-lg bg-background/60 border border-input focus:outline-none focus:border-primary"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 font-medium text-sm disabled:opacity-50 transition-colors"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            Se connecter
          </button>
        </form>
      </div>
    </div>
  );
}
