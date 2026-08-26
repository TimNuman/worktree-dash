import { cwdOf } from "./platform.mjs";

const CLAUDE_BINARY = /(^|\/)claude(\s|$)/;

export function agentLocations(snapshot) {
  const agents = [];
  for (const line of snapshot.split("\n")) {
    const match = line.match(/^\s*(\d+)\s+(.*)$/);
    if (!match) continue;
    if (!CLAUDE_BINARY.test(match[2])) continue;
    const pid = Number(match[1]);
    if (pid === process.pid) continue;
    const cwd = cwdOf(pid);
    if (cwd) agents.push({ pid, cwd });
  }
  return agents;
}
