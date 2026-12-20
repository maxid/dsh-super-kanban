import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createKanbanService } from "../server/service.mjs";
import { SESSION_FILE_NAME } from "../server/sessions.mjs";
import { DEFAULT_SETTINGS, createEmptyState, createStore, normalizeSettingsPatch } from "../server/store.mjs";
import {
  readTaskboardExecutionSessions,
  taskboardExecutionSessionsFromLedger,
  taskboardExclusionWarning,
} from "../server/taskboard-executions.mjs";
import { request } from "./helpers/card-write-fixture.mjs";

const next = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
const IDS = ["synthetic-000", "synthetic-001", "synthetic-002"];

function ledgerTasks(ids) {
  const now = Date.now();
  return {
    schemaVersion: 1,
    revision: 1,
    tasks: ids.map((id, index) => ({
      id: "t-fixture-" + index,
      title: "Synthetic execution " + index,
      description: "",
      prompt: "",
      workspaceId: "ws-fixture",
      urgency: "normal",
      status: "in_progress",
      blocked: false,
      execution: { mode: "claim" },
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: { kind: "agent" },
      updatedBy: { kind: "agent" },
      comments: [],
      executions: [],
      ...id,
    })),
  };
}

function seed(t, { ledger, settings = {} } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "board-taskboard-exclusion-"));
  const oldHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  const now = Date.now() - 3600000;
  const file = (id) => path.join(home, "sessions", "fixture", id, SESSION_FILE_NAME);
  for (const id of IDS) {
    const ev = (type, seq, data) => ({ type, seq, time: now + seq, data });
    const events = [
      ev("session", 1, { id, createdAt: now, cwd: home }),
      ev("session/title", 2, { title: "Audit " + id }),
      ev("user/message", 3, { content: [{ type: "text", text: "Prepare detailed migration deliverables and validation tests" }] }),
      ev("turn/start", 4, { turn: 1 }),
      ev("assistant/message", 5, { message: { content: [{ type: "text", text: "Prepared a draft for review." }] } }),
      ev("turn/end", 6, { turn: 1, reason: { kind: "completed" } }),
    ];
    fs.mkdirSync(path.dirname(file(id)), { recursive: true });
    fs.writeFileSync(file(id), zlib.zstdCompressSync(Buffer.from(events.map((e) => JSON.stringify(e)).join("\n") + "\n")));
  }
  if (ledger !== undefined) {
    fs.writeFileSync(path.join(home, "dsh-taskboard.json"), typeof ledger === "string" ? ledger : JSON.stringify(ledger));
  }
  const state = createEmptyState();
  Object.assign(state.settings, { aiEnabled: false, autoScan: false, ...settings });
  createStore({ dshHome: home }).saveState(state);

  const warnings = [];
  const ctx = { get: () => undefined, logger: { info() {}, warn: (message) => warnings.push(String(message)) } };
  let service = createKanbanService({ ctx });
  const board = async () => (await request(service, "/state")).data;
  const command = (op, payload) => request(service, "/command", { op, payload });
  t.after(() => {
    try { service.stop(); } finally {
      if (oldHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = oldHome;
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 20 });
    }
  });
  async function scan(mode = "full") {
    const started = await command("scan.start", { mode });
    assert.equal(started.status, 200, JSON.stringify(started.data));
    const until = Date.now() + 25000;
    for (;;) {
      const result = await board();
      if (result.scan.state !== "running") return result;
      assert.ok(Date.now() < until, "scan completion deadline");
      await next();
    }
  }
  return { home, warnings, board, command, scan };
}

test("dsh-taskboard ledger reader extracts claim/execution sessions and fails open", () => {
  const good = taskboardExecutionSessionsFromLedger({
    schemaVersion: 1,
    tasks: [
      { claimedBy: "session-claim" },
      { executions: [{ sessionId: "session-exec" }, { other: true }] },
      { execution: { reuseSessionId: "session-reuse", autoReuseSessionId: "session-auto-reuse" } },
    ],
  });
  assert.equal(good.status, "ok");
  assert.deepEqual([...good.sessionIds].sort(), ["session-auto-reuse", "session-claim", "session-exec", "session-reuse"]);

  assert.equal(taskboardExecutionSessionsFromLedger({ schemaVersion: 2, tasks: [] }).status, "unsupported");
  assert.equal(taskboardExecutionSessionsFromLedger({ schemaVersion: 1, tasks: "nope" }).status, "invalid");
  assert.equal(taskboardExecutionSessionsFromLedger(null).status, "invalid");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "board-taskboard-read-"));
  try {
    assert.equal(readTaskboardExecutionSessions(tmp).status, "missing");
    fs.writeFileSync(path.join(tmp, "dsh-taskboard.json"), "{not json");
    assert.equal(readTaskboardExecutionSessions(tmp).status, "invalid");
    fs.writeFileSync(path.join(tmp, "dsh-taskboard.json"), JSON.stringify({ schemaVersion: 99, tasks: [] }));
    const unsupported = readTaskboardExecutionSessions(tmp);
    assert.equal(unsupported.status, "unsupported");
    assert.match(taskboardExclusionWarning(unsupported), /not supported/);
    assert.equal(taskboardExclusionWarning({ status: "ok" }), null);
    assert.match(taskboardExclusionWarning({ status: "missing" }), /missing/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("default scan skips sessions owned by dsh-taskboard executions and keeps normal sessions", async (t) => {
  const f = seed(t, {
    ledger: ledgerTasks([
      { executions: [{ sessionId: "synthetic-000" }] },
      { claimedBy: "synthetic-001" },
    ]),
  });
  const b = await f.scan("full");
  assert.deepEqual(b.tasks.map((task) => task.primarySessionId), ["synthetic-002"]);
  assert.equal(b.scan.state, "done");
  assert.equal(b.scan.manual, true);
  assert.equal(b.scan.trigger, "manual");
  assert.equal(b.scan.total, 1);
  assert.equal(DEFAULT_SETTINGS.excludeTaskboardExecutions, true);
  assert.equal(normalizeSettingsPatch({ excludeTaskboardExecutions: false }).excludeTaskboardExecutions, false);
});

test("incremental scan applies the same exclusion and the setting can restore old behaviour", async (t) => {
  const ledger = ledgerTasks([{ executions: [{ sessionId: "synthetic-000" }] }]);
  const excluded = seed(t, { ledger });
  const b1 = await excluded.scan("incremental");
  assert.equal(b1.tasks.some((task) => task.primarySessionId === "synthetic-000"), false);
  assert.equal(b1.tasks.some((task) => task.primarySessionId === "synthetic-001"), true);

  const restored = seed(t, { ledger, settings: { excludeTaskboardExecutions: false } });
  const b2 = await restored.scan("full");
  assert.equal(b2.tasks.some((task) => task.primarySessionId === "synthetic-000"), true);
  assert.deepEqual(new Set(b2.tasks.map((task) => task.primarySessionId)), new Set(IDS));
});

test("existing Super Kanban cards are retained after the session becomes excluded", async (t) => {
  const ledger = ledgerTasks([{ executions: [{ sessionId: "synthetic-000" }] }]);
  const f = seed(t, { ledger, settings: { excludeTaskboardExecutions: false } });
  const before = await f.scan("full");
  assert.equal(before.tasks.some((task) => task.primarySessionId === "synthetic-000"), true);
  const idsBefore = before.tasks.map((task) => task.id).sort();
  assert.equal((await f.command("settings.update", { patch: { excludeTaskboardExecutions: true } })).status, 200);
  const after = await f.scan("full");
  assert.deepEqual(after.tasks.map((task) => task.id).sort(), idsBefore);
  assert.equal(after.tasks.some((task) => task.primarySessionId === "synthetic-000"), true);
});

test("missing, corrupt and unknown-version dsh-taskboard ledgers warn without crashing or excluding", async (t) => {
  for (const [label, ledger, pattern] of [
    ["missing", undefined, /missing/],
    ["corrupt", "{not json", /invalid/],
    ["unknown-version", JSON.stringify({ schemaVersion: 99, tasks: [] }), /not supported/],
  ]) {
    const f = seed(t, ledger === undefined ? {} : { ledger });
    const b = await f.scan("full");
    assert.equal(b.scan.state, "done", label);
    assert.deepEqual(new Set(b.tasks.map((task) => task.primarySessionId)), new Set(IDS), label);
    assert.ok(f.warnings.some((line) => pattern.test(line)), `${label}: ${JSON.stringify(f.warnings)}`);
  }
});
