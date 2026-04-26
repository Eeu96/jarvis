export type IntentAction = "open_url" | "show_notification" | "run_safe_command";

export interface IntentResult {
  action: IntentAction;
  params: Record<string, unknown>;
}

const KNOWN_SITES: Record<string, string> = {
  youtube: "https://youtube.com",
  github: "https://github.com",
  google: "https://google.com",
  gmail: "https://gmail.com",
  reddit: "https://reddit.com",
  twitter: "https://twitter.com",
  x: "https://x.com",
  facebook: "https://facebook.com",
  instagram: "https://instagram.com",
  linkedin: "https://linkedin.com",
  netflix: "https://netflix.com",
  spotify: "https://spotify.com",
  amazon: "https://amazon.com",
  discord: "https://discord.com",
  twitch: "https://twitch.tv",
  stackoverflow: "https://stackoverflow.com",
  wikipedia: "https://wikipedia.org",
};

/** Maximum characters to show from command output in chat */
const MAX_OUTPUT_SNIPPET = 500;

// Pre-compiled regex patterns for performance
const SEARCH_REGEX = /^search\s+(?:for\s+)?(.+)$/;
const NOTIFY_REGEX = /^(?:notify\s+me|show\s+notification|notify)(?:\s+(.+))?$/;
const SYSTEM_INFO_REGEX = /^(?:system\s*info|run\s+systeminfo)$/;
const OPEN_NOTEPAD_REGEX = /^open\s+notepad$/;
const ECHO_REGEX = /^echo\s+(.+)$/;
const CREATE_FILE_REGEX = /^create\s+(?:a\s+)?file\s+(.+?)(?:\s+with\s+(.+))?$/;
const OPEN_GENERIC_REGEX = /^open\s+(\S+)(?:\s+(.+))?$/;

/**
 * Matches user text against known intent patterns.
 * @param text - Raw user input
 * @returns Intent result or null if no match
 */
export function matchIntent(text: string): IntentResult | null {
  const lower = text.toLowerCase().trim();

  // 1. "search for ..." or "search ..."
  const searchMatch = SEARCH_REGEX.exec(lower);
  if (searchMatch) {
    const query = searchMatch[1].trim();
    return {
      action: "open_url",
      params: {
        url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
      },
    };
  }

  // 2. "notify me ...", "show notification ...", "notify ..."
  const notifyMatch = NOTIFY_REGEX.exec(lower);
  if (notifyMatch) {
    const rest = notifyMatch[1] || "Reminder";
    return { action: "show_notification", params: { title: "Jarvis", body: rest } };
  }

  // 3. "system info" or "run systeminfo"
  if (SYSTEM_INFO_REGEX.test(lower)) {
    return { action: "run_safe_command", params: { command: "systeminfo", args: [] } };
  }

  // 4. "open notepad"  (must be before generic "open ...")
  if (OPEN_NOTEPAD_REGEX.test(lower)) {
    return { action: "run_safe_command", params: { command: "open_notepad", args: [] } };
  }

  // 5. "echo ..."
  const echoMatch = ECHO_REGEX.exec(lower);
  if (echoMatch) {
    return { action: "run_safe_command", params: { command: "echo", args: [echoMatch[1]] } };
  }

  // 6. "create file [name] with [content]"
  const createFileMatch = CREATE_FILE_REGEX.exec(lower);
  if (createFileMatch) {
    const filename = createFileMatch[1].trim();
    const content = createFileMatch[2] || "";
    return {
      action: "run_safe_command",
      params: { command: "create_temp_file", args: [filename, content] },
    };
  }

  // 7. Generic "open ..." (youtube, github, google.com, https://..., unknown -> search)
  const openMatch = OPEN_GENERIC_REGEX.exec(lower);
  if (openMatch) {
    const site = openMatch[1];
    const rest = openMatch[2] || "";

    let url: string;
    if (KNOWN_SITES[site]) {
      url = KNOWN_SITES[site];
      if (rest && (site === "youtube" || site === "google")) {
        url = `${url}/search?q=${encodeURIComponent(rest.trim())}`;
      }
    } else if (site.startsWith("http://") || site.startsWith("https://")) {
      url = site + (rest ? " " + rest : "");
    } else if (site.includes(".")) {
      url = `https://${site}`;
    } else {
      // Unknown site -> search instead of opening a random domain
      const query = rest ? `${site} ${rest}` : site;
      url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    }
    return { action: "open_url", params: { url } };
  }

  return null;
}

/**
 * Extracts a clean domain label from a URL.
 * @param url - Raw URL string
 * @returns Human-readable domain name
 */
function getDomainLabel(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Returns a spoken confirmation message based on sass level.
 * @param intent - The matched intent
 * @param sassLevel - 1-10 sass scale
 * @returns Confirmation message to speak
 */
export function getConfirmationMessage(intent: IntentResult, sassLevel: number): string {
  const sassy = sassLevel >= 7;
  const casual = sassLevel >= 4;

  switch (intent.action) {
    case "open_url": {
      const domain = getDomainLabel(intent.params.url as string);
      if (sassy) return `${domain} is live. You're welcome.`;
      if (casual) return `Opened ${domain}, boss.`;
      return `I have opened ${domain}, sir.`;
    }
    case "show_notification": {
      if (sassy) return `Notification fired off. Hope it's important.`;
      if (casual) return `Notification sent, boss.`;
      return `Notification delivered, sir.`;
    }
    case "run_safe_command": {
      const cmd = intent.params.command as string;
      if (cmd === "systeminfo") {
        if (sassy) return `System info incoming. Brace yourself.`;
        if (casual) return `Pulling system info, boss.`;
        return `Fetching system information, sir.`;
      }
      if (cmd === "open_notepad") {
        if (sassy) return `Notepad's up. Don't write anything I'd regret.`;
        if (casual) return `Notepad opened, boss.`;
        return `Notepad is now open, sir.`;
      }
      if (cmd === "echo") {
        if (sassy) return `There, I said it. Happy?`;
        if (casual) return `Echoed that back, boss.`;
        return `Message echoed, sir.`;
      }
      if (cmd === "create_temp_file") {
        if (sassy) return `File created. Try not to lose it.`;
        if (casual) return `File created, boss.`;
        return `File has been created, sir.`;
      }
      if (sassy) return `Command executed. Try not to break anything.`;
      if (casual) return `Command executed, boss.`;
      return `Command executed, sir.`;
    }
    default:
      return `Done, boss.`;
  }
}

/**
 * Returns a chat-friendly display message, optionally including command output.
 * @param intent - The matched intent
 * @param sassLevel - 1-10 sass scale
 * @param result - Optional raw command output
 * @returns Formatted display message for chat UI
 */
export function getDisplayMessage(intent: IntentResult, sassLevel: number, result?: string): string {
  const friendly = getConfirmationMessage(intent, sassLevel);
  if (intent.action === "run_safe_command" && result && result.length > 0) {
    const snippet = result.slice(0, MAX_OUTPUT_SNIPPET).replace(/\n/g, " ");
    return `${friendly}\n\nOutput: ${snippet}${result.length > MAX_OUTPUT_SNIPPET ? "..." : ""}`;
  }
  return friendly;
}
