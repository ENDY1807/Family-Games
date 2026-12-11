import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

export default defineConfig(({ command }) => {
  const cert = resolve("../../certs/family-play.pem");
  const key = resolve("../../certs/family-play-key.pem");
  const hasTls = existsSync(cert) && existsSync(key);

  if (command === "serve" && !hasTls) {
    throw new Error("TLS files missing. Run npm run tls -- --host <LAN-IP> from repository root.");
  }

  const baseRoot = process.env.VITE_BASE_PATH || "/";

  return {
    base: command === "build" ? `${baseRoot.replace(/\/$/, "")}/controller/` : "/",
    plugins: [react()],
    server: {
      host: "0.0.0.0",
      port: 5174,
      ...(hasTls ? { https: { cert: readFileSync(cert), key: readFileSync(key) } } : {}),
      proxy: {
        "/socket.io": {
          target: "https://localhost:3001",
          ws: true,
          secure: false
        },
        "/health": {
          target: "https://localhost:3001",
          secure: false
        }
      }
    }
  };
});
