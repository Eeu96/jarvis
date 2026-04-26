import { memo } from "react";
import { motion } from "framer-motion";
import { MicOff } from "lucide-react";

interface PermissionModalProps {
  onClose: () => void;
}

/**
 * Modal displayed when microphone permission is denied.
 * Provides instructions for re-enabling access.
 */
function PermissionModal({ onClose }: PermissionModalProps) {
  const handleReload = (): void => {
    window.location.reload();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-md p-8 shadow-2xl flex flex-col items-center text-center relative overflow-hidden"
        style={{
          backgroundColor: "#0D1117",
          border: "1px solid rgba(255,123,0,0.3)",
          borderRadius: 0,
        }}
      >
        <div
          className="absolute top-0 left-0 w-full h-1"
          style={{ background: "linear-gradient(90deg, #FF7B00, #FF5500)" }}
        />

        <div
          className="w-16 h-16 flex items-center justify-center mb-6"
          style={{ backgroundColor: "rgba(255,85,0,0.2)" }}
        >
          <MicOff size={32} style={{ color: "#FF5500" }} />
        </div>

        <h2
          className="text-2xl font-bold mb-3"
          style={{ fontFamily: "'Rajdhani', sans-serif", color: "#E4E8EC" }}
        >
          Microphone Blocked
        </h2>

        <p className="text-sm mb-6 leading-relaxed" style={{ color: "#E4E8EC" }}>
          Jarvis cannot hear you until microphone access is allowed.
        </p>

        <div
          className="text-left w-full mb-8 p-4"
          style={{
            backgroundColor: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <p className="text-sm font-medium mb-2" style={{ color: "#E4E8EC" }}>
            How to fix this:
          </p>
          <ol
            className="text-xs list-decimal pl-4 space-y-2"
            style={{ color: "rgba(228,232,236,0.6)" }}
          >
            <li>
              Click the <strong>lock icon</strong> or <strong>tune icon</strong> next to the URL bar.
            </li>
            <li>
              Find <strong>Microphone</strong> and change it to <strong>Allow</strong>.
            </li>
            <li>Refresh this page.</li>
          </ol>
        </div>

        <div className="flex flex-col w-full gap-3">
          <button
            onClick={handleReload}
            className="w-full py-3 px-4 font-bold transition-colors"
            style={{
              backgroundColor: "#FF7B00",
              color: "#000",
              borderRadius: 0,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#FF5500")}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#FF7B00")}
          >
            I've allowed it, Refresh Page
          </button>
          <button
            onClick={onClose}
            className="w-full py-3 px-4 font-bold transition-colors"
            style={{
              backgroundColor: "rgba(255,255,255,0.05)",
              color: "rgba(228,232,236,0.7)",
              borderRadius: 0,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.1)")}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.05)")}
          >
            Close
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export default memo(PermissionModal);
