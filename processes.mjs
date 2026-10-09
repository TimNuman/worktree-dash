import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { cwdOf, killTree, psSnapshot } from "./platform.mjs";

export { psSnapshot };

const LOG_DIR = path.join(homedir(), ".cache", "worktree-dash", "logs");
const registry = new Map();

function registryKey(worktreePath, name) {
  return `${worktreePath}\0${name}`;
}

export function logPath(repo, worktreePath, name) {
  return path.join(LOG_DIR, `${path.basename(repo.path)}-${path.basename(worktreePath)}-${name}.log`);
}

export function openLog(repo, worktreePath, name) {
  mkdirSync(LOG_DIR, { recursive: true });
  return openSync(logPath(repo, worktreePath, name), "a");
}

export function readLogTail(repo, worktreePath, name, bytes = 65536) {
  try {
    const file = logPath(repo, worktreePath, name);
    const { size } = statSync(file);
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    const fd = openSync(file, "r");
    readSync(fd, buffer, 0, buffer.length, start);
    closeSync(fd);
    return buffer.toString("utf8").replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1bc/g, "");
  } catch {
    return null;
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function processPort(proc, devPort) {
  return proc.portOffset !== null && devPort ? devPort + proc.portOffset : null;
}

function expandCommand(command, port) {
  return port ? command.replaceAll("$PORT", String(port)) : command;
}

function discover(command, appDir, snapshot) {
  const words = command.split(" ");
  const matchers = [command, words.slice(1).join(" "), words.slice(2).join(" ")].filter(Boolean);
  const candidates = [];
  for (const line of snapshot.split("\n")) {
    const match = line.match(/^\s*(\d+)\s+(.*)$/);
    if (!match) continue;
    const pid = Number(match[1]);
    if (pid === process.pid) continue;
    if (!matchers.some((m) => match[2].includes(m))) continue;
    candidates.push(pid);
  }
  candidates.sort((a, b) => a - b);
  return candidates.find((pid) => cwdOf(pid) === appDir) ?? null;
}

function findPid(repo, worktreePath, proc, snapshot, devPort) {
  const key = registryKey(worktreePath, proc.name);
  const tracked = registry.get(key);
  if (tracked && alive(tracked)) return tracked;
  registry.delete(key);
  const appDir = path.join(worktreePath, repo.appDir);
  const command = expandCommand(proc.command, processPort(proc, devPort));
  const found = discover(command, appDir, snapshot ?? psSnapshot());
  if (found) registry.set(key, found);
  return found;
}

export function processStatuses(repo, worktreePath, snapshot, devPort) {
  return repo.processes.map((proc) => ({
    name: proc.name,
    autostart: proc.autostart,
    port: processPort(proc, devPort),
    running: findPid(repo, worktreePath, proc, snapshot, devPort) !== null,
  }));
}

export function startProcess(repo, worktreePath, proc, devPort) {
  if (findPid(repo, worktreePath, proc, undefined, devPort)) return;
  const appDir = path.join(worktreePath, repo.appDir);
  const port = processPort(proc, devPort);
  const log = openLog(repo, worktreePath, proc.name);
  const child = spawn(expandCommand(proc.command, port), {
    cwd: appDir,
    shell: true,
    detached: true,
    env: port ? { ...process.env, PORT: String(port) } : process.env,
    stdio: ["ignore", log, log],
  });
  child.unref();
  registry.set(registryKey(worktreePath, proc.name), child.pid);
}

export function runAction(repo, worktreePath, action) {
  const log = openLog(repo, worktreePath, `action-${action.name}`);
  const child = spawn(action.command, {
    cwd: worktreePath,
    shell: true,
    detached: true,
    stdio: ["ignore", log, log],
  });
  child.unref();
}

export function stopProcess(repo, worktreePath, proc, devPort) {
  const pid = findPid(repo, worktreePath, proc, undefined, devPort);
  if (!pid) return;
  killTree(pid);
  registry.delete(registryKey(worktreePath, proc.name));
}
