#!/usr/bin/env node
// NW-ScriptId: node-20261021-planet-maker-photoshoot-consumer
// NW-Revision: 1
// Thin application-specific client: Repo Photoshoot owns native review, capture and baselines.
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { lstat, realpath, readFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { inspectCandidate, processCensus } from "./planet-maker-acceptance.mjs";

const execFileAsync = promisify(execFile);
const SOURCE_SHA = /^[0-9a-f]{40}$/i;
const HASH = /^[0-9a-f]{64}$/i;
const PORTABLE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CHECKPOINT = "start-recent";
const PROJECT_ID = "planet-maker-acceptance";
const FLAGS = new Set([
  "candidate-root",
  "source-sha",
  "installed-sha",
  "installer-sha",
  "photoshoot-root",
  "photoshoot-sha",
  "photoshoot-instance",
  "project-id"
]);

export class VisualCheckpointError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const block = (code) => new VisualCheckpointError(code);
const executableName = (path) =>
  String(path ?? "")
    .replaceAll("\\", "/")
    .split("/")
    .at(-1)
    .toLowerCase();
const required = (options, flag, pattern) => {
  const value = options[flag];
  if (typeof value !== "string" || !value || (pattern && !pattern.test(value))) {
    throw block("INVALID_INPUT");
  }
  return value;
};

export function parseArguments(argv) {
  const command = argv[0] ?? "plan";
  if (command !== "plan" && command !== "capture-start-recent") throw block("UNKNOWN_COMMAND");
  if (command === "plan" && argv.length !== 1 && argv.length !== 0) {
    throw block("INVALID_INPUT");
  }
  const options = {};
  for (let i = 1; i < argv.length; i += 2) {
    const flag = argv[i];
    const key = flag?.startsWith("--") ? flag.slice(2) : "";
    if (
      !FLAGS.has(key) ||
      Object.hasOwn(options, key) ||
      !argv[i + 1] ||
      argv[i + 1].startsWith("--")
    ) {
      throw block("INVALID_INPUT");
    }
    options[key] = argv[i + 1];
  }
  return { command, options };
}

export function plan() {
  return {
    status: "PASS",
    action: "READ_ONLY_PLAN",
    checkpoint: CHECKPOINT,
    projectId: PROJECT_ID,
    requiredState: "Installed acceptance application showing its first local/start-recent surface",
    evidenceOwner: "nobodyproduction5885/dev-repo-photoshoot",
    consumer: "nobodyproduction5885/app-planet-maker",
    screenshotAcceptance: "NOT_ESTABLISHED",
    nativeInput: "NOT_AUTHORIZED",
    prerequisites: [
      "Exact acceptance binary and product source verified",
      "Exactly one intended Planet Maker acceptance process already running",
      "Explicit Photoshoot project registered with a saved start-recent shot",
      "Exact native HWND independently discovered and reviewed in Photoshoot",
      "Photoshoot authority instance and local repository source independently pinned"
    ],
    outcomes: ["same", "changed", "unbaselined", "failed"]
  };
}

async function canonicalFile(path) {
  if (!isAbsolute(path)) throw block("PATH_NOT_ABSOLUTE");
  let stat;
  try {
    stat = await lstat(path);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      (await realpath(path)).toLowerCase() !== resolve(path).toLowerCase()
    ) {
      throw block("FILE_UNSAFE");
    }
  } catch {
    throw block("FILE_UNAVAILABLE");
  }
}

async function gitHead(root) {
  try {
    const { stdout } = await execFileAsync("git", ["-C", root, "rev-parse", "HEAD"], {
      timeout: 10000,
      maxBuffer: 4096,
      windowsHide: true
    });
    return stdout.trim();
  } catch {
    throw block("PHOTOSHOOT_SOURCE_UNKNOWN");
  }
}

async function connectPhotoshoot(root, options, pinnedSha) {
  const entry = join(root, "examples", "consumer-clients", "native-checkpoints.mjs");
  const artifact = join(root, "dist-node", "authority.js");
  await canonicalFile(entry);
  await canonicalFile(artifact);
  // Pin the tracked official adapter bytes, not merely a checkout's HEAD.
  try {
    const currentSha = await gitHead(root);
    if (currentSha.toLowerCase() !== pinnedSha) throw block("PHOTOSHOOT_SOURCE_CHANGED");
    const { stdout } = await execFileAsync(
      "git",
      ["-C", root, "show", pinnedSha + ":examples/consumer-clients/native-checkpoints.mjs"],
      { timeout: 10000, maxBuffer: 65536, windowsHide: true }
    );
    const actual = await readFile(entry);
    const digest = (v) => createHash("sha256").update(v).digest("hex");
    if (digest(stdout) !== digest(actual)) throw block("PHOTOSHOOT_CLIENT_CHANGED");
  } catch {
    throw block("PHOTOSHOOT_CLIENT_CHANGED");
  }
  let sdk;
  try {
    sdk = await import(pathToFileURL(entry).href);
  } catch {
    throw block("PHOTOSHOOT_CLIENT_UNAVAILABLE");
  }
  if (typeof sdk.connectNativeEvidenceSession !== "function") {
    throw block("PHOTOSHOOT_CLIENT_UNAVAILABLE");
  }
  return sdk.connectNativeEvidenceSession(options);
}

export async function captureStartRecent(options, io = {}) {
  const productSource = required(options, "source-sha", SOURCE_SHA).toLowerCase();
  required(options, "installed-sha", HASH);
  required(options, "installer-sha", HASH);
  required(options, "candidate-root");
  const photoshootRoot = required(options, "photoshoot-root");
  if (!isAbsolute(photoshootRoot)) throw block("PATH_NOT_ABSOLUTE");
  const photoshootSha = required(options, "photoshoot-sha", SOURCE_SHA).toLowerCase();
  const photoshootInstance = required(options, "photoshoot-instance", UUID);
  const projectId = required(options, "project-id", PORTABLE);
  if (projectId !== PROJECT_ID) throw block("PHOTOSHOOT_PROJECT_SCOPE");

  const candidate = await (io.inspect ?? inspectCandidate)(options);
  if (
    candidate.source !== productSource ||
    candidate.identifier !== "com.nobodyworld.planetmaker.acceptance"
  ) {
    throw block("PRODUCT_IDENTITY_MISMATCH");
  }
  const live = await (io.census ?? processCensus)();
  const appProcesses = live.filter((x) => executableName(x.executable) === "planet-maker.exe");
  if (
    appProcesses.length !== 1 ||
    appProcesses[0].executable.toLowerCase() !== candidate.executable.toLowerCase()
  ) {
    throw block("TARGET_PROCESS_NOT_UNIQUE");
  }
  if (live.some((x) => /^(tauri-driver|msedgedriver)\.exe$/.test(executableName(x.executable)))) {
    throw block("GUI_CONTROLLER_ACTIVE");
  }

  const localSha = await (io.photoshootHead ?? gitHead)(photoshootRoot);
  if (localSha.toLowerCase() !== photoshootSha) throw block("PHOTOSHOOT_SOURCE_CHANGED");

  const sessionId = (io.sessionId ?? randomUUID)();
  if (!UUID.test(sessionId)) throw block("INVALID_SESSION_ID");
  let session;
  try {
    session = await (io.connect ?? connectPhotoshoot)(
      photoshootRoot,
      {
        projectId,
        sessionId,
        expectedAuthorityInstanceId: photoshootInstance
      },
      photoshootSha
    );
  } catch {
    throw block("PHOTOSHOOT_AUTHORITY_OR_REVIEW_UNAVAILABLE");
  }
  if (
    !session ||
    session.sessionId !== sessionId ||
    session.authorityInstanceId !== photoshootInstance ||
    typeof session.checkpoint !== "function" ||
    typeof session.close !== "function"
  ) {
    throw block("PHOTOSHOOT_SESSION_IDENTITY_UNKNOWN");
  }

  let capture;
  let captureUnknown = false;
  let closed = false;
  try {
    capture = await session.checkpoint(CHECKPOINT, CHECKPOINT);
  } catch {
    captureUnknown = true;
  } finally {
    try {
      await session.close();
      closed = true;
    } catch {
      // Session ownership could not be reconciled. Do not retry or issue a second capture.
    }
  }
  if (!closed) throw block("PHOTOSHOOT_SESSION_CLOSE_UNKNOWN");
  if (captureUnknown) throw block("PHOTOSHOOT_CAPTURE_OUTCOME_UNKNOWN");
  if (
    !capture ||
    capture.sessionId !== sessionId ||
    capture.projectId !== projectId ||
    capture.checkpoint !== CHECKPOINT ||
    capture.shotId !== CHECKPOINT ||
    !Number.isInteger(capture.sequence) ||
    capture.sequence < 1 ||
    !PORTABLE.test(capture.runId ?? "") ||
    !["same", "changed", "unbaselined", "failed"].includes(capture.outcome)
  ) {
    throw block("PHOTOSHOOT_CAPTURE_IDENTITY_UNKNOWN");
  }
  return {
    status: capture.outcome === "failed" ? "BLOCKED" : "RECORDED",
    action: "PHOTOSHOOT_CAPTURE_ONLY",
    checkpoint: CHECKPOINT,
    projectId,
    sessionId,
    photoshootInstance,
    photoshootSha,
    productSource,
    installedSha256: candidate.installed.sha256,
    shotId: capture.shotId,
    runId: capture.runId,
    sequence: capture.sequence,
    comparisonOutcome: capture.outcome,
    screenshotAcceptance: "NOT_ESTABLISHED",
    nativeInput: "NOT_AUTHORIZED",
    nativeReview: "REQUIRED_BY_PHOTOSHOOT",
    ...(capture.outcome === "failed" ? { error: { code: "PHOTOSHOOT_RUN_FAILED" } } : {})
  };
}

export async function main(argv = process.argv.slice(2), io = {}) {
  let command = argv[0] ?? "plan";
  let record;
  try {
    const parsed = parseArguments(argv);
    command = parsed.command;
    record = {
      schemaVersion: 1,
      command,
      ...(command === "plan" ? plan() : await captureStartRecent(parsed.options, io))
    };
  } catch (error) {
    record = {
      schemaVersion: 1,
      command,
      status: "BLOCKED",
      error: { code: error instanceof VisualCheckpointError ? error.code : "UNEXPECTED" }
    };
  }
  (io.output ?? ((value) => process.stdout.write(value + "\n")))(JSON.stringify(record));
  return ["PASS", "RECORDED"].includes(record.status) ? 0 : 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main();
}
