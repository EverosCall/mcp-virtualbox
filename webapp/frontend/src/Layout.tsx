import { clsx } from "clsx";
import {
  ChevronLeft,
  ChevronRight,
  Code2,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ScrollText,
  Server,
  Settings,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { API_BASE } from "./api/config";

// EXPERIMENTAL light mode (invert hack). Not fleet standard — see index.css.
// Toggling `.dark` off the root flips the invert filter; persisted so the
// choice survives reloads. Delete this + the CSS block to revert.
const THEME_KEY = "virtualization-light-mode";

function useExperimentalTheme() {
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", !light);
    try {
      localStorage.setItem(THEME_KEY, light ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  }, [light]);

  return { light, toggle: () => setLight((v) => !v) };
}

interface LayoutProps {
  onLogout?: () => void;
}

export default function Layout({ onLogout }: LayoutProps) {
  const [isOpen, setIsOpen] = useState(false);

  const handleLogout = async () => {
    try {
      await fetch(`${API_BASE}/api/v1/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // ignore network error on logout
    }
    onLogout?.();
  };
  const [isMinimized, setIsMinimized] = useState(() => {
    return localStorage.getItem("sidebar-minimized") === "true";
  });
  const { light, toggle } = useExperimentalTheme();

  const toggleMinimize = () => {
    setIsMinimized((prev) => {
      const next = !prev;
      localStorage.setItem("sidebar-minimized", String(next));
      return next;
    });
  };
  const navItems = [
    { to: "/", icon: LayoutDashboard, label: "Dashboard" },
    { to: "/virtualbox", icon: Server, label: "VirtualBox" },
    { to: "/tools", icon: Terminal, label: "Tools Console" },
    { to: "/api-docs", icon: Code2, label: "API Docs" },
    { to: "/logs", icon: ScrollText, label: "System Logs" },
    { to: "/help", icon: HelpCircle, label: "Help & Docs" },
    { to: "/settings", icon: Settings, label: "Settings" },
  ];

  return (
    <div className="flex h-dvh bg-background text-foreground overflow-hidden font-sans selection:bg-primary/20 relative">
      {/* Mobile Top Header Bar */}
      <header className="md:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-border/50 absolute top-0 left-0 right-0 z-20 h-16">
        <div className="flex items-center gap-3">
          <Terminal className="w-5 h-5 text-primary" />
          <h1 className="font-bold text-base tracking-tight">Virtualization</h1>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="p-2 hover:bg-white/5 rounded-lg text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Toggle Menu"
        >
          {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </header>

      {/* Sidebar Backdrop Overlay on Mobile */}
      {isOpen && (
        // biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click close doesn't need keyboard navigation
        // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click close doesn't need keyboard navigation
        <div
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 bg-black/60 z-20 md:hidden transition-opacity duration-200"
        />
      )}

      {/* Sidebar */}
      <aside
        className={clsx(
          "border-r border-border bg-card flex flex-col fixed inset-y-0 left-0 md:relative z-30 transition-[width,transform] duration-200 ease-out",
          isMinimized ? "w-64 md:w-20" : "w-64 md:w-64",
          isOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
        )}
      >
        <div
          className={clsx(
            "p-6 border-b border-border/50 flex items-center justify-between",
            isMinimized
              ? "md:px-4 md:py-6 md:flex-col md:gap-4 md:items-center"
              : "",
          )}
        >
          <div
            className={clsx(
              "flex items-center gap-3",
              isMinimized ? "md:flex-col md:gap-2" : "",
            )}
          >
            <div className="p-2 bg-primary/10 rounded-lg border border-primary/20 flex-shrink-0">
              <Terminal className="w-6 h-6 text-primary" />
            </div>
            <div className={clsx("min-w-0", isMinimized ? "md:hidden" : "")}>
              <h1 className="font-bold text-lg tracking-tight truncate">
                Virtualization
              </h1>
              <p className="text-xs text-muted-foreground font-mono">
                MCP SOTA v1.0
              </p>
            </div>
          </div>
          <div
            className={clsx(
              "flex items-center gap-2",
              isMinimized ? "md:flex-col md:gap-2" : "",
            )}
          >
            {/* Desktop Minimize Button */}
            <button
              type="button"
              onClick={toggle}
              className="hidden md:flex p-2 hover:bg-white/5 rounded-lg text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Toggle light mode (experimental)"
              title={
                light
                  ? "Switch to dark (experimental light mode)"
                  : "Switch to light (experimental, ugly)"
              }
            >
              {light ? (
                <Moon className="w-5 h-5" />
              ) : (
                <Sun className="w-5 h-5" />
              )}
            </button>
            {/* Desktop Minimize Button */}
            <button
              type="button"
              onClick={toggleMinimize}
              className="hidden md:flex p-2 hover:bg-white/5 rounded-lg text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Toggle Sidebar Size"
            >
              {isMinimized ? (
                <ChevronRight className="w-5 h-5" />
              ) : (
                <ChevronLeft className="w-5 h-5" />
              )}
            </button>
            {/* Mobile Close Button */}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="md:hidden p-2 hover:bg-white/5 rounded-lg text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Close Menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-2 overflow-y-auto custom-scrollbar">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setIsOpen(false)}
              className={({ isActive }) =>
                clsx(
                  "flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200 group border border-transparent",
                  isMinimized
                    ? "md:justify-center md:px-0 md:w-12 md:h-12 md:mx-auto"
                    : "",
                  isActive
                    ? "bg-primary/10 text-primary border-primary/20 shadow-sm shadow-primary/5"
                    : "text-muted-foreground hover:bg-white/5 hover:text-foreground hover:border-white/10",
                )
              }
            >
              <item.icon
                className={clsx(
                  "w-5 h-5 transition-colors flex-shrink-0",
                  "group-hover:text-current",
                )}
              />
              <span
                className={clsx("font-medium", isMinimized ? "md:hidden" : "")}
              >
                {item.label}
              </span>
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-border/50 space-y-2">
          {isMinimized && (
            <div className="hidden md:flex flex-col items-center gap-2">
              <div className="flex justify-center p-2 rounded-lg bg-green-500/10 border border-green-500/20 w-10 h-10 mx-auto items-center">
                <div className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse" />
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Déconnexion"
                  className="p-2 rounded-lg text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
          <div
            className={clsx(
              "p-4 rounded-xl bg-gradient-to-br from-indigo-500/10 to-purple-500/10 border border-white/5",
              isMinimized ? "md:hidden" : "",
            )}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                <span className="text-xs font-medium text-green-500">
                  System Online
                </span>
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Déconnexion"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-red-400 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Quitter</span>
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Session authentifiée
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden relative bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-900/20 via-background to-background pt-16 md:pt-0">
        <div className="absolute inset-0 bg-grid-white/[0.02]" />
        <div className="relative p-4 sm:p-6 md:p-8 max-w-7xl mx-auto animate-in fade-in zoom-in-95 duration-500">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
