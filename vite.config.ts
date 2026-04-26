import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, Plugin } from 'vite';

function actionHandlerPlugin(): Plugin {
  return {
    name: "action-handler",
    configureServer(server) {
      server.middlewares.use("/api/actions/run-command", (req, res, next) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }

        let body = "";
        req.on("data", (chunk: Buffer) => (body += chunk));
        req.on("end", async () => {
          try {
            const payload = JSON.parse(body);
            const { command, args = [] } = payload;

            if (typeof command !== "string") {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ error: "Invalid command type" }));
              return;
            }

            if (!Array.isArray(args) || !args.every((a) => typeof a === "string")) {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ error: "Invalid args type" }));
              return;
            }

            const allowedCommands: Record<string, (args: string[]) => Promise<string>> = {
              systeminfo: async () => {
                const { exec } = await import("child_process");
                return new Promise((resolve) => {
                  exec("systeminfo", { timeout: 30_000 }, (err, stdout) => resolve(stdout || err?.message || ""));
                });
              },
              echo: async (args: string[]) => args.join(" "),
              open_notepad: async () => {
                const { exec } = await import("child_process");
                exec("notepad.exe");
                return "Notepad launched.";
              },
              create_temp_file: async (args: string[]) => {
                const fs = await import("fs");
                const pathModule = await import("path");
                const os = await import("os");
                const filename = args[0] || `temp_${Date.now()}.txt`;
                
                // SECURITY: Prevent path traversal by sanitizing filename
                const sanitized = pathModule.basename(filename).replace(/[<>:"/\\|?*]/g, "_");
                if (!sanitized || sanitized === "." || sanitized === "..") {
                  throw new Error("Invalid filename");
                }
                
                const tempDir = process.env.TEMP || os.tmpdir();
                const filePath = pathModule.join(tempDir, sanitized);
                
                // SECURITY: Ensure resolved path stays within temp directory
                const resolvedPath = pathModule.resolve(filePath);
                const resolvedTemp = pathModule.resolve(tempDir);
                if (!resolvedPath.startsWith(resolvedTemp + pathModule.sep)) {
                  throw new Error("Path traversal detected");
                }
                
                fs.writeFileSync(filePath, args[1] || "", { encoding: "utf-8" });
                return `File created at ${filePath}`;
              },
            };

            const handler = allowedCommands[command];
            if (!handler) {
              res.statusCode = 400;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ error: "Command not allowed" }));
              return;
            }

            const output = await handler(args);
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ output }));
          } catch (e) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: e instanceof Error ? e.message : "Internal error" }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), actionHandlerPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, '/v1'),
      },
    },
  },
  build: {
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          motion: ['framer-motion'],
        },
      },
    },
  },
});
