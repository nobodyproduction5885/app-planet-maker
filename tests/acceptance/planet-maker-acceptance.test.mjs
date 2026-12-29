import assert from "node:assert/strict";
import test from "node:test";
import {
  AcceptanceError, assertTauriDocument, main, parseArguments,
} from "../../scripts/planet-maker-acceptance.mjs";

// Supply all host observations. These tests never inspect processes or open a driver.
async function run(args, { processes = [], listeners = [] } = {}) {
  const records = [];
  const inspected = [];
  const code = await main(args, {
    census: async () => processes,
    listeners: async (ports) => {
      inspected.push(ports);
      return listeners;
    },
    output: (line) => records.push(JSON.parse(line)),
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].schemaVersion, 1);
  return { code, record: records[0], inspected };
}

test("the CLI rejects incomplete, duplicate and unknown options", () => {
  for (const flags of [
    ["--port"], ["--port", "--native-port"], ["--port", "4457", "--port", "4459"], ["--other", "1"],
  ]) {
    assert.throws(() => parseArguments(["resources", ...flags]), { code: "INVALID_INPUT" });
  }
});

test("resource checks use the two requested ports and block an occupied host", async () => {
  const flags = ["resources", "--port", "5200", "--native-port", "5201"];
  const clear = await run(flags);
  assert.equal(clear.code, 0);
  assert.equal(clear.record.status, "PASS");
  assert.deepEqual(clear.inspected, [[5200, 5201]]);
  for (const busy of [{ processes: [{ name: "fixture" }] }, { listeners: [{ port: 5200 }] }]) {
    const { code, record } = await run(flags, busy);
    assert.equal(code, 2);
    assert.equal(record.status, "BLOCKED");
    assert.equal(record.error.code, "RESOURCES_ACTIVE");
  }
});

test("invalid or identical ports stop before host inspection", async () => {
  for (const port of ["1023", "65536", "1234.5", "4458"]) {
    const { code, record, inspected } = await run(["resources", "--port", port]);
    assert.equal(code, 2);
    assert.equal(record.error.code, "DRIVER_PORT");
    assert.deepEqual(inspected, []);
  }
});

test("the picker remains blocked without a qualified native action provider", async () => {
  const { code, record } = await run(["picker-cancel"]);
  assert.equal(code, 2);
  assert.equal(record.error.code, "NATIVE_ACTION_UNQUALIFIED");
});

test("the document check requires the exact app root and title", () => {
  const title = "Planet Maker – World Studio";
  assertTauriDocument("https://tauri.localhost/", title);
  assert.throws(() => assertTauriDocument("https://example.invalid/", title),
    (error) => error instanceof AcceptanceError && error.code === "APP_ORIGIN");
  assert.throws(() => assertTauriDocument("https://tauri.localhost/", "Window caption"),
    { code: "APP_TITLE" });
});

