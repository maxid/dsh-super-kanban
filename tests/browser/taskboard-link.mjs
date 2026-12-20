import assert from "node:assert/strict";

/** INT-102: Chrome workflow — a SK drawer lists the linked dsh-taskboard task and emits its focus event. */
export async function verifyTaskboardLink(page, url) {
  await page.route("**/dsh-taskboard/state", (route) => route.fulfill({
    json: {
      schemaVersion: 1,
      revision: 1,
      tasks: [{
        id: "t-tb-link",
        title: "看板联动任务",
        status: "in_progress",
        claimedBy: "fixture-session",
        urgency: "normal",
        version: 1,
        createdAt: 1,
        updatedAt: 1,
        createdBy: { kind: "agent" },
        updatedBy: { kind: "agent" },
        comments: [],
        executions: [{ sessionId: "fixture-session", outcome: "running" }],
        execution: { mode: "claim" },
      }],
    },
  }));
  await page.setViewportSize({ width: 1320, height: 800 });
  await page.goto(url + "/?lang=zh");
  const root = page.locator('[data-super-kanban="page"]');
  const card = root.locator('.sk-card[data-task-id="t_delivery"]');
  await card.locator(".sk-card-open").press("Enter");
  const link = page.locator(".sk-drawer .sk-integration-link");
  await link.waitFor();
  assert.match(await link.innerText(), /看板联动任务/);
  const detail = await page.evaluate(() => new Promise((resolve) => {
    window.addEventListener("dsh-taskboard:focus-task", (event) => resolve(event.detail), { once: true });
    document.querySelector(".sk-integration-link")?.click();
  }));
  assert.equal(detail?.id, "t-tb-link");

  await page.unroute("**/dsh-taskboard/state");
  await page.route("**/dsh-taskboard/state", (route) => route.fulfill({ json: { tasks: [] } }));
  await page.reload();
  await card.locator(".sk-card-open").press("Enter");
  await page.locator(".sk-drawer").waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".sk-integration-link").count(), 0, "no match must not render a misleading link");
}
