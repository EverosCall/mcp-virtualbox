// @ts-expect-error @novnc/novnc does not ship TypeScript declarations
import RFB from "@novnc/novnc";
import {
  ClipboardPaste,
  Download,
  Keyboard,
  Loader2,
  Monitor,
  Play,
  Power,
  Save,
  Terminal,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { API_BASE } from "../api/config";

const US_SCANCODE_KEYSYMS: Record<string, [number, number]> = {
  // Letters where AZERTY differs from QWERTY
  KeyQ: [0x71, 0x51], // q / Q -> AZERTY A
  KeyW: [0x77, 0x57], // w / W -> AZERTY Z
  KeyA: [0x61, 0x41], // a / A -> AZERTY Q
  KeyZ: [0x7a, 0x5a], // z / Z -> AZERTY W
  Semicolon: [0x3b, 0x3a], // ; / : -> AZERTY M
  KeyM: [0x6d, 0x4d], // m / M -> AZERTY , / ?
  // Number row
  Digit1: [0x31, 0x21],
  Digit2: [0x32, 0x40],
  Digit3: [0x33, 0x23],
  Digit4: [0x34, 0x24],
  Digit5: [0x35, 0x25],
  Digit6: [0x36, 0x5e],
  Digit7: [0x37, 0x26],
  Digit8: [0x38, 0x2a],
  Digit9: [0x39, 0x28],
  Digit0: [0x30, 0x29],
  Minus: [0x2d, 0x5f],
  Equal: [0x3d, 0x2b],
  // Punctuation
  BracketLeft: [0x5b, 0x7b],
  BracketRight: [0x5d, 0x7d],
  Quote: [0x27, 0x22],
  Backslash: [0x5c, 0x7c],
  Backquote: [0x60, 0x7e],
  Comma: [0x2c, 0x3c],
  Period: [0x2e, 0x3e],
  Slash: [0x2f, 0x3f],
  IntlBackslash: [0x3c, 0x3e],
};

export default function VmConsole() {
  const { name } = useParams<{ name: string }>();
  const navigate = useNavigate();
  const [vmState, setVmState] = useState<string>("unknown");
  const [osType, setOsType] = useState<string>("");
  const [consoleMode, setConsoleMode] = useState<"auto" | "ssh" | "vnc">(
    "auto",
  );
  const [sshAvailable, setSshAvailable] = useState<boolean>(false);
  const [sshInfo, setSshInfo] = useState<{
    host?: string;
    port?: number;
    user?: string;
  }>({});
  const [sshOutput, setSshOutput] = useState<string>("");
  const [sshConnected, setSshConnected] = useState<boolean>(false);
  const sshWsRef = useRef<WebSocket | null>(null);
  const sshTermRef = useRef<HTMLPreElement>(null);
  const [vrde, setVrde] = useState<boolean | null>(null);
  const [vrdePort, setVrdePort] = useState(3389);
  const [vncPassword, setVncPassword] = useState("");
  const [needsVncPassword, setNeedsVncPassword] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [needsRestartForVrde, setNeedsRestartForVrde] = useState(false);
  const [vncConnected, setVncConnected] = useState(false);
  const [novncLoaded] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showClipboard, setShowClipboard] = useState(false);
  const [clipText, setClipText] = useState("");
  const [keyboardLayout, setKeyboardLayout] = useState<"azerty" | "qwerty">(
    () =>
      localStorage.getItem("vm-console-kbd") === "qwerty" ? "qwerty" : "azerty",
  );
  const keyboardLayoutRef = useRef<"azerty" | "qwerty">(keyboardLayout);
  useEffect(() => {
    keyboardLayoutRef.current = keyboardLayout;
  }, [keyboardLayout]);
  const shiftHeldRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const rfbRef = useRef<any>(null);

  const fetchVmInfo = useCallback(async () => {
    if (!name) return;
    try {
      const res = await fetch(`${API_BASE}/api/v1/vms`);
      if (res.ok) {
        const data = await res.json();
        const all: any[] = data.vms || [];
        const vm = all.find((v: any) => v.name === name);
        if (vm) {
          setVmState(vm.state);
          setOsType(vm.os_type || "");
        }
      }
    } catch {
      /* ignore */
    }
  }, [name]);

  const fetchVrde = useCallback(async () => {
    if (!name) return;
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/vms/${encodeURIComponent(name)}/vrde`,
      );
      if (res.ok) {
        const data = await res.json();
        setVrde(data.vrde);
        setVrdePort(data.port);
        if (data.vnc_password) setVncPassword(data.vnc_password);
      }
    } catch {
      /* ignore */
    }
  }, [name]);

  useEffect(() => {
    fetchVmInfo();
    fetchVrde();
  }, [fetchVmInfo, fetchVrde]);

  // noVNC is bundled locally via @novnc/novnc

  const disconnectRfb = useCallback(() => {
    if (rfbRef.current) {
      try {
        rfbRef.current.disconnect();
      } catch {
        /* ignore */
      }
      rfbRef.current = null;
    }
    setVncConnected(false);
  }, []);

  const connectRfb = useCallback(() => {
    if (!name || !novncLoaded || !containerRef.current) return;
    disconnectRfb();

    const wsBase = API_BASE
      ? API_BASE.replace(/^http/, "ws")
      : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;
    const wsUrl = `${wsBase}/api/v1/vms/${encodeURIComponent(name)}/vnc`;

    try {
      const rfb = new RFB(containerRef.current, wsUrl, {
        credentials: { password: vncPassword },
      });
      rfb.scaleViewport = true;
      rfb.resizeSession = true;

      // Map physical AZERTY keys to US-QWERTY keysyms expected by VBoxVNC
      if (rfb._keyboard) {
        const origOnKey = rfb._keyboard.onkeyevent;
        rfb._keyboard.onkeyevent = (
          keysym: number,
          code: string,
          down: boolean,
          numlock: boolean | null,
          capslock: boolean | null,
        ) => {
          if (code === "ShiftLeft" || code === "ShiftRight") {
            shiftHeldRef.current = down;
          }
          let mappedKeysym = keysym;
          if (
            keyboardLayoutRef.current === "azerty" &&
            code &&
            US_SCANCODE_KEYSYMS[code]
          ) {
            const [unshifted, shifted] = US_SCANCODE_KEYSYMS[code];
            const isUpper =
              shiftHeldRef.current !==
              Boolean(capslock && code.startsWith("Key"));
            mappedKeysym = isUpper ? shifted : unshifted;
          }
          origOnKey(mappedKeysym, code, down, numlock, capslock);
        };
      }

      rfb.addEventListener("connect", () => {
        setVncConnected(true);
        setNeedsVncPassword(false);
        setError(null);
        setTimeout(() => rfb.focus?.(), 50);
      });

      rfb.addEventListener("disconnect", (e: any) => {
        setVncConnected(false);
        setError(e?.detail?.reason ? `Disconnected: ${e.detail.reason}` : null);
      });

      rfb.addEventListener("credentialsrequired", () => {
        setNeedsVncPassword(true);
        setError("Mot de passe VNC requis");
      });

      rfb.addEventListener("clipboard", (e: any) => {
        const text = e?.detail?.text;
        if (text && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(text).catch(() => {});
        }
      });

      rfbRef.current = rfb;
    } catch (e: any) {
      setError(`VNC connection error: ${e.message}`);
    }
  }, [name, novncLoaded, vncPassword, disconnectRfb]);

  const isLinuxVm =
    Boolean(osType) && !osType.toLowerCase().includes("windows");
  const activeMode: "ssh" | "vnc" =
    consoleMode === "ssh"
      ? "ssh"
      : consoleMode === "vnc"
        ? "vnc"
        : isLinuxVm && sshAvailable
          ? "ssh"
          : "vnc";

  useEffect(() => {
    if (!name) return;
    fetch(`${API_BASE}/api/v1/vms/${encodeURIComponent(name)}/ssh-check`)
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((d) => {
        setSshAvailable(Boolean(d.available));
        if (d.host) setSshInfo({ host: d.host, port: d.port, user: d.user });
      })
      .catch(() => setSshAvailable(false));
  }, [name]);

  useEffect(() => {
    if (activeMode !== "ssh" || !name || !sshAvailable) {
      if (sshWsRef.current) {
        sshWsRef.current.close();
        sshWsRef.current = null;
      }
      setSshConnected(false);
      return;
    }
    const wsBase = API_BASE
      ? API_BASE.replace(/^http/, "ws")
      : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;
    const ws = new WebSocket(
      `${wsBase}/api/v1/vms/${encodeURIComponent(name)}/ssh`,
    );
    ws.onopen = () => {
      setSshConnected(true);
      setError(null);
      setSshOutput("");
      sshTermRef.current?.focus();
    };
    ws.onmessage = (ev) => {
      setSshOutput((prev) => (prev + ev.data).slice(-32000));
      if (sshTermRef.current) {
        sshTermRef.current.scrollTop = sshTermRef.current.scrollHeight;
      }
    };
    ws.onclose = () => {
      setSshConnected(false);
    };
    ws.onerror = () => {
      setSshConnected(false);
      setConsoleMode("vnc");
    };
    sshWsRef.current = ws;
    return () => {
      ws.close();
      sshWsRef.current = null;
    };
  }, [activeMode, name, sshAvailable]);

  useEffect(() => {
    if (activeMode === "vnc" && novncLoaded && vrde) connectRfb();
    return () => disconnectRfb();
  }, [activeMode, novncLoaded, vrde, connectRfb, disconnectRfb]);

  // Prevent Backspace from triggering browser Back navigation while in console
  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Backspace" && activeMode === "vnc") {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [activeMode]);

  const enableVrde = async () => {
    if (!name) return;
    setEnabling(true);
    setError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/vms/${encodeURIComponent(name)}/vrde`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: true }),
        },
      );
      if (res.ok) {
        const data = await res.json();
        setVrdePort(data.port);
        setNeedsRestartForVrde(false);
        // Brief pause so VBoxVNC binds the TCP port before noVNC connects
        setTimeout(() => setVrde(true), 600);
      } else {
        const err = await res.json().catch(() => ({}));
        if (res.status === 409) {
          setNeedsRestartForVrde(true);
        }
        setError(
          err.detail || `Failed to enable Remote Desktop (${res.status})`,
        );
      }
    } catch (e: any) {
      setError(e?.message || "Failed to enable Remote Desktop");
    }
    setEnabling(false);
  };

  const restartWithVrde = async () => {
    if (!name) return;
    setEnabling(true);
    setError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/vms/${encodeURIComponent(name)}/restart-with-vrde`,
        { method: "POST" },
      );
      if (res.ok) {
        const data = await res.json();
        setVrdePort(data.port);
        setNeedsRestartForVrde(false);
        setVmState("running");
        setTimeout(() => setVrde(true), 1200);
      } else {
        const err = await res.json().catch(() => ({}));
        setError(err.detail || `Redémarrage échoué (${res.status})`);
      }
    } catch (e: any) {
      setError(e?.message || "Redémarrage échoué");
    }
    setEnabling(false);
  };

  const sendClipboardToVm = (typeAsKeys: boolean) => {
    const rfb = rfbRef.current;
    if (!rfb || !clipText) return;
    if (!typeAsKeys) {
      rfb.clipboardPasteFrom(clipText);
    } else {
      for (const ch of clipText) {
        if (ch === "\n") {
          rfb.sendKey(0xff0d, "Enter", true);
          rfb.sendKey(0xff0d, "Enter", false);
        } else {
          const code = ch.charCodeAt(0);
          rfb.sendKey(code, null, true);
          rfb.sendKey(code, null, false);
        }
      }
    }
    setShowClipboard(false);
    setClipText("");
  };

  const isRunning = vmState === "running";
  const vmAction = async (action: string) => {
    if (!name) return;
    await fetch(
      `${API_BASE}/api/v1/vms/${encodeURIComponent(name)}/${action}`,
      { method: "POST" },
    );
    setTimeout(fetchVmInfo, 1500);
  };

  return (
    <div className="h-dvh w-full flex flex-col bg-black text-white overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-6 py-3 border-b border-white/10 bg-black/80 backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-2 sm:gap-4 min-w-0">
          <button
            onClick={() => navigate(-1)}
            className="text-sm text-white/60 hover:text-white transition-colors"
          >
            &larr; Back
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <Monitor className="w-5 h-5 text-blue-400 shrink-0" />
            <h2 className="font-bold text-base sm:text-lg truncate">{name}</h2>
          </div>

          <span
            className={`text-xs px-2 py-0.5 rounded-full border font-medium ${
              isRunning
                ? "text-green-400 border-green-500/30 bg-green-500/20"
                : "text-white/40 border-white/10 bg-white/5"
            }`}
          >
            {vmState}
          </span>
          {vrde !== null && (
            <span
              className={`text-xs flex items-center gap-1 ${vrde ? "text-green-400" : "text-white/40"}`}
            >
              {vrde ? (
                <Wifi className="w-3 h-3" />
              ) : (
                <WifiOff className="w-3 h-3" />
              )}
              VNC:{vrdePort}
            </span>
          )}
          {vncConnected && (
            <span className="text-xs text-green-400">VNC connected</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sshAvailable && (
            <button
              type="button"
              onClick={() =>
                setConsoleMode(activeMode === "ssh" ? "vnc" : "ssh")
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 transition-colors font-medium"
              title="Basculer entre SSH et VNC"
            >
              <Terminal className="w-3.5 h-3.5" />{" "}
              {activeMode === "ssh"
                ? "Mode: SSH (voir VNC)"
                : "Mode: VNC (passer SSH)"}
            </button>
          )}
          {!vrde && isRunning && (
            <button
              onClick={needsRestartForVrde ? restartWithVrde : enableVrde}
              disabled={enabling}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors font-medium ${
                needsRestartForVrde
                  ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                  : "bg-blue-500/20 text-blue-400 hover:bg-blue-500/30"
              }`}
            >
              {enabling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wifi className="w-3.5 h-3.5" />
              )}
              {needsRestartForVrde
                ? "Redémarrer avec console VNC"
                : "Enable Remote Desktop"}
            </button>
          )}
          {vncConnected && (
            <>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const txt = await navigator.clipboard.readText();
                    setClipText(txt);
                  } catch {
                    /* ignore */
                  }
                  setShowClipboard((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors font-medium"
                title="Copier / Coller vers la VM"
              >
                <ClipboardPaste className="w-3.5 h-3.5" /> Coller
              </button>
              <button
                type="button"
                onClick={() => {
                  const next =
                    keyboardLayout === "azerty" ? "qwerty" : "azerty";
                  setKeyboardLayout(next);
                  localStorage.setItem("vm-console-kbd", next);
                  rfbRef.current?.focus?.();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors font-medium"
                title="Basculer le mappage clavier (AZERTY pour Windows/Debian FR, QWERTY pour Zeroshell)"
              >
                <Keyboard className="w-3.5 h-3.5" />{" "}
                {keyboardLayout === "azerty"
                  ? "Clavier: AZERTY"
                  : "Clavier: QWERTY"}
              </button>
              <button
                type="button"
                onClick={() => rfbRef.current?.sendCtrlAltDel?.()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors font-medium"
                title="Envoyer Ctrl+Alt+Del"
              >
                <Keyboard className="w-3.5 h-3.5" /> Ctrl+Alt+Del
              </button>
            </>
          )}
          {vrde && (
            <a
              href={`${API_BASE}/api/v1/vms/${encodeURIComponent(name!)}/rdp`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors font-medium"
            >
              <Download className="w-3.5 h-3.5" /> RDP File
            </a>
          )}
          {isRunning ? (
            <>
              <button
                onClick={() => vmAction("savestate")}
                title="Sauvegarder l'état (savestate)"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 transition-colors font-medium"
              >
                <Save className="w-3.5 h-3.5" /> Save
              </button>
              <button
                onClick={() => vmAction("stop")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors font-medium"
              >
                <Power className="w-3.5 h-3.5" /> Stop
              </button>
            </>
          ) : (
            <button
              onClick={() => vmAction("start")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-colors font-medium"
            >
              <Play className="w-3.5 h-3.5" /> Start
            </button>
          )}
        </div>
      </div>

      {showClipboard && (
        <div className="px-6 py-3 border-b border-white/10 bg-zinc-900 flex items-center gap-2">
          <textarea
            value={clipText}
            onChange={(e) => setClipText(e.target.value)}
            placeholder="Colle ici le texte ou la commande à envoyer dans la VM..."
            rows={2}
            className="flex-1 bg-black/60 border border-white/20 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-blue-400"
          />
          <button
            type="button"
            onClick={() => sendClipboardToVm(false)}
            className="px-3 py-1.5 text-xs rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
          >
            Presse-papiers
          </button>
          <button
            type="button"
            onClick={() => sendClipboardToVm(true)}
            className="px-3 py-1.5 text-xs rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
            title="Frappe caractère par caractère (utile en console Linux/IPFire)"
          >
            Frapper texte
          </button>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="px-4 py-2 bg-red-900/40 text-red-300 text-sm border-b border-red-900/50 flex items-center justify-between gap-3">
          <span>{error}</span>
          {needsVncPassword && (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                rfbRef.current?.sendCredentials?.({ password: vncPassword });
              }}
            >
              <input
                type="password"
                value={vncPassword}
                onChange={(e) => setVncPassword(e.target.value)}
                placeholder="Mot de passe VNC"
                className="px-2 py-1 text-xs rounded bg-black/60 border border-white/20 text-white"
              />
              <button
                type="submit"
                className="px-3 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white font-medium"
              >
                Connecter
              </button>
            </form>
          )}
        </div>
      )}

      {/* Screen */}
      <div className="flex-1 relative overflow-hidden flex items-center justify-center bg-black">
        {!isRunning ? (
          <div className="flex flex-col items-center justify-center text-white/40">
            <Monitor className="w-20 h-20 mb-4" />
            <p className="text-xl font-medium">VM is not running</p>
            <p className="text-sm mt-2">
              Click <strong className="text-white/60">Start</strong> to boot.
            </p>
          </div>
        ) : activeMode === "ssh" ? (
          <div className="w-full h-full flex flex-col bg-zinc-950 p-3">
            <div className="text-xs text-emerald-400 mb-2 flex items-center justify-between">
              <span>
                SSH {sshConnected ? "connecté" : "connexion..."} —{" "}
                {sshInfo.user}@{sshInfo.host}:{sshInfo.port || 22}
              </span>
              <span className="text-white/40">
                Cliquez dans le terminal pour taper (Ctrl+V pour coller)
              </span>
            </div>
            <pre
              ref={sshTermRef}
              tabIndex={0}
              onKeyDown={(e) => {
                const ws = sshWsRef.current;
                if (!ws || ws.readyState !== WebSocket.OPEN) return;
                if (e.ctrlKey && e.key.toLowerCase() === "v") return;
                if (e.ctrlKey && e.key.toLowerCase() === "c") {
                  const sel = window.getSelection()?.toString();
                  if (sel) return;
                  e.preventDefault();
                  ws.send("\x03");
                  return;
                }
                e.preventDefault();
                if (e.key === "Enter") ws.send("\r");
                else if (e.key === "Backspace") ws.send("\x7f");
                else if (e.key === "Tab") ws.send("\t");
                else if (e.key === "Escape") ws.send("\x1b");
                else if (e.key === "ArrowUp") ws.send("\x1b[A");
                else if (e.key === "ArrowDown") ws.send("\x1b[B");
                else if (e.key === "ArrowRight") ws.send("\x1b[C");
                else if (e.key === "ArrowLeft") ws.send("\x1b[D");
                else if (e.key.length === 1) ws.send(e.key);
              }}
              onPaste={(e) => {
                const ws = sshWsRef.current;
                if (!ws || ws.readyState !== WebSocket.OPEN) return;
                e.preventDefault();
                const text = e.clipboardData.getData("text");
                if (text) ws.send(text);
              }}
              className="flex-1 overflow-auto font-mono text-xs text-zinc-100 bg-black p-4 rounded-lg border border-white/10 focus:outline-none focus:border-emerald-500/50 whitespace-pre-wrap"
            >
              {sshOutput || "Connexion SSH en cours..."}
            </pre>
          </div>
        ) : !vncConnected ? (
          <div className="flex flex-col items-center justify-center text-white/40 z-10 px-4 text-center">
            <Monitor className="w-16 h-16 mb-4" />
            <p className="text-lg">Connecting to VM...</p>
            <p className="text-sm mt-2 text-white/40">
              {!vrde
                ? "Enable Remote Desktop above"
                : "Establishing VNC session via noVNC"}
            </p>
            {vrde && (
              <button
                type="button"
                onClick={connectRfb}
                className="mt-4 px-3 py-1.5 text-xs rounded-lg bg-blue-500/20 text-blue-300 hover:bg-blue-500/30 transition-colors font-medium"
              >
                Reconnect VNC
              </button>
            )}
          </div>
        ) : null}
        <div
          ref={containerRef}
          onClick={() => rfbRef.current?.focus?.()}
          className={`absolute inset-0 w-full h-full ${vncConnected ? "opacity-100" : "opacity-0 pointer-events-none"}`}
        />
      </div>
    </div>
  );
}
