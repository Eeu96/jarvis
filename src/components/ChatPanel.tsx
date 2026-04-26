import { useRef, useEffect, memo } from "react";
import { motion } from "framer-motion";
import { cn } from "../utils";

interface ChatMessage {
  id: string;
  sender: "user" | "jarvis";
  text: string;
}

interface ChatPanelProps {
  messages: ChatMessage[];
  onClose: () => void;
}

/**
 * Scrollable chat panel with auto-scroll to latest message.
 * Memoized to prevent re-renders when parent state changes unrelated props.
 */
function ChatPanel({ messages, onClose }: ChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Only auto-scroll if user is already near the bottom
    const threshold = 100;
    const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
    if (isNearBottom) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages]);

  return (
    <motion.div
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      exit={{ y: "100%" }}
      transition={{ type: "spring", damping: 25, stiffness: 200 }}
      className="absolute inset-x-0 bottom-0 top-14 z-30 flex flex-col"
      style={{
        backgroundColor: "#0D1117",
        borderTop: "1px solid rgba(255,123,0,0.2)",
      }}
    >
      <div
        className="flex items-center justify-between px-4 py-3 flex-none"
        style={{ borderBottom: "1px solid rgba(255,123,0,0.15)" }}
      >
        <span
          className="text-xs tracking-[0.2em] uppercase font-bold"
          style={{ color: "#4A5568" }}
        >
          Session Log
        </span>
        <button
          onClick={onClose}
          className="text-xs font-bold transition-colors hover:text-[#FF7B00]"
          style={{ color: "#4A5568" }}
        >
          CLOSE
        </button>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-4 space-y-3 flex flex-col"
      >
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={cn(
              "max-w-[85%] md:max-w-[75%]",
              msg.sender === "user" ? "self-end ml-auto" : "self-start mr-auto"
            )}
          >
            {msg.sender === "user" ? (
              <div
                className="px-4 py-2 text-sm leading-relaxed rounded-sm"
                style={{
                  backgroundColor: "rgba(255,123,0,0.12)",
                  border: "1px solid rgba(255,123,0,0.2)",
                  color: "#E4E8EC",
                }}
              >
                {msg.text}
              </div>
            ) : (
              <div
                className="pl-3 py-1 text-sm leading-relaxed"
                style={{
                  borderLeft: "2px solid #00E5FF",
                  color: "#E4E8EC",
                }}
              >
                {msg.text}
              </div>
            )}
          </div>
        ))}
      </div>
    </motion.div>
  );
}

export default memo(ChatPanel);
