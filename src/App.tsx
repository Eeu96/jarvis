// App.tsx
import { useState, useEffect, useRef, useCallback, useMemo, FormEvent } from "react";
import { Mic, MicOff, Volume2, VolumeX, MessageCircle, Trash2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { ConversationManager } from "./services/conversationService";
import { speakText, getJarvisResponse, checkServerHealth } from "./services/llmService";
import { matchIntent, getConfirmationMessage, getDisplayMessage } from "./services/intentMatcher";
import { dispatchSimpleAction } from "./actionDispatcher";
import { cn } from "./utils";
import Visualizer from "./components/Visualizer";
import PermissionModal from "./components/PermissionModal";
import ChatPanel from "./components/ChatPanel";

type AppState = "idle" | "listening" | "processing" | "speaking";

interface ChatMessage {
  id: string;
  sender: "user" | "jarvis";
  text: string;
}

const MAX_STORED_MESSAGES = 50;
const MAX_INPUT_LENGTH = 500;
const SASS_LEVEL_KEY = "jarvis_chat_sass_level";
const MAX_TOKENS_KEY = "jarvis_chat_max_tokens";
const HISTORY_KEY = "jarvis_chat_history";
const NOTIF_ASKED_KEY = "jarvis_notif_permission_asked";

/** Safely reads a number from localStorage with fallback */
function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (Number.isNaN(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
  } catch {
    return fallback;
  }
}

/** Safely reads message history from localStorage */
function readStoredHistory(): ChatMessage[] {
  try {
    const saved = localStorage.getItem(HISTORY_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (m): m is ChatMessage =>
        m && typeof m.id === "string" && (m.sender === "user" || m.sender === "jarvis") && typeof m.text === "string"
    );
    return valid.slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

/** Safely writes messages to localStorage */
function writeStoredHistory(messages: ChatMessage[]): void {
  try {
    const trimmed = messages.slice(-MAX_STORED_MESSAGES);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota exceeded or private mode errors
  }
}

export default function App() {
  const [appState, setAppState] = useState<AppState>("idle");
  const [messages, setMessages] = useState<ChatMessage[]>(readStoredHistory);
  const [sassLevel, setSassLevel] = useState(() => readStoredNumber(SASS_LEVEL_KEY, 7, 1, 10));
  const [maxTokens, setMaxTokens] = useState(() => readStoredNumber(MAX_TOKENS_KEY, 60, 30, 150));
  const [isMuted, setIsMuted] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [serverOffline, setServerOffline] = useState(false);

  const conversationRef = useRef<ConversationManager | null>(null);
  const isCommandBusy = useRef(false);
  const idCounter = useRef(0);
  const messagesRef = useRef(messages);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      conversationRef.current?.stop();
    };
  }, []);

  // ---- persistence (capped) ----
  useEffect(() => {
    writeStoredHistory(messages);
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(SASS_LEVEL_KEY, sassLevel.toString());
    } catch { /* ignore */ }
    conversationRef.current?.setSassLevel(sassLevel);
  }, [sassLevel]);

  useEffect(() => {
    try {
      localStorage.setItem(MAX_TOKENS_KEY, maxTokens.toString());
    } catch { /* ignore */ }
    conversationRef.current?.setMaxTokens(maxTokens);
  }, [maxTokens]);

  // Request notification permission once after first user interaction
  useEffect(() => {
    const asked = localStorage.getItem(NOTIF_ASKED_KEY);
    if (asked || !("Notification" in window)) return;

    const handler = () => {
      Notification.requestPermission().catch(() => {});
      try {
        localStorage.setItem(NOTIF_ASKED_KEY, "true");
      } catch { /* ignore */ }
      document.removeEventListener("click", handler);
    };
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, []);

  const generateId = useCallback(() => {
    idCounter.current += 1;
    return `${Date.now()}-${idCounter.current}`;
  }, []);

  // ---- command handling ----
  const addMessage = useCallback((sender: "user" | "jarvis", text: string) => {
    setMessages((prev) => [...prev, { id: generateId(), sender, text }]);
  }, [generateId]);

  const handleTextCommand = useCallback(
    async (text: string): Promise<boolean> => {
      const trimmed = text.trim();
      if (!trimmed || trimmed.length > MAX_INPUT_LENGTH || isCommandBusy.current) return false;

      isCommandBusy.current = true;

      // session mode – delegate to ConversationManager
      if (isSessionActive && conversationRef.current) {
        conversationRef.current.sendText(trimmed, sassLevel);
        isCommandBusy.current = false;
        return true;
      }

      // direct mode (no active session)
      addMessage("user", trimmed);
      setAppState("processing");

      const intent = matchIntent(trimmed);
      if (intent) {
        try {
          const result = await dispatchSimpleAction(intent);
          const displayText = getDisplayMessage(intent, sassLevel, result);
          const speakTextValue = getConfirmationMessage(intent, sassLevel);

          addMessage("jarvis", displayText);

          if (!isMuted) {
            setAppState("speaking");
            await speakText(speakTextValue);
          }
          setAppState("idle");
        } catch (err) {
          console.error("Intent action error:", err);
          const errMsg = sassLevel >= 7 ? "That command crashed. Classic." : "Command failed, boss.";
          addMessage("jarvis", errMsg);
          if (!isMuted) {
            setAppState("speaking");
            await speakText(errMsg);
          }
          setAppState("idle");
        } finally {
          isCommandBusy.current = false;
        }
        return true;
      }

      try {
        const reply = await getJarvisResponse(trimmed, messagesRef.current, sassLevel, maxTokens);
        addMessage("jarvis", reply);

        if (!isMuted) {
          setAppState("speaking");
          await speakText(reply);
        }
        setAppState("idle");
      } catch (err) {
        console.warn("Text command error:", err);
        addMessage("jarvis", "Server unreachable, boss.");
        setAppState("idle");
      } finally {
        isCommandBusy.current = false;
      }
      return true;
    },
    [isMuted, isSessionActive, sassLevel, maxTokens, addMessage]
  );

  // ---- toggle session ----
  const toggleSession = useCallback(async () => {
    if (isSessionActive) {
      setIsSessionActive(false);
      conversationRef.current?.stop();
      conversationRef.current = null;
      setAppState("idle");
      return;
    }

    setServerOffline(false);
    const healthy = await checkServerHealth();
    if (!healthy) {
      setServerOffline(true);
      return;
    }

    try {
      setIsSessionActive(true);
      const session = new ConversationManager(sassLevel, maxTokens);
      session.isMuted = isMuted;
      conversationRef.current = session;

      const saved = localStorage.getItem(HISTORY_KEY);
      if (saved) {
        try {
          const parsed: ChatMessage[] = JSON.parse(saved);
          const valid = parsed.filter(
            (m): m is ChatMessage =>
              m && (m.sender === "user" || m.sender === "jarvis") && typeof m.text === "string"
          );
          session.loadHistory(valid.map((m) => ({ sender: m.sender, text: m.text })));
        } catch {
          // ignore corrupt history
        }
      }

      session.onStateChange = (s) => setAppState(s);
      session.onMessage = (sender, text) => {
        addMessage(sender, text);
      };

      session.onPermissionDenied = () => {
        setShowPermissionModal(true);
        setIsSessionActive(false);
        setAppState("idle");
      };

      await session.start();
    } catch (e) {
      console.warn("Session start failed:", e);
      setShowPermissionModal(true);
      setIsSessionActive(false);
      setAppState("idle");
    }
  }, [isSessionActive, isMuted, sassLevel, maxTokens, addMessage]);

  // ---- form submit ----
  const handleSend = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!textInput.trim()) return;
      const success = await handleTextCommand(textInput);
      if (success) {
        setTextInput("");
      }
    },
    [textInput, handleTextCommand]
  );

  // ---- clear history ----
  const clearHistory = useCallback(() => {
    if (confirm("Clear chat history?")) {
      try {
        localStorage.removeItem(HISTORY_KEY);
      } catch { /* ignore */ }
      setMessages([]);
      if (isSessionActive) {
        conversationRef.current?.stop();
        conversationRef.current = null;
        setIsSessionActive(false);
      }
      setAppState("idle");
    }
  }, [isSessionActive]);

  // ---- mute toggle ----
  const toggleMute = useCallback(() => {
    const newMuted = !isMuted;
    setIsMuted(newMuted);
    if (conversationRef.current) {
      conversationRef.current.setMicMuted(newMuted);
    }
  }, [isMuted]);

  // Memoized header styles to avoid inline object recreation
  const headerStyle = useMemo(() => ({ borderBottom: "1px solid rgba(255,123,0,0.15)" }), []);
  const logoStyle = useMemo(
    () => ({
      background: "linear-gradient(135deg, #FF7B00, #FF5500)",
      boxShadow: "0 0 12px rgba(255,123,0,0.6)",
    }),
    []
  );

  return (
    <div
      className="h-[100dvh] w-screen flex flex-col overflow-hidden"
      style={{
        backgroundColor: "#0A0C10",
        color: "#E4E8EC",
        fontFamily: "'Rajdhani', sans-serif",
      }}
    >
      {showPermissionModal && (
        <PermissionModal onClose={() => setShowPermissionModal(false)} />
      )}

      {serverOffline && (
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="fixed top-14 left-0 right-0 z-50 px-4 py-2 text-center text-sm font-bold"
          style={{
            backgroundColor: "#FF5500",
            color: "#000",
          }}
        >
          LLM server is offline. Start llama.cpp first, then retry.
          <button
            onClick={() => setServerOffline(false)}
            className="ml-3 underline"
          >
            Dismiss
          </button>
        </motion.div>
      )}

      <header
        className="h-14 flex-none flex items-center justify-between px-4 z-40 sticky top-0"
        style={headerStyle}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-5 h-5 flex items-center justify-center font-bold text-xs"
            style={logoStyle}
          >
            J
          </div>
          <span className="text-sm font-bold text-white tracking-[0.3em]">
            JARVIS
          </span>
        </div>

        <div className="flex items-center gap-3">
          {messages.length > 0 && (
            <button
              onClick={clearHistory}
              className={cn(
                "p-2 transition-all",
                "hover:shadow-[0_0_8px_rgba(255,85,0,0.5)]"
              )}
              style={{
                backgroundColor: "rgba(255,255,255,0.03)",
                border: "1px solid rgba(255,123,0,0.2)",
                borderRadius: 0,
              }}
              title="Clear history"
            >
              <Trash2 size={16} style={{ color: "#FF5500" }} />
            </button>
          )}

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1">
              <span className="text-xs font-medium" style={{ color: "#4A5568" }}>
                SASS {sassLevel}
              </span>
              <input
                type="range"
                min={1}
                max={10}
                value={sassLevel}
                onChange={(e) => setSassLevel(parseInt(e.target.value, 10))}
                className="w-16"
                style={{ accentColor: "#FF7B00" }}
                aria-label={`Sass level ${sassLevel}`}
              />
            </div>

            <div className="flex items-center gap-1">
              <span className="text-xs font-medium" style={{ color: "#4A5568" }}>
                MAX TOKENS {maxTokens}
              </span>
              <input
                type="range"
                min={30}
                max={150}
                step={10}
                value={maxTokens}
                onChange={(e) => {
                  const newVal = parseInt(e.target.value, 10);
                  setMaxTokens(newVal);
                }}
                className="w-16"
                style={{ accentColor: "#00E5FF" }}
                aria-label={`Max tokens ${maxTokens}`}
              />
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 relative flex items-center justify-center overflow-hidden">
        <Visualizer state={appState} />
        <AnimatePresence>
          {showChat && (
            <ChatPanel messages={messages} onClose={() => setShowChat(false)} />
          )}
        </AnimatePresence>
      </main>

      <footer
        className="flex-none z-40"
        style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
      >
        <div className="flex items-center justify-center gap-4 py-3">
          <button
            onClick={() => setShowChat((prev) => !prev)}
            className={cn(
              "w-11 h-11 flex items-center justify-center transition-all",
              "hover:shadow-[0_0_12px_rgba(255,123,0,0.4)]"
            )}
            style={{
              border: "1px solid rgba(255,123,0,0.3)",
              backgroundColor: "rgba(255,255,255,0.03)",
              borderRadius: 0,
            }}
            title="Toggle chat"
          >
            <MessageCircle size={20} style={{ color: "#FF7B00" }} />
          </button>

          <button
            onClick={toggleSession}
            className={cn(
              "w-14 h-14 flex items-center justify-center transition-all duration-300",
              isSessionActive
                ? "animate-pulse"
                : "hover:shadow-[0_0_16px_rgba(255,123,0,0.5)]"
            )}
            style={{
              border: isSessionActive ? "none" : "2px solid #FF7B00",
              backgroundColor: isSessionActive ? "#FF5500" : "transparent",
              boxShadow: isSessionActive ? "0 0 24px rgba(255,85,0,0.7)" : "none",
              borderRadius: 0,
            }}
            title={isSessionActive ? "End session" : "Start session"}
          >
            {isSessionActive ? (
              <MicOff size={24} color="#fff" />
            ) : (
              <Mic size={24} color="#FF7B00" />
            )}
          </button>

          <button
            onClick={toggleMute}
            className={cn(
              "w-11 h-11 flex items-center justify-center transition-all",
              "hover:shadow-[0_0_12px_rgba(255,123,0,0.4)]"
            )}
            style={{
              border: "1px solid rgba(255,123,0,0.3)",
              backgroundColor: "rgba(255,255,255,0.03)",
              borderRadius: 0,
            }}
            title={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? (
              <VolumeX size={20} style={{ color: "#4A5568" }} />
            ) : (
              <Volume2 size={20} style={{ color: "#FF7B00" }} />
            )}
          </button>
        </div>

        <AnimatePresence>
          {showChat && (
            <motion.form
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.2 }}
              onSubmit={handleSend}
              className="flex items-center gap-2 px-4 pb-3"
            >
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Type a command..."
                maxLength={MAX_INPUT_LENGTH}
                className="flex-1 outline-none px-3 py-2 text-sm transition-colors"
                style={{
                  backgroundColor: "#0D1117",
                  border: "1px solid rgba(255,123,0,0.3)",
                  color: "#E4E8EC",
                  borderRadius: 0,
                }}
                onFocus={(e) => (e.target.style.borderColor = "#FF7B00")}
                onBlur={(e) => (e.target.style.borderColor = "rgba(255,123,0,0.3)")}
              />
              <button
                type="submit"
                disabled={!textInput.trim()}
                className="px-4 py-2 font-bold text-sm transition-colors disabled:opacity-50"
                style={{
                  backgroundColor: "#FF7B00",
                  color: "#000",
                  borderRadius: 0,
                }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#FF5500")}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#FF7B00")}
              >
                SEND
              </button>
            </motion.form>
          )}
        </AnimatePresence>
      </footer>
    </div>
  );
}
