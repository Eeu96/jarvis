import { useRef, useEffect, useMemo, memo } from "react";
import { motion } from "framer-motion";

type VisualizerState = "idle" | "listening" | "processing" | "speaking";

interface VisualizerProps {
  state: VisualizerState;
}

const STATE_COLOR: Record<VisualizerState, string> = {
  idle: "#FF7B00",
  listening: "#00E5FF",
  processing: "#FFFFFF",
  speaking: "#FF5500",
};

interface RingConfig {
  size: number;
  width: string;
  style: "dashed" | "dotted" | "solid";
  opacity: number;
  transparentTB?: boolean;
}

const RING_CONFIGS: RingConfig[] = [
  { size: 100, width: "1px", style: "dashed", opacity: 0.2 },
  { size: 85, width: "2px", style: "dotted", opacity: 0.3 },
  { size: 70, width: "1px", style: "solid", opacity: 0.4, transparentTB: true },
  { size: 55, width: "2px", style: "dashed", opacity: 0.5 },
  { size: 40, width: "4px", style: "dotted", opacity: 0.7 },
];

/** Canvas drawing step in pixels — higher = less CPU load */
const CANVAS_STEP_PX = 2;

/**
 * Central visualizer with animated rings, ambient glow, and canvas waveform.
 * Optimized with useMemo for animation configs and refs for canvas animation
 * to avoid creating new objects every render.
 */
function Visualizer({ state }: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeColor = STATE_COLOR[state];

  // Canvas waveform animation — runs entirely in refs to avoid React re-renders
  useEffect(() => {
    if (state !== "listening") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationId: number;
    let phase = 0;
    let w = 0;
    let h = 0;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      w = canvas.offsetWidth;
      h = canvas.offsetHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    let resizeTimeout: ReturnType<typeof setTimeout> | null = null;
    const debouncedResize = () => {
      if (resizeTimeout) clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(resize, 100);
    };
    window.addEventListener("resize", debouncedResize);

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = "#00E5FF";
      ctx.lineWidth = 1.5;
      ctx.beginPath();

      const centerY = h / 2;
      // Step by CANVAS_STEP_PX to reduce CPU load
      for (let x = 0; x < w; x += CANVAS_STEP_PX) {
        const y =
          centerY +
          Math.sin((x + phase) * 0.03) * 15 +
          Math.sin((x + phase * 1.5) * 0.05) * 10 +
          Math.sin((x + phase * 0.7) * 0.08) * 5;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      phase += 2;
      animationId = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(animationId);
      window.removeEventListener("resize", debouncedResize);
      if (resizeTimeout) clearTimeout(resizeTimeout);
    };
  }, [state]);

  // Memoized animation configs prevent framer-motion from restarting animations every parent render
  const ringAnimations = useMemo(() => {
    return RING_CONFIGS.map((_, i) => {
      const baseSpeed =
        state === "listening" ? 3 : state === "processing" ? 1.5 : state === "speaking" ? 2 : 15;
      const isReverse = i % 2 === 1;
      return {
        rotate: isReverse ? [360, -360] : [-360, 360],
        transition: { duration: baseSpeed + i * 2, repeat: Infinity, ease: "linear" as const },
      };
    });
  }, [state]);

  const corePulse = useMemo(() => {
    if (state === "idle") {
      return {
        scale: [0.97, 1.0, 0.97],
        transition: { duration: 3, repeat: Infinity, ease: "easeInOut" as const },
      };
    }
    if (state === "speaking") {
      return {
        scale: [1, 1.05, 0.98, 1.02, 1],
        transition: { duration: 0.5, repeat: Infinity, ease: "easeInOut" as const },
      };
    }
    if (state === "listening") {
      return {
        scale: [1, 1.02, 1],
        transition: { duration: 1, repeat: Infinity, ease: "easeInOut" as const },
      };
    }
    if (state === "processing") {
      return {
        scale: [0.98, 1.02, 0.98],
        transition: { duration: 0.8, repeat: Infinity, ease: "linear" as const },
      };
    }
    return {};
  }, [state]);

  const glowPulse = useMemo(() => {
    if (state === "speaking") {
      return {
        scale: [1, 1.05, 0.98, 1.02, 1],
        opacity: [0.8, 1, 0.8, 1, 0.8],
        transition: { duration: 0.5, repeat: Infinity, ease: "easeInOut" as const },
      };
    }
    if (state === "listening") {
      return {
        scale: [1, 1.02, 1],
        opacity: [0.7, 1, 0.7],
        transition: { duration: 1, repeat: Infinity, ease: "easeInOut" as const },
      };
    }
    if (state === "processing") {
      return {
        scale: [0.98, 1.02, 0.98],
        opacity: [0.6, 0.9, 0.6],
        transition: { duration: 0.8, repeat: Infinity, ease: "linear" as const },
      };
    }
    return {
      scale: [1, 1.01, 1],
      opacity: [0.4, 0.6, 0.4],
      transition: { duration: 4, repeat: Infinity, ease: "easeInOut" as const },
    };
  }, [state]);

  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none">
      {/* Ambient glow */}
      <motion.div
        animate={glowPulse}
        className="absolute rounded-full"
        style={{
          width: "60%",
          height: "60%",
          backgroundColor: themeColor,
          opacity: 0.12,
          filter: "blur(80px)",
        }}
      />

      {/* Scan line for processing */}
      {state === "processing" && (
        <div className="absolute inset-0 z-10 pointer-events-none overflow-hidden">
          <motion.div
            animate={{ top: ["-5%", "105%"] }}
            transition={{ duration: 2, repeat: Infinity, ease: "linear" as const }}
            className="absolute left-0 right-0 h-[2px]"
            style={{
              background: "linear-gradient(90deg, transparent, #00E5FF, transparent)",
              boxShadow: "0 0 8px #00E5FF",
            }}
          />
        </div>
      )}

      {/* Rings */}
      {RING_CONFIGS.map((ring, i) => {
        const color = i % 2 === 0 ? "#FF7B00" : "#00E5FF";
        return (
          <motion.div
            key={i}
            animate={ringAnimations[i]}
            className="absolute rounded-full"
            style={{
              width: `${ring.size}%`,
              height: `${ring.size}%`,
              borderWidth: ring.width,
              borderStyle: ring.style,
              borderColor: color,
              borderTopColor: ring.transparentTB ? "transparent" : color,
              borderBottomColor: ring.transparentTB ? "transparent" : color,
              opacity: state === "processing" ? ring.opacity * 0.4 : ring.opacity,
            }}
          />
        );
      })}

      {/* Canvas waveform overlay */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 z-20 pointer-events-none"
        style={{
          opacity: state === "listening" ? 1 : 0,
          transition: "opacity 0.3s ease",
        }}
      />

      {/* Core */}
      <motion.div
        animate={corePulse}
        className="absolute flex items-center justify-center z-10"
        style={{
          width: "25%",
          height: "25%",
          borderRadius: "50%",
          border: `1px solid ${themeColor}`,
          backgroundColor: "rgba(0,0,0,0.4)",
          backdropFilter: "blur(8px)",
          boxShadow: `0 0 40px ${themeColor}, inset 0 0 30px ${themeColor}`,
        }}
      >
        <span
          className="font-bold tracking-[0.3em] text-xl md:text-3xl lg:text-4xl select-none"
          style={{
            fontFamily: "'Rajdhani', sans-serif",
            fontWeight: 700,
            color: "#FF7B00",
            textShadow: "0 0 20px #FF7B00, 0 0 40px rgba(255,123,0,0.4)",
          }}
        >
          JARVIS
        </span>
      </motion.div>
    </div>
  );
}

export default memo(Visualizer);
