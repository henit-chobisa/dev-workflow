// node ws.mjs <action> <payload.json> : one Kandev WS request, prints the reply
import { readFileSync } from "node:fs";
const [action, file] = process.argv.slice(2);
const payload = JSON.parse(readFileSync(file, "utf8"));
const ws = new WebSocket("ws://localhost:38430/ws");
ws.onopen = () => ws.send(JSON.stringify({ id: "r1", type: "request", action, payload }));
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === "r1") { console.log(m.type, JSON.stringify(m.payload || {}).slice(0, 600)); ws.close(); process.exit(0); } };
setTimeout(() => { console.log("timeout"); process.exit(1); }, 20000);
