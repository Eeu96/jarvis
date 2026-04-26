// conversationService.ts
import { speakText, getJarvisResponse } from "./llmService";
import { matchIntent, getConfirmationMessage, getDisplayMessage } from "./intentMatcher";
import { dispatchSimpleAction } from "../actionDispatcher";

type AppState = "idle" | "listening" | "processing" | "speaking";

interface ChatMessage {
  sender: "user" | "jarvis";
  text: string;
}

/** Maximum messages retained in conversation history */
const MAX_HISTORY = 30;

/** Maximum retries for speech recognition before giving up */
const MAX_RETRIES = 3;

/** Delay before resuming listening after stopping */
const RESUME_DELAY_MS = 300;

export class ConversationManager {
  private recognition: SpeechRecognition | null = null;
  private isActive = false;
  public isMuted = false;
  public onStateChange: (state: AppState) => void = () => {};
  public onMessage: (sender: "user" | "jarvis", text: string) => void = () => {};
  public onPermissionDenied?: () => void;

  private history: ChatMessage[] = [];
  private ttsQueue: string[] = [];
  private ttsPromise: Promise<void> | null = null;
  private sassLevel: number;
  private maxTokens: number;

  private processing = false;
  private abortController: AbortController | null = null;

  private recognitionRetries = 0;
  private resumeTimeoutId: ReturnType<typeof setTimeout> | null = null;

  /** Generation counter prevents stale TTS from resetting state after stop() */
  private generation = 0;

  /** Tracks whether the manager has been disposed */
  private closed = false;

  constructor(sassLevel: number = 7, maxTokens: number = 60) {
    this.sassLevel = sassLevel;
    this.maxTokens = maxTokens;
  }

  public loadHistory(messages: ChatMessage[]): void {
    this.history = messages.slice(-MAX_HISTORY);
  }

  public setMaxTokens(tokens: number): void {
    this.maxTokens = tokens;
  }

  public setSassLevel(level: number): void {
    this.sassLevel = level;
  }

  public async start(): Promise<void> {
    this.isActive = true;
    this.recognitionRetries = 0;
    this.startListening();
  }

  public stop(): void {
    this.closed = true;
    this.isActive = false;
    this.processing = false;
    this.generation++;
    this.abortController?.abort();
    this.abortController = null;
    this.stopRecognition();
    this.clearResumeTimeout();
    window.speechSynthesis?.cancel();
    this.ttsQueue = [];
    // App.tsx handles its own idle state transition
  }

  public setMicMuted(muted: boolean): void {
    this.isMuted = muted;
    if (muted) {
      this.stopRecognition();
    } else if (this.isActive && !this.processing && this.ttsQueue.length === 0) {
      this.resumeListening();
    }
  }

  public sendText(text: string, sassLevel?: number): void {
    if (sassLevel !== undefined) this.sassLevel = sassLevel;
    if (!this.isActive) return;
    this.handleUserInput(text);
  }

  // ---------- Recognition helpers ----------

  private stopRecognition(): void {
    try {
      if (this.recognition) {
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      }
    } catch {
      // Ignore abort errors
    }
    this.recognition = null;
  }

  private clearResumeTimeout(): void {
    if (this.resumeTimeoutId !== null) {
      clearTimeout(this.resumeTimeoutId);
      this.resumeTimeoutId = null;
    }
  }

  private resumeListening(): void {
    if (!this.isActive || this.isMuted || this.processing || this.closed) return;
    this.clearResumeTimeout();
    this.resumeTimeoutId = setTimeout(() => this.startListening(), RESUME_DELAY_MS);
  }

  private startListening(): void {
    if (!this.isActive || this.isMuted || this.processing || this.closed) return;

    const SpeechRecognitionCtor =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      this.onMessage("jarvis", "Speech recognition isn't available in this browser, boss.");
      this.isActive = false;
      this.onStateChange("idle");
      return;
    }

    this.stopRecognition();
    this.recognition = new SpeechRecognitionCtor();
    this.recognition.continuous = false;
    this.recognition.interimResults = false;
    this.recognition.lang = "en-IN";

    this.recognition.onresult = (event: SpeechRecognitionEvent) => {
      if (this.processing) return;
      const transcript = event.results[0][0]?.transcript?.trim();
      if (transcript) {
        this.recognitionRetries = 0;
        this.stopRecognition();
        this.handleUserInput(transcript);
        return;
      }
      this.resumeListening();
    };

    this.recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        this.isActive = false;
        this.stopRecognition();
        this.onStateChange("idle");
        this.onPermissionDenied?.();
        return;
      }

      this.recognitionRetries++;
      if (this.recognitionRetries >= MAX_RETRIES) {
        console.warn("Speech recognition failed after", MAX_RETRIES, "retries");
        this.isActive = false;
        this.stopRecognition();
        this.onStateChange("idle");
        this.onMessage("jarvis", "Mic keeps failing, boss. Check your connection.");
        return;
      }

      if (this.isActive && !this.isMuted) {
        this.resumeListening();
      }
    };

    this.recognition.onend = () => {
      if (this.isActive && !this.isMuted && !this.processing && this.recognition) {
        this.resumeListening();
      }
    };

    try {
      this.recognition.start();
      this.onStateChange("listening");
    } catch {
      // ignore start errors
    }
  }

  // ---------- TTS & Streaming ----------

  /**
   * Splits text into sentence-sized chunks for sequential TTS.
   * Uses a StringBuilder-like approach for O(n) performance.
   */
  private extractSentences(text: string): { sentences: string[]; remaining: string } {
    const sanitised = text.replace(/\n/g, " ");
    const sentences: string[] = [];
    const buf: string[] = [];

    for (let i = 0; i < sanitised.length; i++) {
      buf.push(sanitised[i]);
      if (".!?".includes(sanitised[i])) {
        const isEnd = i === sanitised.length - 1;
        const nextIsSpace = !isEnd && sanitised[i + 1] === " ";
        if (isEnd || nextIsSpace) {
          const trimmed = buf.join("").trim();
          if (trimmed) sentences.push(trimmed);
          buf.length = 0;
        }
      }
    }
    return { sentences, remaining: buf.join("") };
  }

  private async processTTS(): Promise<void> {
    if (this.ttsPromise) return this.ttsPromise;
    this.ttsPromise = this.runTTSQueue();
    try {
      await this.ttsPromise;
    } finally {
      this.ttsPromise = null;
    }
  }

  private async runTTSQueue(): Promise<void> {
    const gen = this.generation;
    this.stopRecognition();
    while (this.ttsQueue.length > 0) {
      if (!this.closed) this.onStateChange("speaking");
      const sentence = this.ttsQueue.shift()!;
      await speakText(sentence);
    }
    if (this.isActive && this.generation === gen && !this.closed) {
      this.onStateChange("idle");
    }
  }

  // ---------- Core Command Processing ----------

  private async handleUserInput(text: string): Promise<void> {
    if (!this.isActive || this.processing) return;

    this.abortController?.abort();
    window.speechSynthesis?.cancel();
    this.ttsQueue = [];
    this.clearResumeTimeout();
    this.generation++;
    this.processing = true;
    this.stopRecognition();

    if (!this.closed) this.onMessage("user", text);
    if (!this.closed) this.onStateChange("processing");

    this.abortController = new AbortController();

    const intent = matchIntent(text);
    if (intent) {
      await this.executeIntent(text, intent);
      return;
    }

    await this.executeLLM(text);
  }

  private async executeIntent(text: string, intent: ReturnType<typeof matchIntent>): Promise<void> {
    if (!intent) return;
    try {
      const result = await dispatchSimpleAction(intent);
      const displayText = getDisplayMessage(intent, this.sassLevel, result);
      const speakTextValue = getConfirmationMessage(intent, this.sassLevel);

      if (!this.closed) this.onMessage("jarvis", displayText);
      this.pushHistory({ sender: "user", text }, { sender: "jarvis", text: displayText });

      if (!this.isMuted) {
        this.ttsQueue.push(speakTextValue);
        this.processTTS();
      }
    } catch (err) {
      const errMsg = this.sassLevel >= 7
        ? "That command crashed. Classic."
        : "Command failed, boss.";
      if (!this.closed) this.onMessage("jarvis", errMsg);
      this.pushHistory({ sender: "user", text }, { sender: "jarvis", text: errMsg });
      if (!this.isMuted) {
        this.ttsQueue.push(errMsg);
        this.processTTS();
      }
    } finally {
      this.finalizeProcessing();
    }
  }

  private async executeLLM(text: string): Promise<void> {
    try {
      const fullResponse = await getJarvisResponse(
        text,
        this.history,
        this.sassLevel,
        this.maxTokens
      );

      if (fullResponse) {
        if (!this.closed) this.onMessage("jarvis", fullResponse);
        this.pushHistory({ sender: "user", text }, { sender: "jarvis", text: fullResponse });

        if (!this.isMuted) {
          this.ttsQueue.push(fullResponse);
          this.processTTS();
        }
      }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") {
        console.warn("LLM error:", error);
        if (!this.closed) {
          this.onMessage("jarvis", "My circuits are fried, boss. Try again.");
        }
      }
      if (this.ttsQueue.length > 0) {
        await this.processTTS();
      }
    } finally {
      this.finalizeProcessing();
    }
  }

  private pushHistory(userMsg: ChatMessage, jarvisMsg: ChatMessage): void {
    this.history.push(userMsg, jarvisMsg);
    if (this.history.length > MAX_HISTORY) {
      this.history = this.history.slice(-MAX_HISTORY);
    }
  }

  private finalizeProcessing(): void {
    this.processing = false;
    this.abortController = null;
    if (this.isActive && !this.isMuted && !this.processing) {
      this.resumeListening();
    }
  }
}
