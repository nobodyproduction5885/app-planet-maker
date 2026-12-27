import { beforeEach, describe, expect, it } from "vitest";
import { AsyncProjectStore } from "@/lib/projects/asyncProjectStore";
import {
  browserStoragePort,
  checkedStorageRecord,
  type RawRecord,
  type RawStoragePort
} from "@/lib/platform/storage";
import { createPersistedProject } from "@/lib/projects/localProjectStore";
import { createExampleWorld } from "@/lib/projects/example";

beforeEach(() => window.localStorage.clear());
const project = (name = "World", id = "alpha-test") =>
  createPersistedProject(
    { ...createExampleWorld(), projectName: name },
    { id, now: "2026-09-07T00:00:00.000Z" }
  );
describe("asynchronous accepted store", () => {
  it("renames the current persisted content after a queued Save and never revives a deleted project", async () => {
    const store = new AsyncProjectStore(browserStoragePort());
    await store.read();
    const initial = project();
    await store.save(initial);
    const updated = structuredClone(initial);
    updated.config.tone = "New accepted tone";
    const saving = store.save(updated);
    const renaming = store.rename(initial.id, "Only the label");
    expect((await saving).ok).toBe(true);
    expect((await renaming).ok).toBe(true);
    expect((await store.read()).projects[0]).toMatchObject({
      projectName: "Only the label",
      config: { tone: "New accepted tone" }
    });
    await store.delete(initial.id);
    expect((await store.rename(initial.id, "Do not resurrect")).ok).toBe(false);
    expect((await store.read()).projects).toHaveLength(0);
  });

  it("keeps browser identities and refuses a concurrent session until explicit refresh", async () => {
    const a = new AsyncProjectStore(browserStoragePort());
    const b = new AsyncProjectStore(browserStoragePort());
    await Promise.all([a.read(), b.read()]);
    expect((await a.save(project())).ok).toBe(true);
    expect(await b.save(project("stale"))).toMatchObject({
      ok: false,
      error: expect.stringContaining("another session")
    });
    expect((await b.read()).ok).toBe(true);
    expect((await b.save(project("fresh"))).ok).toBe(true);
    const result = await b.read();
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0]?.id).toBe("alpha-test");
  });
  it("reconciles an uncertain acknowledgement by the exact committed content", async () => {
    const port = browserStoragePort();
    let attempts = 0;
    const store = new AsyncProjectStore({
      ...port,
      write: async (...args) => {
        attempts++;
        await port.write(...args);
        throw Error("READBACK_FAILED");
      }
    });
    await store.read();
    expect((await store.save(project())).ok).toBe(true);
    expect(attempts).toBe(1);
    expect((await store.read()).projects).toHaveLength(1);
  });
  it("preserves data through failure, retry and reentrant writes", async () => {
    const port = browserStoragePort();
    let fail = true;
    const store = new AsyncProjectStore({
      ...port,
      write: async (...args) => {
        if (fail) throw Error("ACCESS_DENIED");
        return port.write(...args);
      }
    });
    await store.read();
    expect((await store.save(project())).ok).toBe(false);
    expect((await port.read("library")).raw).toBeNull();
    fail = false;
    const values = await Promise.all([store.save(project("first")), store.save(project("second"))]);
    expect(values.every((r) => r.ok)).toBe(true);
    const result = await store.read();
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0]?.projectName).toBe("second");
  });
  it("fully validates backup candidates and never treats damaged canonical data as empty", async () => {
    let record: RawRecord = {
      raw: null,
      revision: "a".repeat(64),
      problem: "CORRUPT",
      backups: [
        { id: "b".repeat(64), revision: "b".repeat(64), raw: JSON.stringify([project()]) },
        { id: "c".repeat(64), revision: "c".repeat(64), raw: '[{"id":"invalid"}]' }
      ]
    };
    let writes = 0;
    const port: RawStoragePort = {
      kind: "desktop",
      maxLibraryBytes: 50_000_000,
      read: async () => structuredClone(record),
      write: async () => {
        writes++;
        throw Error();
      },
      restore: async (_slot, id, expected) => {
        expect(expected).toBe(record.revision);
        const backup = record.backups.find((b) => b.id === id)!;
        record = { raw: backup.raw, revision: backup.revision, backups: [] };
        return record;
      }
    };
    const store = new AsyncProjectStore(port);
    const read = await store.read();
    expect(read.ok).toBe(false);
    expect(read.backups).toHaveLength(1);
    expect((await store.save(project())).ok).toBe(false);
    expect(writes).toBe(0);
    expect((await store.restore("c".repeat(64))).ok).toBe(false);
    expect((await store.restore("b".repeat(64))).projects[0]?.id).toBe("alpha-test");
  });
  it("rejects malformed native acknowledgements before shared data reaches application state", () => {
    for (const value of [
      null,
      {},
      { raw: "[]", revision: 17, backups: [] },
      { raw: "[]", revision: null, backups: [{ id: "../library", raw: "[]", revision: null }] }
    ])
      expect(() => checkedStorageRecord(value, 100)).toThrow();
    expect(() =>
      checkedStorageRecord({ raw: "x".repeat(101), revision: null, backups: [] }, 100)
    ).toThrow();
    expect(checkedStorageRecord({ raw: null, revision: null, backups: [] }, 100).raw).toBeNull();
  });
});
