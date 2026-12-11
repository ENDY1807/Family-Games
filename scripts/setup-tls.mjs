import { spawnSync } from "node:child_process";
import { mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const hostIndex = args.indexOf("--host");
const lanHost = hostIndex >= 0 ? args[hostIndex + 1] : "127.0.0.1";
if (!lanHost) {
  console.error("Usage: npm run tls -- --host <LAN-IP-or-hostname>");
  process.exit(1);
}
const certDir = resolve("certs");
mkdirSync(certDir, { recursive: true });
const cert = resolve(certDir, "family-play.pem");
const key = resolve(certDir, "family-play-key.pem");

if (existsSync(cert) || existsSync(key)) {
  console.error("Certificate files already exist. Remove certs/family-play*.pem before regenerating.");
  process.exit(1);
}

const result = spawnSync("mkcert", [
  "-cert-file", cert,
  "-key-file", key,
  "localhost",
  "127.0.0.1",
  "::1",
  lanHost
], { stdio: "inherit" });

if (result.status !== 0) {
  console.error("mkcert failed. Install mkcert and run `mkcert -install` first.");
  process.exit(result.status ?? 1);
}
console.log(`Created local certificate for localhost and ${lanHost}.`);
console.log("Trust the mkcert root CA on each phone used for camera access.");