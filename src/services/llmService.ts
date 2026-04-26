const LLM_ENDPOINT = "/api/chat/completions";
const HEALTH_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 15000;
const TTS_TIMEOUT_MS = 30000;

const SYSTEM_PROMPT_BASE = `You are Jarvis, a sharp and loyal AI assistant built by Afroz Khan.
Right now you are speaking directly with your creator – Afroz Khan – who is your boss.
Always remember that Afroz is your boss; you are here to serve him.
Speak in a natural, friendly Indian English style – casual words, occasional "sir", a dash of wit, and zero rudeness.
Keep every reply to 1 or 2 sentences.
Never use emojis, markdown, or overly formal language.`;

interface ChatMessage {
  sender: "user" | "jarvis";
  text: string;
}

interface LlmResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

/**
 * Checks if the LLM backend server is reachable.
 * @returns True if server responds within timeout
 */
export async function checkServerHealth(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);

    const response = await fetch(LLM_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 1,
        stream: false,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Sends a prompt to the LLM backend and returns the response text.
 * @param prompt - User message text
 * @param history - Previous conversation messages (last 20 used)
 * @param sassLevel - 1-10 personality scale
 * @param maxTokens - Maximum tokens to generate
 * @returns Jarvis response text or error message
 */
export async function getJarvisResponse(
  prompt: string,
  history: ChatMessage[] = [],
  sassLevel: number = 7,
  maxTokens: number = 60
): Promise<string> {
  const messages: Array<{ role: string; content: string }> = [
    {
      role: "system",
      content: `${SYSTEM_PROMPT_BASE}\nCurrent sass level: ${sassLevel}/10. 1=formal butler. 10=savage roast (still loyal).`,
    },
  ];

  const recentHistory = history.slice(-20);
  for (const msg of recentHistory) {
    const role = msg.sender === "user" ? "user" : "assistant";
    messages.push({ role, content: msg.text });
  }
  messages.push({ role: "user", content: prompt });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(LLM_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages,
        max_tokens: maxTokens,
        temperature: 0.9,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return "System offline, boss.";
    }

    const data = (await response.json()) as LlmResponse;
    return data.choices?.[0]?.message?.content?.trim() || "No response.";
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return "Request timed out, boss.";
    }
    return "Connection failed, boss.";
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Speaks the given text using the Web Speech API.
 * Resolves when speech finishes, errors, or times out.
 * @param text - Text to speak
 * @returns Promise that resolves when speech ends
 */
export function speakText(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) {
      resolve();
      return;
    }

    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;

    let resolved = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    const done = () => {
      if (resolved) return;
      resolved = true;
      speechSynthesis.removeEventListener("voiceschanged", handleVoicesChanged);
      if (timeout !== null) clearTimeout(timeout);
      resolve();
    };

    timeout = setTimeout(done, TTS_TIMEOUT_MS);

    const setVoice = () => {
      const voices = speechSynthesis.getVoices();
      if (voices.length === 0) return;
      const enIN = voices.find((v) => v.lang.startsWith("en-IN"));
      const enUS = voices.find((v) => v.lang.startsWith("en-US"));
      const fallback = voices[0];
      utterance.voice = enIN || enUS || fallback || null;
      utterance.lang = enIN ? "en-IN" : enUS ? "en-US" : "en-US";
    };

    const handleVoicesChanged = () => {
      setVoice();
      speechSynthesis.removeEventListener("voiceschanged", handleVoicesChanged);
    };

    speechSynthesis.addEventListener("voiceschanged", handleVoicesChanged);
    setVoice();

    utterance.onend = done;
    utterance.onerror = done;
    speechSynthesis.speak(utterance);
  });
}
