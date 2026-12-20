/**
 * Read-only bridge for INT-101: find DSH sessions that dsh-taskboard has used
 * for agent execution (or marked as its claim holder), so Super Kanban's auto
 * scan does not create a second task card for the same work.
 *
 * Nothing here writes to the dsh-taskboard ledger. A missing ledger is normal
 * (dsh-taskboard is an optional plugin) and any unreadable/invalid/unknown
 * version is fail-open: the scan continues and simply does not exclude.
 */
import fs from "node:fs";
import path from "node:path";

export const TASKBOARD_LEDGER_FILE = "dsh-taskboard.json";
export const SUPPORTED_TASKBOARD_LEDGER_SCHEMA = 1;

/**
 * Collect taskboard execution session ids from a parsed ledger record.
 * @param {unknown} doc
 * @returns {{ status: "ok" | "invalid" | "unsupported", reason?: string, sessionIds: Set<string> }}
 */
export function taskboardExecutionSessionsFromLedger(doc) {
  const empty = new Set();
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { status: "invalid", reason: "not-an-object", sessionIds: empty };
  }
  if (doc.schemaVersion !== SUPPORTED_TASKBOARD_LEDGER_SCHEMA) {
    return { status: "unsupported", reason: `schemaVersion ${String(doc.schemaVersion)}`, sessionIds: empty };
  }
  if (!Array.isArray(doc.tasks)) return { status: "invalid", reason: "tasks-not-an-array", sessionIds: empty };

  const sessionIds = new Set();
  const add = (value) => {
    if (typeof value === "string" && value.trim()) sessionIds.add(value);
  };
  for (const task of doc.tasks) {
    if (!task || typeof task !== "object") continue;
    add(task.claimedBy);
    if (Array.isArray(task.executions)) {
      for (const execution of task.executions) {
        if (execution && typeof execution === "object") add(execution.sessionId);
      }
    }
    if (task.execution && typeof task.execution === "object") {
      add(task.execution.reuseSessionId);
      add(task.execution.autoReuseSessionId);
    }
  }
  return { status: "ok", sessionIds };
}

/**
 * Read the optional dsh-taskboard ledger from a DSH home, read-only.
 * @param {string} dshHome - resolved DSH home (DSH_HOME override applied).
 * @param {{ readFileSync?: typeof fs.readFileSync }} [io]
 * @returns {{ status: "ok" | "missing" | "unreadable" | "invalid" | "unsupported", reason?: string, sessionIds: Set<string> }}
 */
export function readTaskboardExecutionSessions(dshHome, io = {}) {
  const readFileSync = io.readFileSync ?? fs.readFileSync;
  if (typeof dshHome !== "string" || !dshHome) {
    return { status: "missing", reason: "dsh-home-unavailable", sessionIds: new Set() };
  }
  const file = path.join(dshHome, TASKBOARD_LEDGER_FILE);
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { status: "missing", reason: "ledger-missing", sessionIds: new Set() };
    return { status: "unreadable", reason: String(error?.code || "read-failed"), sessionIds: new Set() };
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return { status: "invalid", reason: "invalid-json", sessionIds: new Set() };
  }
  return taskboardExecutionSessionsFromLedger(doc);
}

/** A short reason for a warning line; never includes a path or ledger content. */
export function taskboardExclusionWarning(result) {
  if (!result || result.status === "ok" || result.status === "disabled") return null;
  if (result.status === "missing") {
    return "dsh-taskboard ledger is missing; execution-session exclusion is inactive";
  }
  if (result.status === "unsupported") return `dsh-taskboard ledger version is not supported (${result.reason ?? "unknown"}); execution-session exclusion is inactive`;
  return `dsh-taskboard ledger is ${result.status} (${result.reason ?? "unknown"}); execution-session exclusion is inactive`;
}
