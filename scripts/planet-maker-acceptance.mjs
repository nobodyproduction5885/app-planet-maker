#!/usr/bin/env node
// NW-ScriptId: node-20261019-planet-maker-acceptance
// NW-Revision: 1
// Windows acceptance is a separate, host-qualified operation; no shipped runtime dependency.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, lstat, realpath } from "node:fs/promises";
import { execFile, spawn } from "node:child_process";
import { dirname, isAbsolute, join, relative, resolve, basename } from "node:path";
import { promisify } from "node:util";
import { request } from "node:http";
import { connect } from "node:net";
import { pathToFileURL } from "node:url";

const execFileAsync = promisify(execFile);
const IDENTIFIER = "com.nobodyworld.planetmaker.acceptance";
const INSTALLER = "Planet Maker Acceptance_0.2.0-alpha.1_x64-setup.exe";
const STANDALONE = "planet-maker-acceptance.exe";
const SHA = /^[a-f0-9]{64}$/i;
const SOURCE = /^[a-f0-9]{40}$/i;
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
const DOCUMENT_TITLE = "Planet Maker – World Studio";
const COMMANDS = new Set(["help", "inspect", "doctor", "resources", "smoke", "picker-cancel"]);
const ARGUMENTS = new Set([
  "candidate-root",
  "source-sha",
  "installed-sha",
  "installer-sha",
  "driver",
  "driver-sha",
  "edge-driver",
  "edge-driver-sha",
  "port",
  "native-port"
]);

export class AcceptanceError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const block = (code, message) => new AcceptanceError("BLOCKED", code, message);
const fail = (code, message) => new AcceptanceError("FAIL", code, message);
const requireOption = (o, key, pattern) => {
  const value = o[key];
  if (typeof value !== "string" || (pattern && !pattern.test(value))) {
    throw block("INVALID_INPUT", "Missing or invalid --" + key);
  }
  return value;
};

// W3C GET /title returns document.title, not the Tauri window caption.
// Keep origin and document-title failures distinct without relaxing either gate.
export function assertTauriDocument(url, title) {
  if (typeof url !== "string" || !/^https?:\/\/tauri\.localhost\/$/.test(url)) {
    throw block("APP_ORIGIN", "WebDriver URL differs from the allowed local Tauri root");
  }
  if (title !== DOCUMENT_TITLE) {
    throw block("APP_TITLE", "WebDriver document title differs from World Studio metadata");
  }
}

export function parseArguments(argv) {
  const command = argv[0] || "help";
  if (!COMMANDS.has(command)) throw block("UNKNOWN_COMMAND", "Unsupported command");
  const options = {};
  for (let i = 1; i < argv.length; i += 2) {
    const flag = argv[i];
    const key = flag?.startsWith("--") ? flag.slice(2) : "";
    if (
      !ARGUMENTS.has(key) ||
      Object.hasOwn(options, key) ||
      !argv[i + 1] ||
      argv[i + 1].startsWith("--")
    ) {
      throw block("INVALID_INPUT", "Unknown, repeated or missing CLI option");
    }
    options[key] = argv[i + 1];
  }
  return { command, options };
}

async function regularFile(path) {
  if (!isAbsolute(path)) throw block("ABSOLUTE_PATH_REQUIRED", "Supply an absolute path");
  let file;
  try {
    file = await lstat(path);
  } catch {
    throw block("FILE_MISSING", "Missing file: " + basename(path));
  }
  if (
    !file.isFile() ||
    file.isSymbolicLink() ||
    (await realpath(path)).toLowerCase() !== resolve(path).toLowerCase()
  ) {
    throw block("FILE_UNSAFE", "File is not a regular, canonical file");
  }
  if (file.size <= 0 || file.size > 128 * 1024 * 1024) {
    throw block("FILE_SIZE", "File is empty or exceeds 128 MiB");
  }
  return file;
}

export async function sha256(path) {
  await regularFile(path);
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest("hex");
}

async function readBoundedJson(path) {
  const file = await regularFile(path);
  if (file.size > 1024 * 1024) throw block("JSON_SIZE", "JSON exceeds 1 MiB");
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw fail("JSON_PARSE", "Invalid acceptance metadata JSON");
  }
}

function contained(root, name) {
  const delta = relative(root, name);
  return (
    delta.length > 0 &&
    delta !== ".." &&
    !delta.startsWith("../") &&
    !delta.startsWith("..\\") &&
    !isAbsolute(delta)
  );
}

export async function inspectCandidate(o) {
  const suppliedRoot = requireOption(o, "candidate-root");
  if (!isAbsolute(suppliedRoot))
    throw block("ABSOLUTE_PATH_REQUIRED", "Candidate root must be absolute");
  const root = resolve(suppliedRoot);
  const source = requireOption(o, "source-sha", SOURCE).toLowerCase();
  const installedSha = requireOption(o, "installed-sha", SHA).toLowerCase();
  const installerSha = requireOption(o, "installer-sha", SHA).toLowerCase();
  const receipt = await readBoundedJson(join(root, "evidence", "native-candidate-receipt.json"));
  const overlay = join(root, "tauri-acceptance-overlay.json");
  if (
    receipt.result !== "PASS_NATIVE_BUILD_ONLY" ||
    receipt.qualifiedSource?.toLowerCase() !== source ||
    receipt.acceptanceIdentifier !== IDENTIFIER ||
    receipt.acceptanceOverlay !== overlay ||
    !SHA.test(receipt.acceptanceOverlaySha256 || "") ||
    (await sha256(overlay)) !== receipt.acceptanceOverlaySha256.toLowerCase()
  ) {
    throw fail("BUILD_PROVENANCE", "Acceptance build receipt or overlay differs");
  }
  const config = await readBoundedJson(overlay);
  if (config.identifier !== IDENTIFIER || config.productName !== "Planet Maker Acceptance") {
    throw fail("APP_IDENTITY", "Acceptance overlay identity differs");
  }
  const stages = [
    "cargo-fmt",
    "cargo-tests",
    "cargo-clippy",
    "frontend-static-build",
    "tauri-acceptance-nsis"
  ];
  if (
    !Array.isArray(receipt.steps) ||
    receipt.steps.length !== stages.length ||
    receipt.steps.some(
      (s, i) =>
        s.name !== stages[i] || s.succeeded !== true || s.exitCode !== 0 || s.timedOut !== false
    )
  ) {
    throw fail("BUILD_STAGES", "The five native build stages were not all PASS");
  }
  if (!Array.isArray(receipt.artifacts) || receipt.artifacts.length !== 2) {
    throw fail("ARTIFACT_SET", "Exactly two source artifacts are required");
  }
  const names = new Set([STANDALONE, INSTALLER]);
  const artifacts = [];
  for (const artifact of receipt.artifacts) {
    const name = artifact?.path;
    if (
      typeof name !== "string" ||
      !isAbsolute(name) ||
      !contained(join(root, "artifacts"), name) ||
      !names.delete(basename(name))
    ) {
      throw fail("ARTIFACT_SCOPE", "Artifact escaped its owned location or duplicated a name");
    }
    const file = await regularFile(name);
    const digest = await sha256(name);
    if (
      file.size !== artifact.bytes ||
      digest !== artifact.sha256?.toLowerCase() ||
      artifact.authenticodeStatus !== "NotSigned" ||
      (basename(name) === INSTALLER && digest !== installerSha)
    ) {
      throw fail("ARTIFACT_HASH", "Source artifact integrity differs: " + basename(name));
    }
    artifacts.push({ name: basename(name), bytes: file.size, sha256: digest });
  }
  if (names.size !== 0) throw fail("ARTIFACT_SET", "Expected source artifact names missing");
  const executable = join(root, "installed", "planet-maker.exe");
  const file = await regularFile(executable);
  const digest = await sha256(executable);
  if (digest !== installedSha) throw fail("INSTALLED_HASH", "Installed executable hash differs");
  return {
    source,
    identifier: IDENTIFIER,
    executable,
    installed: { bytes: file.size, sha256: digest },
    artifacts,
    stages,
    signature: "NotSigned (from build receipt, not fresh OS signature)"
  };
}

export async function processCensus() {
  if (process.platform !== "win32")
    throw block("WINDOWS_ONLY", "Live Tauri smoke requires Windows");
  const code =
    "$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process -Filter \"Name = 'planet-maker.exe' OR Name = 'tauri-driver.exe' OR Name = 'msedgedriver.exe'\" | Select-Object ProcessId,ParentProcessId,Name,CreationDate,ExecutablePath) | ConvertTo-Json -Compress";
  let output;
  try {
    ({ stdout: output } = await execFileAsync(
      "pwsh.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", code],
      { timeout: 10000, maxBuffer: 65536, windowsHide: true }
    ));
  } catch {
    throw block("PROCESS_UNKNOWN", "Cannot verify live Windows processes");
  }
  try {
    const record = JSON.parse(output.trim() || "[]");
    const items = Array.isArray(record) ? record : record ? [record] : [];
    if (items.some((x) => !Number.isInteger(x.ProcessId) || !x.ExecutablePath)) {
      throw new Error("Missing OS-observed process identity");
    }
    return items.map((x) => ({
      pid: x.ProcessId,
      name: typeof x.Name === "string" ? x.Name : null,
      parentPid: Number.isInteger(x.ParentProcessId) ? x.ParentProcessId : null,
      startedAt: typeof x.CreationDate === "string" ? x.CreationDate : null,
      executable: x.ExecutablePath
    }));
  } catch {
    throw block("PROCESS_UNKNOWN", "Invalid or incomplete process census");
  }
}

// Read the OS's complete listener table for the configured ports.
// Connecting only to 127.0.0.1 does not detect IPv6-only listeners.
export async function listenerCensus(ports) {
  if (process.platform !== "win32")
    throw block("WINDOWS_ONLY", "Windows listener census requires Windows");
  if (
    !Array.isArray(ports) ||
    ports.length !== 2 ||
    !ports.every((port) => Number.isInteger(port) && port >= 1024 && port <= 65535) ||
    ports[0] === ports[1]
  ) {
    throw block("DRIVER_PORT", "Two distinct valid listener ports are required");
  }
  const code =
    "$ErrorActionPreference='Stop'; @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.LocalPort -in @(" +
    ports.join(",") +
    ") } | Select-Object LocalAddress,LocalPort,OwningProcess) | ConvertTo-Json -Compress";
  let output;
  try {
    ({ stdout: output } = await execFileAsync(
      "pwsh.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", code],
      { timeout: 10000, maxBuffer: 65536, windowsHide: true }
    ));
  } catch {
    throw block("LISTENERS_UNKNOWN", "Cannot verify reserved WebDriver port listeners");
  }
  try {
    const parsed = JSON.parse(output.trim() || "[]");
    const items = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    if (
      items.some(
        (item) =>
          !Number.isInteger(item.LocalPort) ||
          !ports.includes(item.LocalPort) ||
          !Number.isInteger(item.OwningProcess) ||
          typeof item.LocalAddress !== "string"
      )
    ) {
      throw new Error("Incomplete OS listener identity");
    }
    return items.map((item) => ({
      address: item.LocalAddress,
      port: item.LocalPort,
      pid: item.OwningProcess
    }));
  } catch {
    throw block("LISTENERS_UNKNOWN", "Invalid or incomplete reserved-port census");
  }
}

export async function webdriver(port, method, path, body, timeout = 10000) {
  const response = await new Promise((resolvePromise, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      {
        hostname: "127.0.0.1",
        port,
        method,
        path,
        timeout,
        headers: payload
          ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
          : {}
      },
      (res) => {
        const chunks = [];
        let bytes = 0;
        res.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > 131072) req.destroy(new Error("WebDriver response too large"));
          else chunks.push(chunk);
        });
        res.on("end", () =>
          resolvePromise({ code: res.statusCode, body: Buffer.concat(chunks).toString("utf8") })
        );
      }
    );
    req.on("timeout", () => req.destroy(new Error("WebDriver timeout")));
    req.on("error", reject);
    req.end(payload);
  });
  let json;
  try {
    json = JSON.parse(response.body);
  } catch {
    throw block("DRIVER_PROTOCOL", "WebDriver returned an invalid response");
  }
  if (response.code < 200 || response.code >= 300 || json.value?.error) {
    throw block("DRIVER_COMMAND", "WebDriver rejected " + method + " " + path);
  }
  return json.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function unusedPort(port) {
  return new Promise((done) => {
    const socket = connect({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      done(false);
    });
    socket.once("error", (err) => {
      socket.destroy();
      done(err.code === "ECONNREFUSED");
    });
    socket.setTimeout(1000, () => {
      socket.destroy();
      done(false);
    });
  });
}

function driverPorts(o) {
  const port = Number(o.port ?? 4457);
  const nativePort = Number(o["native-port"] ?? 4458);
  if (
    ![port, nativePort].every((n) => Number.isInteger(n) && n >= 1024 && n <= 65535) ||
    port === nativePort
  ) {
    throw block("DRIVER_PORT", "Two distinct valid ports are required");
  }
  return [port, nativePort];
}

export async function smoke(o, candidate, io = {}) {
  const driver = requireOption(o, "driver");
  const edge = requireOption(o, "edge-driver");
  if (
    !isAbsolute(driver) ||
    !isAbsolute(edge) ||
    (await sha256(driver)) !== requireOption(o, "driver-sha", SHA).toLowerCase() ||
    (await sha256(edge)) !== requireOption(o, "edge-driver-sha", SHA).toLowerCase()
  ) {
    throw block("DRIVER_IDENTITY", "Both existing driver binaries require approved SHA pins");
  }
  const [port, nativePort] = driverPorts(o);
  const census = io.census || processCensus;
  if ((await census()).length !== 0) {
    throw block(
      "APP_ACTIVE",
      "Planet Maker or WebDriver process is already running; no second controller started"
    );
  }
  const available = io.port || unusedPort;
  const listeners = io.listeners || listenerCensus;
  if (
    (await listeners([port, nativePort])).length > 0 ||
    !(await available(port)) ||
    !(await available(nativePort))
  ) {
    throw block("PORT_ACTIVE", "The two WebDriver ports must both be free");
  }

  const web = io.web || webdriver;
  let child = null;
  let driverLaunchError = null;
  let sessionId = null;
  let result = null;
  let deleted = false;
  try {
    child = (io.launch || spawn)(
      driver,
      ["--port", String(port), "--native-port", String(nativePort), "--native-driver", edge],
      { cwd: dirname(candidate.executable), stdio: "ignore", windowsHide: true }
    );
    // Node child-process launch errors may be emitted asynchronously. Always
    // observe them; an unhandled EventEmitter error would bypass JSON reporting.
    if (typeof child?.on === "function") {
      child.on("error", (error) => {
        driverLaunchError = error?.code || "LAUNCH_FAILED";
      });
    }
    if (!Number.isInteger(child?.pid) || child.pid < 1) {
      throw block("DRIVER_LAUNCH", "No independently owned driver PID");
    }
    let ready = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      if (driverLaunchError !== null || child.exitCode !== null) break;
      try {
        if ((await web(port, "GET", "/status", undefined, 1200)).ready === true) {
          ready = true;
          break;
        }
      } catch {
        /* Own child not ready yet. */
      }
      await sleep(250);
    }
    if (!ready) throw block("DRIVER_NOT_READY", "Owned Tauri driver did not become ready");
    const session = await web(port, "POST", "/session", {
      capabilities: {
        alwaysMatch: {
          browserName: "wry",
          "tauri:options": { application: candidate.executable }
        }
      }
    });
    sessionId = session?.sessionId;
    if (typeof sessionId !== "string" || !/^[a-z0-9_-]{1,128}$/i.test(sessionId)) {
      throw block("DRIVER_SESSION", "Invalid WebDriver session identity");
    }
    const prefix = "/session/" + sessionId;
    const url = await web(port, "GET", prefix + "/url");
    const title = await web(port, "GET", prefix + "/title");
    assertTauriDocument(url, title);
    const elements = await web(port, "POST", prefix + "/elements", {
      using: "css selector",
      value: 'section[aria-label="Local alpha help and getting started"] button.button-primary'
    });
    if (
      !Array.isArray(elements) ||
      elements.length !== 1 ||
      typeof elements[0][ELEMENT] !== "string"
    ) {
      throw fail("UI_CONTROL", "Canonical Open portable world control is missing or ambiguous");
    }
    const element = prefix + "/element/" + encodeURIComponent(elements[0][ELEMENT]);
    const [label, visible, enabled] = await Promise.all([
      web(port, "GET", element + "/text"),
      web(port, "GET", element + "/displayed"),
      web(port, "GET", element + "/enabled")
    ]);
    if (label.trim() !== "Open portable world" || visible !== true || enabled !== true) {
      throw fail("UI_CONTROL", "Open portable world control is not visible and enabled");
    }
    result = {
      source: candidate.source,
      installedSha256: candidate.installed.sha256,
      application: "PASS",
      canonicalControl: "PASS",
      nativePicker: "NOT_RUN"
    };
  } finally {
    if (sessionId) {
      try {
        await web(port, "DELETE", "/session/" + sessionId);
        deleted = true;
      } catch {
        deleted = false;
      }
    }
    if (child && child.exitCode === null && child.signalCode === null) {
      if (child.kill() === false) {
        throw block("CLEANUP_UNCERTAIN", "Owned driver could not be signalled to terminate");
      }
    }
    // Even a failed/invalid new-session response may have launched the application.
    // No silent retry may follow an unowned or uncertain process.
    if (child) {
      // A successful signal is not proof that the controller has exited.
      for (
        let attempt = 0;
        child.exitCode === null && child.signalCode === null && attempt < 12;
        attempt++
      ) {
        await sleep(250);
      }
      if (child.exitCode === null && child.signalCode === null) {
        throw block("CLEANUP_UNCERTAIN", "Owned driver exit could not be verified");
      }
      // The owned controller can exit while a separately spawned native
      // EdgeDriver survives. Check all three named processes and both reserved
      // listener ports; never terminate an unknown residual process.
      let remaining = null;
      let activeListeners = null;
      let portsClear = [false, false];
      for (let attempt = 0; attempt < 12; attempt++) {
        remaining = await census();
        activeListeners = await listeners([port, nativePort]);
        portsClear = await Promise.all([available(port), available(nativePort)]);
        if (remaining.length === 0 && activeListeners.length === 0 && portsClear.every(Boolean)) {
          break;
        }
        await sleep(250);
      }
      if (
        (sessionId && !deleted) ||
        remaining === null ||
        remaining.length !== 0 ||
        activeListeners === null ||
        activeListeners.length !== 0 ||
        !portsClear.every(Boolean)
      ) {
        throw block(
          "CLEANUP_UNCERTAIN",
          "A driver session, application/driver process or reserved port may remain; do not retry blindly"
        );
      }
    }
  }
  if (result === null) throw block("SMOKE_INCOMPLETE", "No complete UI result");
  return { ...result, cleanup: "SESSION_DELETED_AND_NO_APP_PROCESSES" };
}

const HELP = [
  "Planet Maker installed-alpha CLI (Node 24; no additional npm dependencies)",
  "Commands: help | inspect | doctor | resources | smoke | picker-cancel",
  "For inspect/doctor/smoke: --candidate-root ABS --source-sha SHA40 --installed-sha SHA256 --installer-sha SHA256",
  "smoke also requires --driver ABS --driver-sha SHA256 --edge-driver ABS --edge-driver-sha SHA256",
  "Optional for smoke/resources: --port 4457 --native-port 4458",
  "resources reads scoped Windows process/listener facts without launching anything.",
  "picker-cancel is BLOCKED until an approved native Windows semantic-action provider exists.",
  "JSON stdout; exit: 0 PASS, 1 FAIL or UNKNOWN, 2 BLOCKED; no interactive prompts."
].join("\n");

export async function execute(command, options, io = {}) {
  if (command === "help") return { status: "PASS", usage: HELP };
  if (command === "picker-cancel") {
    throw block(
      "NATIVE_ACTION_UNQUALIFIED",
      "Windows picker action provider is not qualified; no native input was sent"
    );
  }
  if (command === "resources") {
    if (Object.keys(options).some((key) => !["port", "native-port"].includes(key))) {
      throw block("INVALID_INPUT", "Resource inspection accepts only port and native-port");
    }
    const ports = driverPorts(options);
    const [processes, listeners] = await Promise.all([
      (io.census || processCensus)(),
      (io.listeners || listenerCensus)(ports)
    ]);
    const active = processes.length !== 0 || listeners.length !== 0;
    return {
      status: active ? "BLOCKED" : "PASS",
      resources: { ports, processes, listeners },
      ...(active
        ? {
            error: {
              code: "RESOURCES_ACTIVE",
              detail: "Relevant process or reserved port listener remains; review ownership"
            }
          }
        : {})
    };
  }
  const candidate = await (io.inspect || inspectCandidate)(options);
  if (command === "inspect") return { status: "PASS", candidate };
  if (command === "doctor") {
    const tools = {};
    for (const [name, flag] of [
      ["tauriDriver", "driver"],
      ["edgeDriver", "edge-driver"]
    ]) {
      tools[name] = options[flag]
        ? { sha256: await sha256(options[flag]), name: basename(options[flag]) }
        : { state: "NOT_SUPPLIED" };
    }
    return { status: "PASS", candidate, tools, driverApproval: "NOT_ESTABLISHED" };
  }
  return { status: "PASS", smoke: await smoke(options, candidate, io) };
}

export async function main(argv = process.argv.slice(2), io = {}) {
  let command = argv[0] || "help";
  let record;
  try {
    const parsed = parseArguments(argv);
    command = parsed.command;
    record = { schemaVersion: 1, command, ...(await execute(command, parsed.options, io)) };
  } catch (error) {
    record = {
      schemaVersion: 1,
      command,
      status: error instanceof AcceptanceError ? error.status : "UNKNOWN",
      error: {
        code: error instanceof AcceptanceError ? error.code : "UNEXPECTED",
        detail: String(error.message || "Unknown failure").slice(0, 240)
      }
    };
  }
  (io.output || ((text) => process.stdout.write(text + "\n")))(JSON.stringify(record));
  return record.status === "PASS" ? 0 : record.status === "BLOCKED" ? 2 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main();
}
