import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const SESSIONS_DIR = path.join(homedir(), ".claude", "sessions");

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function agentSessions() {
  let files = [];
  try {
    files = readdirSync(SESSIONS_DIR).filter((f) => /^\d+\.json$/.test(f));
  } catch {
    return [];
  }
  const agents = [];
  for (const file of files) {
    try {
      const session = JSON.parse(readFileSync(path.join(SESSIONS_DIR, file), "utf8"));
      if (!session.cwd || !alive(session.pid)) continue;
      agents.push({ pid: session.pid, cwd: session.cwd, name: session.name ?? "agent" });
    } catch {}
  }
  return agents;
}
