export interface SimpleAction {
  action: string;
  params: Record<string, unknown>;
}

/**
 * Dispatches a simple action based on the intent matcher result.
 * @param action - The action to dispatch
 * @returns Human-readable result string
 */
export async function dispatchSimpleAction(action: SimpleAction): Promise<string> {
  const { action: name, params: args } = action;

  switch (name) {
    case "open_url": {
      const url = typeof args.url === "string" ? args.url : "";
      if (!url) return "No URL provided.";
      const finalUrl =
        url.startsWith("http://") || url.startsWith("https://")
          ? url
          : `https://www.google.com/search?q=${encodeURIComponent(url)}`;
      window.open(finalUrl, "_blank", "noopener,noreferrer");
      return `Opened ${finalUrl}.`;
    }

    case "show_notification": {
      if (!("Notification" in window)) return "Notifications not supported.";
      if (Notification.permission !== "granted") {
        return "Notification permission not granted. Please allow notifications in browser settings.";
      }
      const title = typeof args.title === "string" ? args.title : "Jarvis";
      const body = typeof args.body === "string" ? args.body : "";
      new Notification(title, { body });
      return "Notification shown.";
    }

    case "run_safe_command": {
      try {
        const command = typeof args.command === "string" ? args.command : "";
        const cmdArgs = Array.isArray(args.args) ? args.args : [];
        const res = await fetch("/api/actions/run-command", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ command, args: cmdArgs }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: "Command failed" }));
          return err.error || `Command failed with status ${res.status}`;
        }
        const data = await res.json();
        return typeof data.output === "string" ? data.output : data.error || "Command executed.";
      } catch {
        return "Failed to reach command backend.";
      }
    }

    default:
      return "Unknown action.";
  }
}
