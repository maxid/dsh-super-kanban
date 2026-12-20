import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../client.js", import.meta.url), "utf8");

test("the shipped floating review popover uses its content height on Safari", () => {
  const rules = [...source.matchAll(/(?:^|})\s*\.sk-floating\s*\{([^}]+)\}/gm)];
  const heights = rules.flatMap(([, declarations]) =>
    [...declarations.matchAll(/(?:^|;)\s*height\s*:\s*([^;}]+)/gi)].map(([, value]) => value.trim()),
  );
  assert.equal(heights.at(-1), "auto");
});

function loadClient(services, { snapshot, view = "attention", filters, prefs, clipboard, fetch, onState, browser, inspect = false } = {}) {
  const registrations = new Map();
  let nextState = snapshot ? { initial: null, value: snapshot } : null;
  let nextId = 0;
  const React = {
    Component: class {},
    createElement(type, props, ...children) {
      if (["LocaleBoundary", "HeaderEntry"].includes(type?.name)) return type(props);
      return { type, props, children };
    },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot(); },
    useState(initial) {
      // Seed the initial /state result without mounting polling or DOM effects.
      if (nextState && (initial === nextState.initial ||
        (Array.isArray(initial) && !initial.length && Array.isArray(nextState.initial) && !nextState.initial.length))) {
        if (nextState.skip > 0) nextState.skip -= 1;
        else {
          const { value } = nextState;
          nextState = nextState.next || null; // Optional second controlled state for a selected, reviewed batch.
          return [value, (next) => onState?.(next)];
        }
      }
      return [typeof initial === "function" ? initial() : initial, (value) => onState?.(value)];
    },
    useRef: (current) => ({ current }),
    useId: () => `id-${++nextId}`,
    useEffect() {},
    useLayoutEffect() {},
    useMemo: (calculate) => calculate(),
    useCallback: (callback) => callback,
  };
  let plugin;
  const context = {
    window: { __ModuleLoader__: { load({ factory }) { plugin = factory(() => React); } } },
    localStorage: { getItem: (key) => ({
      "dsh-super-kanban:view:page": snapshot ? view : null,
      "dsh-super-kanban:filters": filters ? JSON.stringify(filters) : null,
      "dsh-super-kanban:filters:side": filters ? JSON.stringify(filters) : null,
      "dsh-super-kanban:prefs": prefs ? JSON.stringify(prefs) : null,
    })[key] },
    navigator: { clipboard },
    document: { baseURI: "http://plugin.local/" },
    fetch, URL,
    AbortController, AbortSignal,
    setTimeout, clearTimeout,
    ...browser,
  };
  const script = inspect ? source.replace("return { apply, inject:",
    "return { apply, useBoardData, command, draftChanges, chatContext, floatingSummary, floatingReview, canAcceptTask, canAcceptReview, subscribeBoardRefresh, normalizePrefs, quickCapturePayload, " +
    "folderGlyph, folderColor, t, STATUS_META, FLOAT_TABS, displayLocale, TimelineView, shortTime, analyzeErrorToast, " +
    "markdownBlocks, renderInline, taskChatReference, ArtifactsView, artifactCatalog, artifactRowsForType, taskTools, timelineEvents, ProjectOverview, projectSnapshot, suggestedSourceScope, TaskCollection, taskCollectionRows, TaskLinks, taskPickerOptions, MaintenanceView, SettingsModal, settingsChanges, scanProgressInfo, createTaskSearch, " +
    "describePendingInteraction, collectLiveApprovals, settleInteraction, fetchToolCallDetail, PendingInteractionCard, ApprovalModal, ApprovalStrip, TaskCard, TaskDrawer, OptionPills, IdeaPad, NewTaskModal, BoardSkeleton, ContinueTaskModal, localContinuePrompt, ProjectsView, taskboardLinksForTask, taskboardExecutionSessionIds, inject:") : source;
  vm.runInNewContext(script, context, { filename: "client.js" });
  plugin.apply({
    get: (name) => name === "locale" ? services.locale || { getSnapshot: () => ({ active: "zh" }) } : services[name],
    effect() { /* no DOM in the contract test */ },
    inject(keys, start) {
      if (keys.every(key => key.split(".").reduce((value, k) => value?.[k], services) != null)) start(this);
    },
    sidebarRightTabs: { register() {} },
    slots: {
      inject(_name, register) {
        const result = register();
        if (result?.next) Array.from(result);
      },
      register(config, render) {
        registrations.set(config.name, { config, render });
      },
    },
  });
  const host = registrations.get("main").render({}).children[0].props.host;
  return { registrations, host, plugin, seedNextState: (value, initial = null, skip = 0, next = null) => { nextState = { initial, value, skip, next }; } };
}

test("timeline skips invalid dates and localizes day headings without changing their machine-readable dates", () => {
  const at = new Date(2026, 10, 24, 12).getTime();
  for (const active of ["zh", "en"]) {
    const { plugin } = loadClient({ locale: { getSnapshot: () => ({ active }) } }, { inspect: true });
    const history = [at, 1e20, "bad date"].map(time => ({ kind: "edit", at: time, by: "user" }));
    const view = plugin.TimelineView({ tasks: [{ id: "a", history }], range: "all", cutoff: 0 });
    const times = [...elements(view)].filter(node => node.type === "time");
    assert.deepEqual(times.map(node => node.props.dateTime), ["2026-11-24", new Date(at).toISOString()]);
    assert.equal(renderedText(times[0]), new Date(at).toLocaleDateString(plugin.displayLocale(), { year: "numeric", month: "long", day: "numeric" }));
    assert.equal(plugin.shortTime("invalid"), "");
    assert.equal(plugin.shortTime(String(at)), plugin.shortTime(new Date(at).toISOString()));
  }
});

test("acceptance timeline labels survive a language switch and legacy records", () => {
  for (const active of ["zh", "en"]) {
    const { plugin } = loadClient({ locale: { getSnapshot: () => ({ active }) } }, { inspect: true });
    const history = [{ action: "accept", note: "Custom note" }, { note: "确认验收" }, { note: "Accept" }]
      .map((event) => ({ ...event, kind: "status", by: "user", at: "2026-01-01" }));
    const events = plugin.timelineEvents([{ id: "t", history }], "all", 0);
    assert.equal(events.length, 3);
    for (const event of events) assert.equal(event.label, plugin.t("已验收"));
    const ambiguous = [{ action: "accept", by: "ai" }, { note: "确认验收" }, { action: "accept", by: "user", to: "in_progress" }]
      .map(event => ({ ...event, kind: "status", at: "2026-01-01" }));
    for (const event of plugin.timelineEvents([{ id: "ambiguous", history: ambiguous }], "all", 0)) {
      assert.equal(event.label, plugin.t("状态变化"), "an automatic, unknown or non-completing action is not acceptance");
    }
  }
});

function* elements(node) {
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child);
  } else if (node && typeof node === "object") {
    yield node;
    yield* elements(node.children);
  }
}

function renderedText(node) {
  if (Array.isArray(node)) return node.map(renderedText).join("");
  return typeof node === "object" && node ? renderedText(node.children) : String(node ?? "");
}

test("the main and side boards expose the shared idea pad and pending count", () => {
  const snapshot = { tasks: [], ideas: [{ id: "open", done: false }, { id: "done", done: true }] };
  for (const slot of ["main", "sidebar.right.pane.tab"]) {
    const updates = [];
    const { registrations } = loadClient({}, { snapshot, onState: (value) => updates.push(value) });
    const board = registrations.get(slot).render({}).children[0];
    const trigger = [...elements(board.type(board.props))].find((node) => node.props?.["aria-keyshortcuts"] === "I");
    assert.equal(trigger.props["aria-label"], "灵感便签（1 条待处理）");
    assert.equal(trigger.props["aria-expanded"], false);
    trigger.props.onClick();
    assert.equal(updates.pop(), true);
  }
});

test("the idea pad orders pinned notes first and task conversion submits the source revision and full text", async () => {
  const requests = [];
  const { plugin } = loadClient({}, { inspect: true, fetch: async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ ok: true, data: { id: "task" } }) };
  } });
  const idea = { id: "pinned", text: "Search offline\nKeep the original details", pinned: true, updatedAt: "revision" };
  const pad = plugin.IdeaPad({
    ideas: [{ id: "older", text: "Regular note" }, idea, { id: "completed", text: "Already done", done: true }],
    draft: "",
    onPromote: (value) => requests.push(value.id),
  });
  const buttons = [...elements(pad)].filter((node) => node.props?.className === "sk-idea-text");
  assert.deepEqual(buttons.map((node) => renderedText(node)), [idea.text, "Regular note"]);
  const promotion = [...elements(pad)].find((node) => node.props?.["aria-label"] === "将灵感转为任务");
  promotion.props.onClick();
  assert.equal(requests.shift(), idea.id);

  const modal = plugin.NewTaskModal({ idea, defaultProjectId: "project", defaultWorkspaceId: "workspace",
    projects: [{ id: "project", name: "Project" }], workspaces: [{ id: "workspace", title: "Workspace" }], pushToast() {}, onCreate() {} });
  const title = [...elements(modal)].find((node) => node.type === "input" && node.props?.["data-sk-initial-focus"]);
  assert.equal(title.props.value, "Search offline");
  const create = [...elements(modal)].find((node) => node.type === "button" && renderedText(node) === "创建任务");
  await create.props.onClick();
  const [{ op, payload }] = requests;
  assert.equal(op, "idea.promote");
  assert.equal(payload.id, idea.id);
  assert.equal(payload.expectedUpdatedAt, idea.updatedAt);
  assert.equal(payload.notes, idea.text);
  assert.equal(payload.projectId, "project");
  assert.equal(payload.workspaceId, "workspace");
});

function renderArtifactView(plugin, { tasks, tools = [], ...props }, fileType = "") {
  const catalog = plugin.artifactCatalog(tasks, tools);
  return plugin.ArtifactsView({ ...props, catalog, visible: plugin.artifactRowsForType(catalog, fileType), fileType });
}

test("artifact filtering groups mixed-case suffixes, uses the basename and preserves source actions", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const opened = [];
  const props = {
    tasks: [
      { id: "a", artifacts: [{ id: "first", path: "notes/PLAN.MD" }, { id: "second", path: "docs.v1/README" }] },
      { id: "b", artifacts: [{ id: "third", path: "docs\\reference.md" }, { id: "fourth", path: "docs/.gitignore" },
        { id: "fifth", path: "diagram.SVG" }] },
    ],
    onOpen: (id) => opened.push(id),
  };
  const view = renderArtifactView(plugin, props);
  const pills = [...elements(view)].find((node) => node.type?.name === "OptionPills" && node.props?.label === "文件类型");
  assert.ok(pills);
  const options = Array.from(pills.props.options, (item) => item.label);
  assert.deepEqual(options, ["全部类型（5）", ".md（2）", ".svg（1）", "无扩展名（2）"]);
  const filtered = renderArtifactView(plugin, props, ".md");
  const files = [...elements(filtered)].filter((node) => node.props?.artifact);
  assert.deepEqual(files.map((node) => node.props.artifact.id), ["first", "third"]);
  const sources = [...elements(filtered)].filter((node) => node.type === "button" && renderedText(node) === "来源任务");
  sources[1].props.onClick();
  assert.deepEqual(opened, ["b"]);
  assert.match(renderedText(renderArtifactView(plugin, props, ".pdf")), /当前范围没有此类型的产出/);
});

test("an artifact page mounts only 50 rows but its totals, extension search and source use the full collection", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const opened = [];
  const tasks = Array.from({ length: 80 }, (_, i) => ({ id: "a-" + i,
    artifacts: Array.from({ length: 12 }, (_, j) => ({ id: "f-" + j,
      path: i === 79 && j === 11 ? "only-one.pdf" : "doc-" + j + ".txt",
      time: 2000 - (i * 12 + j), kind: j === 0 ? "deliverable" : "file" })) }));
  const props = { tasks, onOpen: id => opened.push(id) };
  const all = renderArtifactView(plugin, props);
  const displayed = view => [...elements(view)].filter(n => n.type?.name === "ArtifactEntry");
  assert.equal(displayed(all).length, 50);
  assert.ok(displayed(all).every(n => n.props.artifact.kind === "deliverable"));
  assert.match(renderedText(all), /1–50 \/ 960/);
  const pills = [...elements(all)].find(n => n.type?.name === "OptionPills");
  assert.deepEqual(Array.from(pills.props.options, x => x.label), ["全部类型（960）", ".pdf（1）", ".txt（959）"]);
  const pdf = renderArtifactView(plugin, props, ".pdf");
  assert.deepEqual(displayed(pdf).map(n => n.props.artifact.path), ["only-one.pdf"]);
  [...elements(pdf)].find(n => n.type === "button" && renderedText(n) === "来源任务").props.onClick();
  assert.deepEqual(opened, ["a-79"]);
});

test("task search reuses saved fields and picks up live paths, task IDs, and checklist text", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const match = plugin.createTaskSearch();
  let reads = 0;
  const task = { id: "work-201", primarySessionId: "native-303", sessionContext: { title: "Design review" }, subtasks: [{ text: "核对告警" }], evidence: [{ get text() { reads++; return "Deployment log"; }, quote: "Retry the green build" }] };
  assert.equal(match(task, []), true);
  assert.equal(reads, 0);
  assert.equal(match(task, ["work-201", "核对告警", "deployment"]), true);
  assert.equal(match({ ...task, writeOverlap: { path: "/tmp/current.md" } }, ["current.md"]), true);
  assert.equal(match(task, ["current.md"]), false);
  assert.equal(match(task, ["green build", "design review", "native-303"]), true);
  assert.equal(reads, 1);
  assert.equal(plugin.createTaskSearch()({ ...task, evidence: [{ text: "Updated record" }] }, ["updated"]), true);
});

test("a global board with only older results can open history without clearing search", () => {
  const historical = { id: "old", title: "Historical item", status: "backlog", origin: "auto",
    lastActivityAt: Date.now() - 20 * 86400000 };
  const updates = [];
  const { registrations } = loadClient({}, { snapshot: { tasks: [historical] }, view: "board",
    filters: { query: "historical", activity: "recent" }, onState: (value) => updates.push(value) });
  const board = registrations.get("main").render({}).children[0];
  const view = board.type(board.props);
  const empty = [...elements(view)].find((node) => node.type?.name === "TaskEmptyState");
  assert.ok(empty);
  const action = [...elements(empty.type(empty.props))].find((node) => node.type === "button" && renderedText(node) === "查看历史任务（1）");
  assert.ok(action);
  action.props.onClick();
  assert.deepEqual({ ...updates.at(-1)({ query: "historical", activity: "recent" }) }, { query: "historical", activity: "history" });
});

test("import suggests an exact directory shared by tools and leaves ambiguous projects for the user to choose", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const projects = [{ id:"one" }, { id:"two" }, { id:"old", archived:true }];
  const connections = [
    { directory:"/demo/alpha", tool:"codex", scope:"project:one" },
    { directory:"/other/alpha", tool:"opencode", scope:"project:two" },
    { directory:"/demo/alpha", tool:"opencode", scope:"project:old" },
  ];
  const suggest = (tool, ws = []) => plugin.suggestedSourceScope("/demo/alpha", tool, connections, projects, ws);
  assert.equal(suggest("opencode"), "project:one");
  connections.push({ directory:"/demo/alpha", tool:"claude", scope:"project:two" });
  assert.equal(suggest("opencode"), "");
  const duplicateWorkspaces = ["a", "b"].map((id) => ({ id, path:"/demo/alpha/" }));
  assert.equal(suggest("opencode", duplicateWorkspaces), "");
  connections.push({ directory:"/demo/alpha/", tool:"opencode", scope:"ws:b" });
  assert.equal(suggest("opencode", duplicateWorkspaces), "ws:b");
  assert.equal(suggest("opencode", [{ id:"ws", path:"/demo/alpha" }]), "ws:ws");
  assert.equal(suggest("codex"), "project:one");
  assert.equal(suggest(["codex","claude"]), "");
  assert.equal(suggest(["codex","opencode"]), "project:one");
});

test("a mixed task keeps DSH membership and each tool shows its own events and files", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const now = Date.now();
  const task = { id: "mixed", hasDshSource: true,
    artifacts: [{ id:"dsh-file", path:"dsh.md" }],
    evidence: [{ time:now, kind:"deliverable", text:"DSH evidence" }],
    externalRefs: [{ tool:"codex", nativeId:"c", at:now, title:"Codex activity" },
      { tool:"opencode", nativeId:"o", at:now, title:"OpenCode activity" }],
    localFiles: [{ id:"local-file", tool:"opencode", name:"results.txt", modified:now }],
  };
  const idsFor = (tool) => [...elements(renderArtifactView(plugin, { tasks:[task], tools:tool ? [tool] : [] }))]
    .flatMap((node) => node.props?.file || node.props?.artifact || []).map((file) => file.id).sort();
  assert.deepEqual(idsFor(""), ["dsh-file", "local-file"]);
  assert.deepEqual(idsFor("opencode"), ["local-file"]);
  assert.deepEqual(idsFor("dsh"), ["dsh-file"]);
  assert.deepEqual(idsFor("codex"), []);
  assert.deepEqual(Array.from(plugin.timelineEvents([task], "all", 0, ["codex"]), (event) => event.detail), ["Codex activity"]);
  assert.deepEqual(Array.from(plugin.timelineEvents([task], "all", 0, ["dsh"]), (event) => event.detail), ["DSH evidence"]);
  const combined = plugin.timelineEvents([task], "all", 0, ["codex","opencode"]);
  assert.deepEqual(Array.from(combined, (e) => e.detail).sort(), ["Codex activity","OpenCode activity"]);
  task.externalRefs = [];
  assert.deepEqual(Array.from(plugin.taskTools(task)), ["dsh","opencode"]);
});

test("board shows first scan phase progress and a direct route to organize new tasks", () => {
  const running = loadClient({}, { snapshot: { tasks: [], scan: {
    state: "running", phase: "ai", first: true, total: 80, processed: 80, aiBudget: 12, aiBudgetUsed: 3,
  } }, view: "board" }).registrations.get("main").render({}).children[0];
  const view = running.type(running.props);
  const progress = [...elements(view)].find((node) => node.type === "progress");
  assert.equal(progress.props.value, 3);
  assert.equal(progress.props.max, 12);
  assert.match(renderedText(view), /首次扫描.*AI 研判 3\/12.*取消扫描/);
  assert.doesNotMatch(renderedText(view), /扫描近期会话/);

  const changes = [];
  const done = loadClient({}, { snapshot: { tasks: [], scan: {
    state: "done", first: true, newTasks: 8, startedAt: "scan-id", finishedAt: "finished", resultKind: "complete",
  } }, view: "board", onState: (value) => changes.push(value) }).registrations.get("main").render({}).children[0];
  const organize = [...elements(done.type(done.props))].find((node) => node.type === "button" && renderedText(node) === "查看明细");
  assert.ok(organize);
  organize.props.onClick();
  assert.ok(changes.includes("scan-id"));
});

test("list selection discards hidden IDs and select-all works from a partial selection", () => {
  const changes = [];
  const { plugin, seedNextState } = loadClient({}, { inspect: true, onState: (value) => changes.push(value) });
  const tasks = [{ id: "a", title: "A", createdAt:"start-a" }, { id: "b", title: "B" }, { id: "c", title: "C" }];
  seedNextState([{id:"hidden", createdAt:null}, {id:"a", createdAt:"start-a"}], []);
  const nodes = [...elements(plugin.TaskCollection({
    mode: "list", tasks, signals: new Map(), taskActions: { handlers: () => ({}), button: () => null },
  }))];
  const selectAll = nodes.find((node) => node.type === "button" && renderedText(node) === "全选");
  assert.equal(selectAll.props.disabled, false);
  selectAll.props.onClick();
  assert.deepEqual(Array.from(changes.pop(), c=>[c.id, c.createdAt]).sort(), [["a","start-a"],["b",null],["c",null]]);
  const selectB = nodes.find((node) => node.type === "input" && node.props["aria-label"] === "选择 B");
  selectB.props.onChange({ target: { checked: true } });
  assert.deepEqual(Array.from(changes.pop(), c=>[c.id, c.createdAt]).sort(), [["a","start-a"],["b",null]]);
});

test("drawer order follows filtered workspaces, parent tasks and due dates", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const tasks = [
    { id: "child", workspaceId: "w", attention: "review", pinned: true, dueDate: "2026-12-05", relations: [{ type: "parent", taskId: "parent" }] },
    { id: "other", workspaceId: "s", attention: "acceptance", priority: "P1", dueDate: "2026-12-10" },
    { id: "parent", workspaceId: "w", attention: "review" },
    { id: "complete", workspaceId: "s", status: "done", pinned: true },
    { id: "hidden", workspaceId: "s", archived: true, attention: "review" },
  ];
  const ids = (mode, preset) => Array.from(plugin.taskCollectionRows(tasks, mode, preset, new Map(), new Date(2026, 11, 8)).rows, (task) => task.id);
  assert.deepEqual(ids("list", "review"), ["child", "other", "parent"]);
  assert.deepEqual(ids("hierarchy", "review"), ["other", "parent", "child"]);
  assert.deepEqual(ids("schedule", ""), ["child", "other", "parent"]);
  assert.deepEqual(ids("schedule", "due"), ["child"]);
});

test("relation and merge pickers bound their option lists and find distant exact IDs", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const tasks = Array.from({ length: 10000 }, (_, i) => ({ id: "demo-" + i, title: "Card " + i }));
  const chosen = tasks.at(-1);
  const first = plugin.taskPickerOptions(tasks, tasks[0].id, "", chosen);
  assert.equal(first.options.length, 51);
  assert.equal(first.more, true);
  assert.equal(first.options[0], chosen);
  const found = plugin.taskPickerOptions(tasks, tasks[0].id, "demo-9999", null);
  assert.deepEqual(Array.from(found.options), [chosen]);
  assert.equal(found.more, false);
  const missing = plugin.taskPickerOptions(tasks, tasks[0].id, "unmatched", chosen);
  assert.ok(missing.empty);
  assert.deepEqual(Array.from(missing.options), [chosen]);
});

test("selecting a linked session as the merge source focuses the merge picker", () => {
  const changes = [];
  const { plugin, seedNextState } = loadClient({}, { inspect: true, onState: (value) => changes.push(value) });
  const task = { id: "target", title: "Target", sessions: [] };
  const source = { id: "source", title: "Source", sessions: [{ id: "linked" }] };
  const props = { task, tasks: [task, source] };
  const closed = plugin.TaskLinks(props);
  assert.equal(closed.children[1], null);
  closed.props.onToggle({ currentTarget: { open: true } });
  assert.equal(changes.pop(), true);
  seedNextState(true, false);
  const body = plugin.TaskLinks(props).children[1];
  seedNextState({ total: 1, sessions: [{ id: "linked", title: "A source session" }] });
  const view = body.type(body.props);
  const merge = [...elements(view)].find((node) => node.props?.["aria-label"] === "合并到当前任务");
  const picker = [...elements(merge)].find((node) => node.type === "select");
  let focused = false;
  picker.props.ref.current = { focus() { focused = true; } };
  const linkAction = [...elements(view)].find((node) => node.type === "button" && renderedText(node) === "选为合并来源");
  linkAction.props.onClick();
  assert.equal(changes.pop(), "source");
  assert.equal(focused, true);
});

function renderAttention(tasks, statuses, opens = [], writeOverlaps = []) {
  const { registrations } = loadClient({ uiWorkspace: { openSession: (id) => opens.push(id) } }, { snapshot: { tasks, writeOverlaps } });
  const slot = registrations.get("main");
  const root = slot.render(statuses ? { useSessionStatus: (select) => select(statuses) } : {}).children[0];
  const board = statuses ? root.type(root.props) : root;
  const view = board.type(board.props);
  const collection = [...elements(view)].find((node) => node.props?.mode === "attention");
  return { view, rows: collection.type(collection.props) };
}

test("new-session preparation uses the exact DSH workspace callback and keeps existing drafts", async () => {
  const seen = [];
  const { host } = loadClient({
    uiWorkspace: {
      async openWorkspace(workspaceId, prepare) {
        seen.push(workspaceId);
        prepare("new-session");
      },
    },
    sessions: { binding: (id) => ({ id }) },
    conversation: { input: { requestDraftInitialization(binding, options) {
      seen.push(binding.id, options.prompt, options.whenDraftExists);
      return "preserved";
    } } },
  });
  const placement = await host.prepareSession("workspace", "Draft text");
  assert.equal(placement.sessionId, "new-session");
  assert.equal(placement.result, "preserved");
  assert.deepEqual(seen, ["workspace", "new-session", "Draft text", "keep"]);
});

test("superseded workspace navigation cannot report a placed draft", async () => {
  const { host } = loadClient({
    uiWorkspace: { async openWorkspace() {} },
    sessions: { binding: () => { throw new Error("no session was opened"); } },
    conversation: { input: { requestDraftInitialization() {} } },
  });
  assert.equal((await host.prepareSession("workspace", "Draft text")).reason, "superseded");
});

test("artifact preview enters its source session from the global panel and preserves session scope for absolute paths", async () => {
  const opened = [];
  let mounted;
  const { host } = loadClient({
    uiWorkspace: { openSession(id) { mounted = id; } },
    sidebarRight: {
      mounted: { getSnapshot: () => mounted },
      screen: () => mounted ? { sessionId: mounted } : undefined,
      openResource(address) {
        if (!mounted) throw new Error("sidebarRight: no session surface is mounted");
        opened.push(address);
      },
    },
  });
  assert.equal(await host.openResource("delivery", "/checkout with space/report #1.md"), true);
  assert.equal(mounted, "delivery");
  assert.deepEqual(opened, ["dsh-resource://file/session/delivery//checkout%20with%20space/report%20%231.md"]);
  assert.equal(await host.openResource("other", "\ud800broken.md"), false);
  assert.equal(await host.openResource("other", "bad\0file"), false);
  assert.equal(mounted, "delivery", "malformed preview paths must not change the selected session");
  assert.equal(await host.openResource("import:delivery", "C:\\reports\\a:b #?.md"), true);
  assert.equal(opened.at(-1), "dsh-resource://file/session/import:delivery/C:/reports/a:b%20%23%3F.md");
});

test("artifact previews wait for their own sidebar and the latest request wins", async () => {
  const opens = [];
  const resources = [];
  let mounted = "unrelated";
  const { host } = loadClient({
    uiWorkspace: { openSession: (id) => opens.push(id) },
    sidebarRight: {
      mounted: { getSnapshot: () => mounted },
      screen: () => ({ sessionId: mounted }),
      openResource: (address) => resources.push([mounted, address]),
    },
  });
  const first = host.openResource("first", "first.md");
  const second = host.openResource("second", "docs/second.md");
  setTimeout(() => { mounted = "second"; }, 125);
  assert.deepEqual(await Promise.all([first, second]), [false, true]);
  assert.deepEqual(opens, ["first", "second"]);
  assert.deepEqual(resources, [["second", "dsh-resource://file/session/second/docs/second.md"]]);
});

test("desktop file actions use DSH's verified open and reveal RPCs with a bounded signal", async () => {
  const seen = [];
  const { host } = loadClient({ remote: {
    session: {
      canOpenWorkspacePath: async (...args) => ({ ok: args.length === 0, value: true }),
      async openWorkspacePath(request, signal) {
        assert.ok(signal instanceof AbortSignal);
        seen.push({ ...request });
        return { ok: true, value: { opened: request.path !== "/missing.md" } };
      },
    },
    workspaceFiles: {
      async stat(sessionId, path, signal) {
        assert.ok(signal instanceof AbortSignal);
        seen.push([sessionId, path]);
        return { ok: sessionId === "linked-source", value: { absolutePath: "/real/worktree/report #1.md" } };
      },
    },
  } });
  assert.equal(await host.canOpenNativeFile(), true);
  assert.equal(await host.openNativeFile("C:\\docs\\report #1.md", "open"), true);
  assert.equal(await host.openNativeFile("/checkout/report #1.md", "reveal"), true);
  assert.equal(await host.openNativeFile("report.md", "reveal"), false);
  assert.equal(await host.openNativeFile("/missing.md", "open"), false);
  assert.equal(await host.openNativeFile("/alias/report #1.md", "reveal", "linked-source"), true);
  assert.equal(await host.openNativeFile("/alias/report #1.md", "open", "invalid-source"), false);
  assert.deepEqual(seen, [
    { path: "C:\\docs\\report #1.md" }, { path: "/checkout/report #1.md", action: "reveal" }, { path: "/missing.md" },
    ["linked-source", "/alias/report #1.md"], { path: "/real/worktree/report #1.md", action: "reveal" }, ["invalid-source", "/alias/report #1.md"],
  ]);
  assert.equal(await loadClient({}).host.canOpenNativeFile(), false);
});

test("artifact menus preserve the file name and complete host path even when a file disappears", async () => {
  const copied = [];
  const path = "C:\\worktree\\docs\\完整交付报告 #1.md";
  const { registrations, seedNextState } = loadClient({}, {
    snapshot: { tasks: [{ id: "task", title: "发布", workspaceTitle: "发布工作区", primarySessionId: "origin", status: "done",
      artifacts: [{ id: "a1", name: "显示名称", path: "docs/完整交付报告 #1.md", absPath: path, missing: true }] }] },
    view: "artifacts", clipboard: { async writeText(value) { copied.push(value); } },
  });
  const board = registrations.get("main").render({}).children[0];
  const artifacts = [...elements(board.type(board.props))].find((node) => node.type?.name === "ArtifactsView");
  const entry = [...elements(artifacts.type(artifacts.props))].find((node) => node.type?.name === "ArtifactEntry");
  seedNextState({ trigger: { isConnected: false } });
  const row = entry.type({ ...entry.props, desktopFiles: true, pushToast() {} });
  assert.equal(row.props.title, `发布工作区\n${path}\n文件不可用`);
  assert.equal(row.children[0].props.disabled, true);
  const popup = row.children.find((node) => node?.type?.name === "QuickMenu");
  const items = popup.props.items.filter((item) => item?.run);
  assert.deepEqual(Array.from(items.filter((item) => item.disabled), (item) => item.label), ["在 DSH 中预览", "用默认应用打开", "在文件管理器中显示"]);
  await items.find((item) => item.label === "复制文件名").run();
  await items.find((item) => item.label === "复制完整路径").run();
  assert.deepEqual(copied, ["完整交付报告 #1.md", path]);
  const previews = [];
  const available = entry.type({ ...entry.props, artifact: { ...entry.props.artifact, missing: false },
    host: { openResource(...args) { previews.push(args); return true; } } });
  await available.children[0].props.onClick();
  assert.deepEqual(previews, [["origin", path]], "a moved workspace must not redirect the preview to a same-named file");
});

test("the main toolbar keeps views and filters in one row and scan details in the scan tooltip", () => {
  const { registrations } = loadClient({}, { snapshot: { tasks: [], scan: { state: "done", message: "扫描完成，低价值跳过 1" } } });
  const board = registrations.get("main").render({}).children[0];
  const view = board.type(board.props);
  const toolbar = [...elements(view)].find((node) => node.props?.className === "sk-slimbar");
  assert.ok([...elements(toolbar)].some((node) => node.props?.["aria-label"] === "任务视图"));
  assert.ok([...elements(toolbar)].some((node) => node.type === "select" && node.props?.["aria-label"] === "按工作区或自建项目筛选"));
  assert.ok([...elements(toolbar)].some((node) => node.type === "select" && node.props?.["aria-label"] === "任务时间范围"));
  const scan = [...elements(view)].find((node) => node.props?.["aria-label"] === "扫描会话");
  assert.match(scan.props["data-sk-tip"], /低价值跳过 1/);
  assert.doesNotMatch(renderedText(view), /低价值跳过 1/);
});

test("a long column renders one page at a time, clamps a shortened last page, and keeps the completed count when collapsed", () => {
  const tasks = Array.from({ length: 64 }, (_, index) => ({ id: `task-${index}`, title: `任务 ${index}`, status: "done" }));
  const { registrations, seedNextState } = loadClient({}, { snapshot: { tasks }, view: "board" });
  const board = registrations.get("main").render({}).children[0];
  const column = [...elements(board.type(board.props))].find((node) => node.type?.name === "Column" && node.props.status === "done");
  const page = [...elements(column.type(column.props))].find((node) => node.type?.name === "ColumnCards");
  const cards = (view) => [...elements(view)].filter((node) => node.type?.name === "TaskCard");
  assert.equal(cards(page.type(page.props)).length, 30);
  seedNextState(2, 0);
  assert.equal(cards(page.type(page.props)).length, 4);
  seedNextState(2, 0);
  const shortened = page.type({ ...page.props, tasks: page.props.tasks.slice(0, 32) });
  assert.equal(cards(shortened).length, 2);
  assert.match(renderedText(shortened), /31–32 \/ 32/);
  const collapsed = column.type({ ...column.props, collapsed: true });
  assert.equal([...elements(collapsed)].some((node) => node.type?.name === "ColumnCards"), false);
  const toggle = [...elements(collapsed)].find((node) => node.props?.className === "sk-col-toggle");
  assert.equal(toggle.props["aria-expanded"], false);
  assert.match(toggle.props["aria-label"], /64 项/);
});

test("column paging keeps its original layout and only repairs keyboard focus at either edge", () => {
  const tasks = Array.from({ length: 64 }, (_, i) => ({ id: "pager-" + i, title: "Task " + i, status: "done" }));
  const document = { body: {}, baseURI: "http://plugin.local/" }, frames = [];
  const { registrations, seedNextState } = loadClient({}, { snapshot: { tasks }, view: "board",
    browser: { document, requestAnimationFrame: cb => frames.push(cb) } });
  const board = registrations.get("main").render({}).children[0];
  const col = [...elements(board.type(board.props))].find(n => n.type?.name === "Column" && n.props.status === "done");
  const page = [...elements(col.type(col.props))].find(n => n.type?.name === "ColumnCards");
  const run = (current, back, detail, shouldSchedule, focusMoved = false) => {
    seedNextState(current, 0);
    const nav = [...elements(page.type(page.props))].find(n => n.type === "nav");
    assert.equal(nav.props.className, "sk-column-pager"); // The column must not inherit sticky collection layout.
    const buttons = [...elements(nav)].filter(n => n.type === "button");
    const opposite = { focus() { document.activeElement = this; } };
    const trigger = { parentElement: { isConnected: true, querySelector: () => opposite } };
    document.activeElement = trigger;
    buttons[back ? 0 : 1].props.onClick({ detail, currentTarget: trigger });
    assert.equal(frames.length, shouldSchedule ? 1 : 0);
    if (shouldSchedule) {
      const other = {};
      document.activeElement = focusMoved ? other : document.body;
      frames.shift()();
      assert.equal(document.activeElement, focusMoved ? other : opposite);
    }
  };
  run(0, false, 0, false); // Middle page: continuing forward keeps the same control.
  run(1, false, 0, true);  // Last page via keyboard: return path is focusable.
  run(1, true, 0, true);   // Symmetric when returning to page one.
  run(1, false, 1, false); // Pointer navigation never moves focus to the opposite button.
  run(1, true, 0, true, true); // A deliberate focus move before paint wins.
});

test("a collapsed column accepts a task dragged on the board and ignores external text drops", () => {
  const task = { id: "dragged", title: "交付", status: "backlog" };
  const { registrations } = loadClient({}, { snapshot: { tasks: [task] }, view: "board" });
  const board = registrations.get("main").render({}).children[0];
  const columns = [...elements(board.type(board.props))].filter((node) => node.type?.name === "Column");
  const source = columns.find((node) => node.props.status === "backlog");
  const page = [...elements(source.type(source.props))].find((node) => node.type?.name === "ColumnCards");
  const card = [...elements(page.type(page.props))].find((node) => node.type?.name === "TaskCard");
  const transfer = new Map([["text/plain", task.id]]);
  const drops = [];
  const target = columns.find((node) => node.props.status === "done");
  const view = target.type({ ...target.props, draggingId: task.id, collapsed: true, onDropTask: (...args) => drops.push(args) });
  const event = { preventDefault() {}, dataTransfer: { getData: (type) => transfer.get(type), setData: (type, id) => transfer.set(type, id) } };
  view.props.onDrop(event);
  assert.deepEqual(drops, []);
  card.type(card.props).props.onDragStart(event);
  view.props.onDrop(event);
  assert.deepEqual(drops, [[task.id, "done"]]);
});

test("the conversation shortcut passes the scoped session through sidebar navigation", () => {
  const opens = [];
  const { registrations } = loadClient({ sidebarRight: {
    openTab(kind, options) { opens.push([kind, options.params.sessionId]); },
  } });
  const header = registrations.get("conversation.session.header.utilities");
  const headerView = header.render({ sessionId: "selected-session" });
  [...elements(headerView)].find((node) => node.props?.["aria-label"] === "打开右侧看板").props.onClick();
  assert.deepEqual(opens, [["super-kanban", "selected-session"]]);
  const sidebar = registrations.get("sidebar.right.pane.tab");
  const view = sidebar.render({ useTabInfo: () => ({ tab: { navigation: { params: { sessionId: "selected-session" } } } }) });
  assert.equal(view.children[0].props.sessionId, "selected-session");
});

test("the conversation header can open all surfaces and remember its preferred target", async () => {
  const seen = [];
  const { registrations, seedNextState } = loadClient({ layout: { selectPanel: (id) => seen.push(id) } },
    { prefs: { sideEntry: false } });
  const header = registrations.get("conversation.session.header.utilities");
  const first = header.render({ sessionId: "session" });
  const button = [...elements(first)].find((node) => node.props?.["aria-label"] === "打开全局看板");
  button.props.onClick();
  assert.equal([...elements(first)].find((node) => node.props?.["aria-label"] === "切换看板形态").props["aria-expanded"], false);
  seedNextState({ trigger: {} }, false);
  const expanded = header.render({ sessionId: "session" });
  const menu = [...elements(expanded)].find((node) => node.type?.name === "QuickMenu");
  const items = Array.from(menu.props.items).filter((item) => item !== "divider");
  assert.deepEqual(items.map((item) => item.id), ["page", "side", "float", "chat", "entry"]);
  assert.equal(items[0].label, "全局看板（默认）");
  await items.find((item) => item.id === "float").run();
  assert.deepEqual(seen, ["super-kanban"]);
  const next = header.render({});
  assert.ok([...elements(next)].some((node) => node.props?.["aria-label"] === "打开悬浮看板"));
  const overlay = registrations.get("shell.overlay").render({});
  assert.equal(overlay.children[0].type(overlay.children[0].props).props.open, true);
  // The header menu opens quick chat in the overlay without any board being mounted.
  items.find((item) => item.id === "chat").run();
  const chat = overlay.children[1].type(overlay.children[1].props);
  assert.equal(chat.props.request.sessionId, "session");
});

test("stored preferences from 0.9 gain the persistent launcher while explicit v2 choices are kept", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const legacy = plugin.normalizePrefs({ surface: "page", floatEnabled: false, floatStyle: "bar", floatSummaries: ["running"], floatHideEmpty: true });
  assert.deepEqual(
    [legacy.surface, legacy.floatEnabled, legacy.floatStyle, legacy.floatHideEmpty, Array.from(legacy.floatSummaries)],
    ["page", true, "badge", false, ["acceptance", "attention", "running"]]);
  const configured = plugin.normalizePrefs({ floatEnabled: true, floatStyle: "bar", floatPosition: "left", floatSummaries: ["running"] });
  assert.deepEqual([configured.floatStyle, configured.floatPosition, Array.from(configured.floatSummaries)], ["bar", "left", ["running"]]);
  const current = plugin.normalizePrefs({ version: 2, floatEnabled: false, floatHideEmpty: true, floatOffset: 120.4, floatSize: "large", floatPinned: true });
  assert.deepEqual(
    [current.floatEnabled, current.floatHideEmpty, current.floatOffset, current.floatSize, current.floatPinned],
    [false, true, 120, "large", true]);
  assert.equal(plugin.normalizePrefs({ version: 2, floatOffset: -5, floatSize: "huge" }).floatOffset, 0);
  const hidden = loadClient({}, { prefs: { version: 2, floatEnabled: false } });
  const entry = hidden.registrations.get("shell.overlay").render({}).children[0];
  assert.equal(entry.type(entry.props), null);
});

test("only one board surface shows at a time", async () => {
  const seen = [];
  let active = "super-kanban";
  const tab = { id: "tab-1", kind: "super-kanban" };
  const { host, registrations } = loadClient({
    layout: {
      selectPanel: (id) => { seen.push(["panel", id]); active = id; },
      panelInfo: { getSnapshot: () => ({ activePanelId: active }), subscribe: () => () => {} },
    },
    sidebarRight: {
      active: () => tab,
      close: (id) => seen.push(["close", id]),
      openTab: (kind, options) => seen.push(["tab", kind, options?.params?.sessionId]),
    },
  });
  const floating = () => {
    const entry = registrations.get("shell.overlay").render({}).children[0];
    return entry.type(entry.props);
  };
  // Floating leaves the global board and closes the docked board tab, never another tab.
  assert.equal(host.openSurface("float"), true);
  assert.deepEqual(seen, [["panel", null], ["close", "tab-1"]]);
  assert.equal(floating().props.open, true);
  tab.kind = "terminal";
  seen.length = 0;
  host.openSurface("float");
  assert.deepEqual(seen, []);
  // Opening either docked surface collapses the floating panel.
  assert.equal(await host.openSurface("side", "session"), true);
  assert.equal(floating().props.open, false);
  host.openSurface("float");
  assert.equal(host.openSurface("page"), true);
  assert.equal(floating().props.open, false);
  assert.deepEqual(seen.at(-1), ["panel", "super-kanban"]);
  // While the global board is on screen the launcher steps aside.
  const panel = floating();
  assert.equal(panel.type(panel.props), null);
});

test("a sidebar handoff waits for the intended mounted session and never steals another navigation", async () => {
  let panel = "super-kanban", retained, mounted, controller, reject = false;
  const panels = [], tabs = [], listeners = new Set();
  const observe = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };
  const updateMount = id => { mounted = id; for (const cb of listeners) cb(); };
  const layout = {
    panelInfo: { getSnapshot: () => ({ activePanelId: panel }) },
    beginNavigation() { controller?.abort(); controller = new AbortController(); return controller.signal; },
    selectPanel(id) { controller?.abort(); panels.push(id); panel = id; },
  };
  const { host } = loadClient({ layout, sessions: { list: { getSnapshot: () => ({
    phase: "ready", byId: retained ? { [retained]: { id: retained, retainedBy: { mainView: 1 } } } : {},
  }) } }, sidebarRight: {
    mounted: { getSnapshot: () => mounted, subscribe: observe },
    screen: () => ({ sessionId: "stale-private-field" }),
    openTab(kind, options) {
      assert.equal(kind, "super-kanban"); assert.equal(options.params.sessionId, mounted);
      if (reject) throw new Error("tab type unavailable");
      tabs.push(mounted);
    },
  } });
  assert.equal(host.currentSession(), null, "the public mount overrides a stale private field");
  assert.equal(await host.openSurface("side", null, "page"), false);
  assert.deepEqual(panels, [], "no conversation means no layout change");
  retained = "a";
  const delayed = host.openSurface("side", null, "page");
  assert.equal(panel, null); assert.deepEqual(tabs, []);
  updateMount("a");
  assert.equal(await delayed, true); assert.deepEqual(tabs, ["a"]); assert.equal(listeners.size, 0);
  assert.equal(host.currentSession(), "a");
  host.openPage(); updateMount(null);
  const superseded = host.openSurface("side", null, "page");
  layout.selectPanel("user-picked-a-different-panel");
  updateMount("a");
  assert.equal(await superseded, null); assert.deepEqual(tabs, ["a"]); assert.equal(panel, "user-picked-a-different-panel");
  host.openPage(); updateMount(null);
  const changedSession = host.openSurface("side", null, "page");
  retained = "b"; updateMount("b");
  assert.equal(await changedSession, null); assert.deepEqual(tabs, ["a"]); assert.equal(panel, null);
  host.openPage(); reject = true;
  assert.equal(await host.openSurface("side", null, "page"), false);
  assert.equal(panel, "super-kanban", "a permanent host error restores the original board");
  assert.deepEqual(tabs, ["a"]); assert.equal(listeners.size, 0);
});

test("a failed conversation-header choice leaves the current surface and default unchanged", async () => {
  let switches = 0;
  const { registrations, seedNextState } = loadClient({ layout: { selectPanel: () => { switches++; } } },
    { prefs: { version: 2, surface: "page" } });
  const header = registrations.get("conversation.session.header.utilities");
  seedNextState({ trigger: {} }, false);
  const expanded = header.render({ sessionId: "s" });
  const side = [...elements(expanded)].find(n => n.type?.name === "QuickMenu").props.items.find(i => i?.id === "side");
  await side.run();
  assert.equal(switches, 0);
  assert.ok([...elements(header.render({}))].some(n => n.props?.["aria-label"] === "打开全局看板"));
  const entry = registrations.get("shell.overlay").render({}).children[0];
  const panel = entry.type(entry.props), tree = panel.type(panel.props);
  const notice = [...elements(tree)].find(n => n.props?.className === "sk-float-notice");
  assert.match(renderedText(notice), /请先打开一个会话/);
  assert.doesNotMatch(renderedText(notice), /撤销/);
});

test("the launcher menu hides the entry with an undo and the floating panel offers every category", async () => {
  const requests = [];
  const task = { id: "owner", title: "当前会话的任务", status: "in_progress", workspaceId: "ws-1", workspaceTitle: "工作区一",
    projectId: "p-1", primarySessionId: "current", lastActivityAt: Date.now() };
  const services = { sidebarRight: { screen: () => ({ sessionId: "current" }) } };
  const menuClient = loadClient(services, {});
  menuClient.seedNextState({ trigger: {} }, false);
  const closed = menuClient.registrations.get("shell.overlay").render({}).children[0];
  const closedPanel = closed.type(closed.props);
  const closedView = closedPanel.type(closedPanel.props);
  const menu = [...elements(closedView)].find((node) => node.type?.name === "QuickMenu");
  const labels = Array.from(menu.props.items).filter((item) => item && item !== "divider").map((item) => item.label);
  assert.deepEqual(labels, ["展开悬浮看板", "打开右侧看板", "打开全局看板", "快聊", "移到左侧", "隐藏悬浮入口"]);
  Array.from(menu.props.items).find((item) => item?.label === "隐藏悬浮入口").run();
  const afterHide = menuClient.registrations.get("shell.overlay").render({}).children[0];
  const notice = afterHide.type(afterHide.props);
  const noticeView = notice.type(notice.props);
  const hasLauncher = (view) => [...elements(view)].some((node) => node.props?.className?.includes?.("sk-float-trigger"));
  assert.equal(hasLauncher(noticeView), false);
  [...elements(noticeView)].find((node) => node.type === "button" && renderedText(node) === "撤销").props.onClick();
  const restored = menuClient.registrations.get("shell.overlay").render({}).children[0];
  const restoredPanel = restored.type(restored.props);
  assert.equal(hasLauncher(restoredPanel.type(restoredPanel.props)), true);

  const { host, registrations } = loadClient(services, {
    snapshot: { tasks: [task], projects: [{ id: "p-1", name: "跨区项目" }] },
    fetch: async (url, options) => {
      requests.push([url.pathname, options.body ? JSON.parse(options.body) : null]);
      return { ok: true, json: async () => ({ ok: true, tasks: [task] }) };
    },
  });
  host.openSurface("float");
  const entry = registrations.get("shell.overlay").render({}).children[0];
  const panel = entry.type(entry.props);
  const view = panel.type(panel.props);
  const tabs = [...elements(view)].find((node) => node.props?.["aria-label"] === "任务类别");
  assert.deepEqual([...elements(tabs)].filter((node) => node.type === "button").map((node) => renderedText(node)),
    ["待验收 0", "待处理 0", "运行中 0", "最近 1"]);
  assert.equal(renderedText([...elements(tabs)].find(node => node.props?.["aria-pressed"] === true)), "最近 1");
  assert.ok([...elements(view)].some(node => node.type === "button" && renderedText(node) === task.title));
  // An expanded panel replaces the launcher; an empty quick note is never sent.
  assert.equal(hasLauncher(view), false);
  const form = [...elements(view)].find((node) => node.type === "form");
  assert.equal(form.props.className, "sk-float-add");
  await form.props.onSubmit({ preventDefault() {} });
  assert.deepEqual(requests, []);
});

test("quick capture files the note under the current session's workspace without linking the session", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const tasks = [
    { id: "other", workspaceId: "ws-2", primarySessionId: "elsewhere" },
    { id: "owner", workspaceId: "ws-1", sessions: [{ id: "current" }] },
  ];
  assert.deepEqual({ ...plugin.quickCapturePayload("补一条回归测试", tasks, "current") }, { title: "补一条回归测试", status: "backlog", workspaceId: "ws-1" });
  assert.deepEqual({ ...plugin.quickCapturePayload("没有会话时", tasks, null) }, { title: "没有会话时", status: "backlog" });
  assert.deepEqual({ ...plugin.quickCapturePayload("未知会话", tasks, "unknown") }, { title: "未知会话", status: "backlog" });
});

test("quick chat answers render common Markdown without HTML and keep an unfinished code block readable", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const blocks = plugin.markdownBlocks("## 结论\n\n先做 **A**。\n\n1. 第一步\n   - 细节\n2. 第二步\n\n> 提示\n\n```js\nconst a = 1;\n<script>alert(1)</script>");
  assert.deepEqual(Array.from(blocks, (block) => block.type), ["heading", "paragraph", "list", "quote", "code"]);
  assert.deepEqual(Array.from(blocks[2].items, (item) => [item.marker, item.depth, item.text]), [["1.", 0, "第一步"], ["•", 1, "细节"], ["2.", 0, "第二步"]]);
  assert.deepEqual([blocks[4].lang, blocks[4].text], ["js", "const a = 1;\n<script>alert(1)</script>"]);
  const inline = plugin.renderInline("用 `npm test` 跑 **全部** 测试，见 [文档](https://example.com/a) 和 [坏链接](javascript:alert(1))", "k");
  assert.deepEqual(Array.from(inline).filter((node) => typeof node === "object").map((node) => [node.type, node.props.href, node.children[0]]),
    [["code", undefined, "npm test"], ["strong", undefined, "全部"], ["a", "https://example.com/a", "文档"]]);
  assert.match(inline.at(-1), /坏链接/);
});

test("follow-up context skips one-shot modes and stopped answers", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const route = { ok: true, provider: "demo", model: "selected" };
  const turn = (input, extra = {}) => ({ ...route, input, answer: "answer", ...extra });
  const turns = [turn("first"), turn("translated", { mode: "translate-zh" }), turn("partial", { stopped: true }), turn("second", { mode: "ask" })];
  assert.deepEqual(Array.from(plugin.chatContext(turns, route).turns, ({ input }) => input), ["first", "second"]);
});

test("a task becomes a bounded quick chat reference", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const reference = plugin.taskChatReference({ id: "t", title: "修复登录", status: "blocked", priority: "P1", workspaceTitle: "前端",
    projectName: "大促", acceptanceCriteria: "单测通过", nextSteps: ["补测试"], issues: [{ text: "接口超时" }], notes: "x".repeat(9000) });
  assert.equal(reference.title, "修复登录");
  assert.match(reference.text, /任务：修复登录\n状态：受阻/);
  assert.match(reference.text, /工作区：前端\n项目：大促/);
  assert.match(reference.text, /验收条件：单测通过/);
  assert.match(reference.text, /未解决的问题：\n- 接口超时/);
  assert.equal(reference.text.length, 6000);
});

test("floating summaries share the acceptance rule and exclude historical and archived cards", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const now = Date.now();
  const ready = (id, fields = {}) => ({ id, status: "in_progress", attention: "acceptance", acceptanceCriteria: "检查产物",
    primarySessionId: id, origin: "auto", lastActivityAt: now - 1000, ...fields });
  const items = [ready("accept"), ready("active"), ready("approval"), ready("archived", { archived: true }),
    ready("past", { lastActivityAt: now - 40 * 86_400_000, createdAt: new Date(now).toISOString() }),
    ready("accepted", { status: "done", completionBasis: "user" })];
  const summary = plugin.floatingSummary(items, new Map([
    ["active", { running: true }], ["approval", { pendingInteraction: { kind: "approval" } }],
  ]), 30, now);
  assert.deepEqual(Array.from(summary.acceptance, (row) => row.task.id), ["accept"]);
  assert.deepEqual(Array.from(summary.attention, (row) => row.task.id), ["accept", "approval"]);
  assert.deepEqual(Array.from(summary.running, (row) => row.task.id), ["active"]);
});

test("a deliverable with verification pending remains a review and requires an explicit decision in details", () => {
  const {plugin} = loadClient({}, {inspect:true});
  const now=Date.now();
  const base={status:"in_progress",title:"Review output",lastActivityAt:now,primarySessionId:"source",
    artifacts:[{kind:"deliverable",name:"result.md",path:"result.md"}]};
  const tasks=[
    {...base,id:"pending",attention:"review",sessionContext:{sessionId:"source",verificationPending:true}},
    {...base,id:"stale",attention:"acceptance",sessionContext:{sessionId:"source",verificationPending:true}},
    {...base,id:"partial",attention:"review",sessionContext:{sessionId:"source",progressUnconfirmed:true}},
    {...base,id:"moved",attention:null,lockedFields:["status"],sessionContext:{sessionId:"source",verificationPending:true}},
    {...base,id:"revision",needsAcceptanceReview:true,sessionContext:{sessionId:"source",verificationPending:true}},
    {...base,id:"ready",attention:"review",sessionContext:{sessionId:"source"}},
  ];
  const summary=plugin.floatingSummary(tasks,new Map(),30,now);
  assert.deepEqual(Array.from(summary.acceptance,row=>row.task.id),["ready"]);
  for(const id of ["pending","stale","partial","moved","revision"]) {
    const {task,signal}=summary.attention.find(row=>row.task.id===id);
    assert.equal(signal.kind,"review");
    assert.equal(signal.label,id==="partial"?"待确认进度":"待验证");
    if(id!=="partial") assert.equal(signal.text,"补齐验证并核对结果");
    assert.equal(plugin.canAcceptTask(task),true,"the user can still review and confirm directly");
  }
});

test("floating acceptance orders by delivery time even after a recent manual edit", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const now = Date.now();
  const task = (id, time, history = []) => ({ id, status: "in_progress", attention: "acceptance", lastActivityAt: time, history,
    artifacts: [{ kind: "deliverable", path: "result.md", time }] });
  const recent = task("recent-delivery", now - 2000);
  const edited = task("older-delivery", now - 3000, [{ by: "user", at: new Date(now - 1000).toISOString() }]);
  const result = plugin.floatingSummary([edited, recent], new Map(), 30, now);
  assert.deepEqual(Array.from(result.acceptance, ({ task }) => task.id), ["recent-delivery", "older-delivery"]);
});

test("floating preview uses the delivery source while title modifiers use the primary session", async () => {
  const opened = [];
  const resources = [];
  const task = { id: "ready", title: "待验收任务", status: "in_progress", attention: "acceptance",
    primarySessionId: "primary", workspaceTitle: "工作区一", acceptanceCriteria: "检查报告",
    sessions: [{ id: "primary" }, { id: "delivery" }],
    artifacts: [{ kind: "deliverable", path: "report.md", absPath: "/original/report.md", sessionId: "delivery" }] };
  const missing = { ...task, id: "missing", title: "缺少文件的任务",
    artifacts: [{ ...task.artifacts[0], missing: true }] };
  const { host, registrations } = loadClient({
    uiWorkspace: { openSession: (id) => opened.push(id) },
    sidebarRight: { mounted: { getSnapshot: () => "delivery" }, openResource: (address) => resources.push(address) },
  }, {
    snapshot: { tasks: [task, missing] },
  });
  host.openSurface("float");
  const entry = registrations.get("shell.overlay").render({}).children[0];
  const panel = entry.type(entry.props);
  const view = panel.type(panel.props);
  assert.match(renderedText(view), /工作区一.*report\.md.*检查报告/);
  const row = (title) => [...elements(view)].find((node) => node.type === "article" && renderedText(node).includes(title));
  const buttons = [...elements(row(task.title))].filter((node) => node.type === "button");
  const preview = buttons.find((button) => renderedText(button) === "查看交付物");
  assert.equal(preview.props.className, "sk-btn primary");
  assert.ok(row(missing.title));
  const missingButtons = [...elements(row(missing.title))].filter((node) => node.type === "button");
  assert.ok(!missingButtons.some((button) => renderedText(button) === "查看交付物"));
  assert.ok([...elements(row(task.title))].some((node) =>
    node.type?.name === "QuickMenuButton" && node.props.label === "更多交付操作"));
  buttons.find((button) => renderedText(button) === task.title).props.onClick({ metaKey: true });
  buttons.find((button) => renderedText(button) === task.title).props.onClick({ altKey: true });
  missingButtons.find((button) => renderedText(button) === "打开来源").props.onClick();
  assert.deepEqual(opened, ["primary", "primary", "delivery"]);
  await preview.props.onClick();
  assert.deepEqual(resources, ["dsh-resource://file/session/delivery//original/report.md"]);
});

test("floating running preview shows three cards and offers to show the rest", () => {
  const tasks = Array.from({ length: 4 }, (_, id) => ({ id: String(id), title: `运行任务 ${id}`, primarySessionId: String(id), status: "in_progress" }));
  const statuses = new Map(tasks.map((task) => [task.id, { running: true }]));
  const changes = [];
  const { host, registrations } = loadClient({}, {
    snapshot: { tasks }, prefs: { version: 2, floatSummaries: ["running"] }, onState: (value) => changes.push(value),
  });
  host.openSurface("float");
  const entry = registrations.get("shell.overlay").render({ useSessionStatus: (select) => select(statuses) }).children[0];
  const withStatus = entry.type(entry.props);
  const panel = withStatus.type(withStatus.props);
  const view = panel.type(panel.props);
  assert.equal(Array.from(elements(view)).filter((node) => node.type === "article").length, 3);
  Array.from(elements(view)).find((node) => node.type === "button" && renderedText(node) === "查看全部 4 项").props.onClick();
  assert.deepEqual(changes, [4]);
});

test("floating pending requests and running actions open their exact sessions", () => {
  const task = { id: "task", title: "多会话任务", status: "in_progress", primarySessionId: "idle", sessions: [
    { id: "idle", title: "主会话" }, { id: "approval", title: "部署会话" },
    { id: "question", title: "设计会话" }, { id: "worker", title: "执行会话" },
  ] };
  const statuses = new Map([
    ["approval", { pendingInteraction: { kind: "approval" } }],
    ["question", { pendingInteraction: { kind: "question" } }],
    ["worker", { running: true }],
  ]);
  const opens = [];
  const buttonsFor = (category) => {
    const { host, registrations, seedNextState } = loadClient({ uiWorkspace: { openSession: (id) => opens.push(id) } }, {
      snapshot: { tasks: [task] }, prefs: { version: 2, floatSummaries: [category] },
    });
    host.openSurface("float");
    const entry = registrations.get("shell.overlay").render({ useSessionStatus: (select) => select(statuses) }).children[0];
    const withStatus = entry.type(entry.props);
    const panel = withStatus.type(withStatus.props);
    // The launcher count preferences do not choose a panel tab. Model the user selecting this category.
    seedNextState({ tasks: [task] }, null, 0, { initial: "", value: category });
    return [...elements(panel.type(panel.props))].filter((node) => node.type === "button");
  };
  const requests = buttonsFor("attention").filter((node) => node.props["aria-label"]?.startsWith("打开会话："));
  assert.equal(requests.length, 2);
  for (const button of requests) button.props.onClick();
  buttonsFor("running").find((button) => renderedText(button) === "打开运行会话").props.onClick();
  assert.deepEqual(opens, ["approval", "question", "worker"]);
});

test("the recent schedule keeps unfinished dated tasks even after the activity cutoff", () => {
  const lastActivityAt = Date.now() - 45 * 86_400_000;
  const { registrations } = loadClient({}, { view: "schedule", snapshot: { tasks: [
    { id: "planned", title: "跨月交付", status: "in_progress", origin: "auto", lastActivityAt, dueDate: "2099-01-01" },
    { id: "inactive", title: "旧的未排期任务", status: "in_progress", origin: "auto", lastActivityAt },
  ] } });
  const root = registrations.get("main").render({}).children[0];
  const schedule = [...elements(root.type(root.props))].find((node) => node.props?.mode === "schedule");
  assert.deepEqual(Array.from(schedule.props.tasks, ({ id }) => id), ["planned"]);
});

test("floating acceptance sends the task revision and refreshes a conflicting snapshot", async () => {
  const task = { id: "ready", title: "待验收任务", status: "in_progress", attention: "acceptance",
    acceptanceCriteria: "检查结果", updatedAt: "revision" };
  const requests = [];
  const changes = [];
  const { host, registrations } = loadClient({}, {
    snapshot: { tasks: [task] },
    onState: (value) => changes.push(value),
    fetch: async (url, options) => {
      requests.push([url.pathname, options.body ? JSON.parse(options.body) : null]);
      return options.body ? { ok: false, status: 409, json: async () => ({ ok: false, error: "revision-conflict" }) } :
        { ok: true, json: async () => ({ ok: true, tasks: [{ ...task, status: "done", completionBasis: "user" }] }) };
    },
  });
  host.openSurface("float");
  const entry = registrations.get("shell.overlay").render({}).children[0];
  const panel = entry.type(entry.props);
  const button = [...elements(panel.type(panel.props))].find((node) => node.type === "button" && renderedText(node) === "确认验收");
  await button.props.onClick();
  assert.deepEqual(requests, [
    ["/super-kanban/api/command", { op: "task.accept", payload: { id: "ready", expectedUpdatedAt: "revision" } }],
    ["/super-kanban/api/state", null],
  ]);
  assert.ok(changes.includes("revision-conflict"));
  assert.ok(changes.some((value) => value?.tasks?.[0]?.completionBasis === "user"));
});

test("mounted board surfaces share refresh notifications even for local changes without SSE", async () => {
  let opens = 0;
  let closes = 0;
  const events = new Map();
  const timers = new Map();
  const { plugin } = loadClient({}, { inspect: true,
    fetch: async () => ({ ok: true, json: async () => ({ ok: true }) }), browser: {
    EventSource: class {
      constructor() { opens += 1; }
      addEventListener(name, listener) { events.set(name, listener); }
      close() { closes += 1; }
    },
    document: { baseURI: "http://plugin.local/", hidden: false, addEventListener() {}, removeEventListener() {} },
    setTimeout(callback, delay) { const key = Symbol(); timers.set(key, { callback, delay }); return key; },
    clearTimeout(key) { timers.delete(key); },
  } });
  const loads = [];
  const first = plugin.subscribeBoardRefresh(() => loads.push("page"));
  const second = plugin.subscribeBoardRefresh(() => loads.push("float"));
  assert.equal(opens, 1);
  events.get("changed")();
  const fireRefresh = () => {
    const [key, timer] = [...timers].find(([, timer]) => timer.delay === 180);
    timers.delete(key);
    timer.callback();
  };
  fireRefresh();
  assert.deepEqual(loads, ["page", "float"]);
  await plugin.command("task.move", { id: "one", status: "done" });
  fireRefresh();
  assert.deepEqual(loads, ["page", "float", "page", "float"]);
  first();
  assert.equal(closes, 0);
  second();
  assert.equal(closes, 1);
});

test("a timeline drill-down captures unique tasks only from the displayed 40-event window", () => {
  const base = Date.now() - 5000;
  const tasks = Array.from({ length: 43 }, (_, i) => ({ id: "trace-" + i, title: "Task " + i,
    priority: i === 0 ? "P2" : "P0", createdAt: new Date(base - i * 3).toISOString(), origin: "manual",
    history: [{ kind: "edit", by: "user", at: new Date(base - i * 3).toISOString() }] }));
  // Two leading events on one card must not turn that card into its own neighbor.
  tasks[0].history.push({ kind: "status", by: "user", at: new Date(base + 2).toISOString() });
  const { registrations, seedNextState } = loadClient({}, { snapshot: { tasks }, view: "timeline" });
  const page = registrations.get("main").render({}).children[0];
  const timeline = [...elements(page.type(page.props))].find(n => n.type?.name === "TimelineView");
  const capture = (limit, index) => {
    seedNextState(limit, 40);
    let received;
    const content = timeline.type({ ...timeline.props, onOpen: (id, trail) => { received = { id, trail }; } });
    const buttons = [...elements(content)].filter(n => n.props?.className === "sk-text sk-timeline-task");
    buttons[index].props.onClick();
    return { buttons, ...received };
  };
  const first = capture(40, 1), ids = [...first.trail.keys()];
  assert.equal(first.buttons.length, 40);
  assert.equal(first.id, "trace-0");
  assert.deepEqual(ids, tasks.slice(0, 39).map(t => t.id));
  assert.equal(first.trail.get("trace-0"), tasks[0].createdAt);
  const expanded = capture(80, 43);
  assert.equal(expanded.id, "trace-42");
  assert.deepEqual([...expanded.trail.keys()], tasks.map(t => t.id));
  assert.deepEqual([...first.trail.keys()], ids, "expanding cannot alter an already captured trail");
});

test("a workspace timeline includes custom project tasks and deduplicates shared source evidence", () => {
  const now = Date.now();
  const source = { time: now - 1000, seq: 8, sessionId: "exact-source", kind: "deliverable", text: "核验报告" };
  const tasks = [
    { id: "workspace-task", title: "工作区任务", workspaceId: "ws-one", projectId: "virtual", status: "in_progress", evidence: [source],
      artifacts: [{ kind: "deliverable", sessionId: "exact-source", seq: 8, time: now - 1000, path: "duplicate.md" },
        { kind: "deliverable", sessionId: "file-source", seq: 10, time: now - 3000, path: "checklist.md" }] },
    { id: "linked-task", title: "关联任务", workspaceId: "ws-one", status: "done", evidence: [source],
      history: [{ at: new Date(now - 2000).toISOString(), kind: "status", by: "user", to: "done", note: "确认验收" },
        { at: new Date(now - 4000).toISOString(), kind: "edit", note: "解决问题：补齐构建权限" }] },
    { id: "other", title: "其他工作区任务", workspaceId: "ws-two", projectId: "virtual", status: "done", evidence: [source] },
  ];
  const opened = [];
  const { registrations } = loadClient({ uiWorkspace: { openSession: (id) => opened.push(id) } }, {
    snapshot: { tasks, workspaces: [{ id: "ws-one", title: "工作区一" }], projects: [{ id: "virtual", name: "自建项目" }] },
    view: "timeline", filters: { workspace: "ws-one" },
  });
  const root = registrations.get("main").render({}).children[0];
  const timeline = [...elements(root.type(root.props))].find((node) => node.props?.range === "recent");
  const content = timeline.type(timeline.props);
  const body = renderedText(content);
  assert.match(body, /工作区一 · 时间线.*核验报告.*已验收.*关联任务/);
  assert.match(body, /checklist\.md.*解决问题：补齐构建权限/);
  assert.equal(body.match(/核验报告/g).length, 1);
  assert.doesNotMatch(body, /其他工作区任务|duplicate\.md/);
  [...elements(content)].filter((node) => node.type === "button" && renderedText(node) === "打开来源会话")
    .forEach((button) => button.props.onClick());
  assert.deepEqual(opened, ["exact-source", "file-source"]);
});

test("attention counts tasks and opens each exact pending session even when the primary is idle", () => {
  const opens = [];
  const task = { id: "task", title: "交付任务", status: "done", primarySessionId: "primary", sessions: [
    { id: "secondary", title: "发布核验" }, { id: "third", title: "方案讨论" }, { id: "secondary", title: "发布核验" },
  ] };
  const blocker = { id: "blocker", title: "高优先级依赖", status: "blocked", priority: "P0",
    relations: [{ type: "depends_on", taskId: "unfinished" }] };
  const { view, rows } = renderAttention([blocker, task], new Map([
    ["primary", { running: false }],
    ["secondary", { running: true, pendingInteraction: { kind: "approval" } }],
    ["third", { pendingInteraction: { kind: "plan-review" } }],
    ["unrelated", { pendingInteraction: { kind: "question" } }],
  ]), opens);
  const count = [...elements(view)].find((node) => node.props?.className === "sk-view-count");
  assert.equal(renderedText(count).trim(), "2");
  assert.deepEqual([...elements(rows)].filter(node => node.props?.className === "sk-task-row-title").map(renderedText),
    ["交付任务", "高优先级依赖"], "a live request keeps priority over a P0 blocker");
  const buttons = [...elements(rows)].filter((node) => node.type === "button" && renderedText(node) === "打开会话");
  assert.deepEqual(buttons.map((node) => node.props["aria-label"]), ["打开会话：发布核验（待审批）", "打开会话：方案讨论（待审阅方案）"]);
  for (const node of buttons) node.props.onClick();
  assert.deepEqual(opens, ["secondary", "third"]);
  assert.doesNotMatch(renderedText(rows), /会话运行中/);
});

test("native running state clears stale review hints without including archived requests or historical issues on completed tasks", () => {
  const { rows } = renderAttention([
    { id: "running", title: "新一轮已启动", status: "in_progress", primarySessionId: "live", attention: "review" },
    { id: "archive", title: "已归档任务", status: "done", archived: true, primarySessionId: "archived" },
    { id: "done", title: "历史问题任务", status: "done", issues: [{ text: "历史错误", severity: "high" }] },
    { id: "idle", title: "已停止待确认", status: "in_progress", primarySessionId: "idle", attention: "review", sessionContext: { isLive: true } },
  ], new Map([
    ["live", { running: true }],
    ["archived", { pendingInteraction: { kind: "question" } }],
    ["idle", { running: false }],
  ]));
  const text = renderedText(rows);
  assert.match(text, /已停止待确认待确认进度/);
  assert.doesNotMatch(text, /新一轮已启动|已归档任务|历史问题任务|会话运行中/);
});

test("a session absent from the native snapshot stops showing a stale running marker", () => {
  const task = { id: "task", title: "正在处理", status: "in_progress", primarySessionId: "session",
    sessionContext: { isLive: true, lastActivityAt: Date.now() }, attention: "review" };
  const running = renderAttention([task], new Map([["session", { running: true }]]));
  assert.doesNotMatch(renderedText(running.rows), /待确认进度/);
  const idle = renderAttention([task], new Map());
  assert.match(renderedText(idle.rows), /待确认进度/);
});

test("supporting session activity pauses stale review hints while native prompts still surface", () => {
  const task = { id: "task", title: "联合交付", status: "in_progress", attention: "acceptance",
    sessions: [{ id: "primary", title: "主会话" }, { id: "support", title: "并行核验" }] };
  const statuses = new Map([["support", { running: true }]]);
  assert.doesNotMatch(renderedText(renderAttention([task], statuses).rows), /待验收/);
  statuses.set("support", { running: true, pendingInteraction: { kind: "question" } });
  assert.match(renderedText(renderAttention([task], statuses).rows), /待回答 · 并行核验/);
});

test("open tasks due today or earlier appear in the inbox, while completed tasks do not", () => {
  const { rows } = renderAttention([
    { id: "late", title: "要交付", status: "backlog", dueDate: "2000-01-01" },
    { id: "finished", title: "已交付", status: "done", dueDate: "2000-01-01" },
    { id: "future", title: "之后交付", status: "backlog", dueDate: "9999-12-31" },
  ]);
  assert.match(renderedText(rows), /要交付已逾期 · 2000-01-01/);
  assert.doesNotMatch(renderedText(rows), /已交付|之后交付/);
});

test("schedule groups open tasks by calendar date and keeps undated work collapsed", () => {
  const now = new Date();
  const days = (offset) => {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
  };
  const task = (id, title, offset) => ({ id, title, dueDate: offset === undefined ? null : days(offset), status: "backlog" });
  const tasks = [task("late", "明天以前", -1), task("today", "今天交付", 0), task("near", "近期安排", 7),
    task("later", "未来安排", 8), task("none", "还没排期"), { ...task("done", "已结束任务", 0), status: "done" }];
  const { registrations } = loadClient({}, { snapshot: { tasks }, view: "schedule" });
  const root = registrations.get("main").render({}).children[0];
  const collection = [...elements(root.type(root.props))].find((node) => node.props?.mode === "schedule");
  const schedule = collection.type(collection.props);
  const output = renderedText(schedule);
  assert.match(output, /已逾期1明天以前.*今天1今天交付.*未来 7 天1近期安排.*更晚1未来安排/);
  assert.doesNotMatch(output, /已结束任务/);
  const undated = [...elements(schedule)].find((node) => node.type === "details");
  assert.equal(undated.props.open, false);
  assert.equal(renderedText(undated), "未设到期日1");
  assert.doesNotMatch(output, /还没排期/);
});

test("concurrent draft edits only conflict on fields changed to different values", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const base = { name: "旧名", notes: "", dueDate: "", status: "backlog" };
  const result = plugin.draftChanges(base,
    { ...base, notes: "用户备注", dueDate: "2028-02-01", status: "in_progress" },
    { ...base, name: "新名", notes: "另一处备注", status: "in_progress" });
  assert.deepEqual(Array.from(result.conflicts), ["notes"]);
  assert.deepEqual({ ...result.patch }, { notes: "用户备注", dueDate: "2028-02-01" });
});

test("a successful write starts a fresh shared state request and a late older response is discarded", async () => {
  const pending = [];
  const updates = [];
  const { plugin } = loadClient({}, { inspect: true, onState: (value) => { if (value?.tasks) updates.push(value.tasks[0].title); },
    fetch(url) {
      if (url.pathname.endsWith("/command")) return Promise.resolve(Response.json({ ok: true, data: {} }));
      const request = Promise.withResolvers();
      pending.push(request);
      return request.promise;
    } });
  const board = plugin.useBoardData();
  const sibling = plugin.useBoardData();
  const before = board.reload(true);
  await plugin.command("project.update", { id: "project" });
  const after = board.reload(true);
  const shared = sibling.reload(true);
  assert.equal(pending.length, 2);
  pending[1].resolve(Response.json({ ok: true, tasks: [{ id: "t", title: "新状态", updatedAt: "new" }] }));
  await Promise.all([after, shared]);
  pending[0].resolve(Response.json({ ok: true, tasks: [{ id: "t", title: "旧状态", updatedAt: "old" }] }));
  assert.equal(await before, null);
  assert.deepEqual(updates, ["新状态", "新状态"]);
});

test("board snapshots reconcile a local model update even after a switch back elsewhere", async () => {
  const updates = [];
  const route = { ok: true, provider: "demo", model: "previous" };
  const { plugin } = loadClient({}, { inspect: true,
    fetch: async () => Response.json({ ok: true, tasks: [], aiRoute: route }),
    onState: (value) => { if (value?.aiRoute) updates.push(value.aiRoute.model); } });
  const board = plugin.useBoardData();
  await board.reload(true);
  board.setData((state) => ({ ...state, aiRoute: { ...route, model: "local-choice" } }));
  await board.reload(true);
  assert.deepEqual(updates, ["previous", "previous"]);
});

test("an incomplete refresh preserves the last usable board and its ETag for retry", async () => {
  const headers = [], updates = [];
  const { plugin } = loadClient({}, { inspect: true, onState: value => updates.push(value), fetch: async (_url, options) => {
    headers.push(options.headers["If-None-Match"]);
    if (headers.length === 1) return Response.json({ tasks: [{ id: "kept" }] }, { headers: { ETag: '"good"' } });
    if (headers.length === 2) return Response.json({ tasks: {} }, { headers: { ETag: '"incomplete"' } });
    return new Response(null, { status: 304 });
  } });
  const board = plugin.useBoardData();
  await board.reload(true);
  assert.equal(await board.reload(true), null);
  assert.ok(updates.includes("未收到任务列表，请重试。"));
  assert.equal((await board.reload(false)).tasks[0].id, "kept");
  assert.deepEqual(headers, [undefined, '"good"', '"good"']);
});

test("a state response that stalls shows a retryable timeout and frees the shared request", async () => {
  const updates = [];
  let expire, calls = 0;
  const { plugin } = loadClient({}, { inspect: true, onState: (value) => updates.push(value),
    browser: { AbortSignal: {}, setTimeout(fn, ms) { assert.equal(ms, 12_000); expire = fn; return 1; }, clearTimeout() {} },
    fetch: async (_url, { signal }) => ++calls === 1 ? { ok: true, status: 200, json: () => new Promise((resolve, reject) => {
      if (signal.aborted) reject(signal.reason);
      else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }) } : Response.json({ ok: true, tasks: [] }),
  });
  const board = plugin.useBoardData();
  const initial = board.reload(true);
  await Promise.resolve();
  expire();
  assert.equal(await initial, null);
  assert.ok(updates.includes("看板连接超时，请重试"));
  assert.deepEqual((await board.reload(false)).tasks, []);
  assert.equal(calls, 2);
});

test("a failed EventSource constructor leaves visibility refresh and polling available", () => {
  const timers = new Map();
  const listeners = new Map();
  const { plugin } = loadClient({}, { inspect: true, browser: {
    EventSource: class { constructor() { throw new Error("unavailable"); } },
    document: { baseURI: "http://plugin.local/", hidden: false,
      addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: (name) => listeners.delete(name) },
    setTimeout(callback, delay) { const key = Symbol(); timers.set(key, { callback, delay }); return key; },
    clearTimeout: (key) => timers.delete(key),
  } });
  let loads = 0;
  const dispose = plugin.subscribeBoardRefresh(() => { loads += 1; });
  assert.equal(timers.size, 1);
  listeners.get("visibilitychange")();
  assert.equal(loads, 1);
  dispose();
  assert.equal(timers.size + listeners.size, 0);
});

test("quick chat only supplies recent contiguous turns from the selected model", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const route = { ok: true, provider: "demo", model: "selected" };
  const turns = Array.from({ length: 6 }, (_, index) => ({ ...route, input: String(index), answer: "answer" }));
  assert.deepEqual(Array.from(plugin.chatContext(turns, route).turns, ({ input }) => input), ["2", "3", "4", "5"]);
  turns[4].provider = "another-provider";
  assert.deepEqual(Array.from(plugin.chatContext(turns, route).turns, ({ input }) => input), ["5"]);
  assert.equal(plugin.chatContext(turns, { ...route, model: "different" }), undefined);
  const large = turns.map((turn) => ({ ...turn, provider: route.provider, answer: "x".repeat(12_000) }));
  assert.equal(plugin.chatContext(large, route).turns.length, 1);
});

test("without native status, the inbox distinguishes usable deliverables from unconfirmed progress", () => {
  const { rows } = renderAttention([
    { id: "review", title: "已有交付", status: "in_progress", attention: "review", artifacts: [{ name: "验证报告", path: "report.md", kind: "deliverable" }] },
    { id: "progress", title: "仅有历史文件", status: "in_progress", attention: "review", artifacts: [{ name: "旧报告", path: "old.md", kind: "deliverable", missing: true }] },
  ]);
  assert.match(renderedText(rows), /已有交付待验收 · 验证报告/);
  assert.match(renderedText(rows), /仅有历史文件待确认进度/);
  assert.doesNotMatch(renderedText(rows), /打开会话/);
});

test("file overlap requires two actually running sessions and clears when either starts waiting", () => {
  const tasks = ["one", "two"].map((id) => ({ id, title: id, status: "in_progress", primarySessionId: id, sessionContext: { isLive: true } }));
  const overlap = [{ path: "file.md", sessions: tasks.map(({ id }) => ({ id, at: Date.now(), seq: 3 })) }];
  const statuses = new Map(tasks.map(({ id }) => [id, { running: true }]));
  assert.match(renderedText(renderAttention(tasks, statuses, [], overlap).rows), /可能同时修改 · file\.md/);
  statuses.set("two", { running: true, pendingInteraction: { kind: "approval" } });
  const waiting = renderedText(renderAttention(tasks, statuses, [], overlap).rows);
  assert.doesNotMatch(waiting, /可能同时修改/);
  assert.match(waiting, /待审批/);
  assert.doesNotMatch(renderedText(renderAttention(tasks, null, [], overlap).rows), /可能同时修改/);
});

test("the inbox distinguishes a failed turn from a running retry", () => {
  const task = { id: "failure", title: "回归测试", status: "blocked", primarySessionId: "test-session",
    sessionContext: { lastTurnEnd: "error" }, issues: [{ text: "测试命令退出", severity: "high" }] };
  assert.match(renderedText(renderAttention([task]).rows), /执行失败 · 测试命令退出/);
  const retry = renderAttention([task], new Map([["test-session", { running: true }]]));
  assert.doesNotMatch(renderedText(retry.rows), /执行失败/);
  assert.match(renderedText(retry.rows), /会话运行中/);
});

/* ------------------------------------------------------------------ */
/* Review strip pinned above the launcher                              */
/* ------------------------------------------------------------------ */

test("folder badges keep a stable colour and a readable initial", () => {
  const { plugin } = loadClient({}, { inspect: true });
  assert.equal(plugin.folderGlyph("产品文档"), "产");
  assert.equal(plugin.folderGlyph("data-pipeline"), "D");
  assert.equal(plugin.folderGlyph(""), "任");
  assert.equal(plugin.folderColor("ws_alpha"), plugin.folderColor("ws_alpha"));
  assert.match(plugin.folderColor("ws_alpha"), /^#[0-9A-F]{6}$/);
  const spread = new Set(Array.from({ length: 12 }, (_, index) => plugin.folderColor(`ws_${index}`)));
  assert.ok(spread.size >= 5, "a handful of workspaces should not collapse onto one colour");
});

test("a review card hides while its session runs or waits, and for the open session", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const now = Date.now();
  const task = (id, fields = {}) => ({ id, title: id, status: "in_progress", primarySessionId: id, origin: "auto",
    lastActivityAt: now - 1000, ...fields });
  const items = [
    task("running", { review: { at: now - 30000, sessionId: "running", seq: 3 } }),
    task("pending", { review: { at: now - 20000, sessionId: "pending", seq: 4 } }),
    task("review-old", { review: { at: now - 40000, sessionId: "review-old", seq: 5, kind: "completed" } }),
    task("review-new", { status: "done", completionBasis: "session_todos", review: { at: now - 10000, sessionId: "review-new", seq: 6 } }),
    task("accepted", { status: "done", completionBasis: "user", review: { at: now - 5000, sessionId: "accepted", seq: 7 } }),
    task("archived", { archived: true, review: { at: now - 5000, sessionId: "archived", seq: 8 } }),
  ];
  const statuses = new Map([
    ["running", { running: true }],
    ["pending", { pendingInteraction: { kind: "approval" } }],
  ]);
  const rows = plugin.floatingReview(items, statuses, now);
  assert.deepEqual(Array.from(rows, (row) => [row.kind, row.task.id]), [
    ["review", "accepted"], ["review", "review-new"], ["review", "review-old"],
  ]);
  assert.deepEqual(Array.from(rows, (row) => row.sessionId), ["accepted", "review-new", "review-old"]);
  // A later turn on an already accepted task still gets a card; archived and
  // running/waiting turns do not.
  assert.ok(!rows.some((row) => ["running", "pending", "archived"].includes(row.task.id)));
  // The card of the conversation you are viewing hides too, and comes back
  // as soon as the open session is something else.
  const other = plugin.floatingReview(items, statuses, now, "review-new");
  assert.deepEqual(Array.from(other, (row) => row.task.id), ["accepted", "review-old"]);
  const away = plugin.floatingReview(items, statuses, now, "elsewhere");
  assert.deepEqual(Array.from(away, (row) => row.task.id), ["accepted", "review-new", "review-old"]);
});

test("a supporting session that is running or waiting does not hide the primary review", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const now = Date.now();
  const task = {
    id: "joint", title: "联合交付", status: "in_progress", primarySessionId: "primary",
    sessions: [{ id: "primary", title: "主会话" }, { id: "support", title: "并行核验" }],
    lastActivityAt: now - 1000,
    review: { at: now - 10_000, sessionId: "primary", seq: 12, kind: "completed" },
  };
  assert.deepEqual(Array.from(plugin.floatingReview([task], new Map(), now), (row) => row.sessionId), ["primary"]);
  const supportRunning = plugin.floatingReview([task], new Map([["support", { running: true }]]), now);
  assert.deepEqual(Array.from(supportRunning, (row) => row.sessionId), ["primary"],
    "a supporting session running must not tuck the finished primary turn away");
  const supportPending = plugin.floatingReview([task], new Map([["support", { pendingInteraction: { kind: "approval" } }]]), now);
  assert.deepEqual(Array.from(supportPending, (row) => row.sessionId), ["primary"],
    "a supporting session waiting must not tuck the finished primary turn away");
  const primaryRunning = plugin.floatingReview([task], new Map([["primary", { running: true }]]), now);
  assert.equal(primaryRunning.length, 0, "the review's own session running still hides the card");
  const primaryPending = plugin.floatingReview([task], new Map([["primary", { pendingInteraction: { kind: "approval" } }]]), now);
  assert.equal(primaryPending.length, 0, "the review's own session waiting still hides the card");
  // The strip shows the card while a supporting session is busy; the check
  // must still accept. The drawer keeps the task-wide canAcceptTask guard.
  assert.equal(plugin.canAcceptTask(supportRunning[0].task), false);
  assert.equal(plugin.canAcceptReview(supportRunning[0].task), true,
    "a supporting session running must not make the strip check a no-op");
  assert.equal(plugin.canAcceptTask(supportPending[0].task), false);
  assert.equal(plugin.canAcceptReview(supportPending[0].task), true,
    "a supporting session waiting must not make the strip check a no-op");
});

test("the strip check still accepts when a supporting session is running", async () => {
  const now = Date.now();
  const task = {
    id: "joint", title: "联合交付", status: "in_progress", primarySessionId: "primary",
    sessions: [{ id: "primary", title: "主会话" }, { id: "support", title: "并行核验" }],
    workspaceTitle: "数据管道", updatedAt: "rev-3", lastActivityAt: now - 2000,
    review: { at: now - 10_000, sessionId: "primary", seq: 12, kind: "completed" },
  };
  const requests = [];
  const statuses = new Map([["support", { running: true }]]);
  const { registrations } = loadClient({}, {
    snapshot: { tasks: [task] },
    fetch: async (url, options) => {
      requests.push([url.pathname, options.body ? JSON.parse(options.body) : null]);
      return options.body
        ? { ok: true, json: async () => ({ ok: true, data: { ...task, status: "done", completionBasis: "user" } }) }
        : { ok: true, json: async () => ({ ok: true, tasks: [{ ...task, status: "done", completionBasis: "user" }] }) };
    },
  });
  const entry = registrations.get("shell.overlay").render({
    useSessionStatus: (select) => select(statuses),
  }).children[0];
  const withStatus = entry.type(entry.props);
  const panel = withStatus.type(withStatus.props);
  const rendered = panel.type(panel.props);
  const stripElement = [...elements(rendered)].find((node) => node.type?.name === "ReviewStrip");
  assert.ok(stripElement, "the primary review stays on the strip while a supporting session runs");
  const strip = stripElement.type(stripElement.props);
  const check = [...elements(strip)].find((node) => node.props?.["aria-label"] === "标记本轮已查看：联合交付");
  assert.ok(check);
  await check.props.onClick({ stopPropagation() {} });
  assert.deepEqual(requests[0],
    ["/super-kanban/api/command", { op: "task.acknowledgeReview", payload: { id: "joint", expectedUpdatedAt: "rev-3", sessionId: task.review.sessionId, seq: task.review.seq, at: task.review.at } }],
    "clicking the check acknowledges the turn without accepting the whole task");
});

test("a finished turn stays pinned until its hover check mark is clicked", async () => {
  const now = Date.now();
  const task = { id: "weekly", title: "生成本周周报", status: "done", completionBasis: "session_todos",
    primarySessionId: "source", workspaceTitle: "数据管道", updatedAt: "rev-1", lastActivityAt: now - 2000,
    review: { at: now - 30_000, sessionId: "source", seq: 12, kind: "completed" } };
  const requests = [];
  const opens = [];
  const { host, registrations } = loadClient({ uiWorkspace: { openSession: (id) => opens.push(id) } }, {
    snapshot: { tasks: [task] },
    fetch: async (url, options) => {
      requests.push([url.pathname, options.body ? JSON.parse(options.body) : null]);
      return options.body
        ? { ok: true, json: async () => ({ ok: true, data: { ...task, status: "done", completionBasis: "user" } }) }
        : { ok: true, json: async () => ({ ok: true, tasks: [{ ...task, completionBasis: "user" }] }) };
    },
  });
  const entry = registrations.get("shell.overlay").render({}).children[0];
  const panel = entry.type(entry.props);
  const rendered = panel.type(panel.props);
  const stripElement = [...elements(rendered)].find((node) => node.type?.name === "ReviewStrip");
  assert.ok(stripElement, "the strip is pinned above the launcher");
  const strip = stripElement.type(stripElement.props);
  assert.match(renderedText(strip), /生成本周周报/);
  assert.match(renderedText(strip), /数据管道 · (刚刚|\d+ 分钟前)/);
  assert.doesNotMatch(renderedText(strip), /待审批|已完成|本轮结束/);
  const check = [...elements(strip)].find((node) => node.props?.["aria-label"] === "标记本轮已查看：生成本周周报");
  assert.ok(check, "the check mark is present (revealed by hover in CSS)");
  await check.props.onClick({ stopPropagation() {} });
  assert.deepEqual(requests[0],
    ["/super-kanban/api/command", { op: "task.acknowledgeReview", payload: { id: "weekly", expectedUpdatedAt: "rev-1", sessionId: task.review.sessionId, seq: task.review.seq, at: task.review.at } }]);
  const open = [...elements(strip)].find((node) => node.props?.["aria-label"] === "打开会话：生成本周周报");
  open.props.onClick();
  assert.deepEqual(opens, ["source"]);
});

test("a new turn on an already accepted task can be approved from its card", async () => {
  const now = Date.now();
  const task = { id: "again", title: "再看一版", status: "done", completionBasis: "user",
    primarySessionId: "source", workspaceTitle: "数据管道", updatedAt: "rev-2", lastActivityAt: now - 2000,
    review: { at: now - 10_000, sessionId: "source", seq: 21, kind: "completed" } };
  const requests = [];
  const { registrations } = loadClient({}, {
    snapshot: { tasks: [task] },
    fetch: async (url, options) => {
      requests.push([url.pathname, options.body ? JSON.parse(options.body) : null]);
      return options.body
        ? { ok: true, json: async () => ({ ok: true, data: { ...task, review: null } }) }
        : { ok: true, json: async () => ({ ok: true, tasks: [{ ...task, review: null }] }) };
    },
  });
  const entry = registrations.get("shell.overlay").render({}).children[0];
  const panel = entry.type(entry.props);
  const rendered = panel.type(panel.props);
  const stripElement = [...elements(rendered)].find((node) => node.type?.name === "ReviewStrip");
  assert.ok(stripElement, "the accepted task with a fresh review is pinned again");
  const strip = stripElement.type(stripElement.props);
  const check = [...elements(strip)].find((node) => node.props?.["aria-label"] === "标记本轮已查看：再看一版");
  assert.ok(check);
  await check.props.onClick({ stopPropagation() {} });
  assert.deepEqual(requests[0],
    ["/super-kanban/api/command", { op: "task.acknowledgeReview", payload: { id: "again", expectedUpdatedAt: "rev-2", sessionId: task.review.sessionId, seq: task.review.seq, at: task.review.at } }]);
});

test("the open conversation keeps a lone approve check when its card is tucked away", async () => {
  const now = Date.now();
  const task = { id: "active", title: "整理组件规范", status: "in_progress", updatedAt: "rev-1",
    primarySessionId: "current", workspaceTitle: "设计系统", lastActivityAt: now - 5000,
    review: { at: now - 5000, sessionId: "current", seq: 7, kind: "completed" } };
  const requests = [];
  const { host, registrations } = loadClient({}, {
    snapshot: { tasks: [task] },
    fetch: async (url, options) => {
      requests.push([url.pathname, options.body ? JSON.parse(options.body) : null]);
      return options.body
        ? { ok: true, json: async () => ({ ok: true, data: { ...task, status: "done", completionBasis: "user" } }) }
        : { ok: true, json: async () => ({ ok: true, tasks: [{ ...task, completionBasis: "user" }] }) };
    },
  });
  host.currentSession = () => "current";
  const entry = registrations.get("shell.overlay").render({}).children[0];
  const panel = entry.type(entry.props);
  const view = panel.type(panel.props);
  assert.equal([...elements(view)].some((node) => node.type?.name === "ReviewStrip"), false);
  const check = [...elements(view)].find((node) => node.props?.className === "sk-pin-check is-floating");
  assert.ok(check, "the active conversation keeps an approve check");
  await check.props.onClick();
  assert.deepEqual(requests[0],
    ["/super-kanban/api/command", { op: "task.acknowledgeReview", payload: { id: "active", expectedUpdatedAt: "rev-1", sessionId: task.review.sessionId, seq: task.review.seq, at: task.review.at } }]);
});

test("the lone approve check survives an empty floating entry", () => {
  const now = Date.now();
  const task = { id: "active", title: "整理组件规范", status: "in_progress", primarySessionId: "current",
    workspaceTitle: "设计系统", lastActivityAt: now - 5000,
    review: { at: now - 5000, sessionId: "current", seq: 7, kind: "completed" } };
  const { host, registrations } = loadClient({}, {
    snapshot: { tasks: [task] },
    prefs: { floatHideEmpty: true, floatEnabled: true },
  });
  host.currentSession = () => "current";
  const entry = registrations.get("shell.overlay").render({}).children[0];
  const panel = entry.type(entry.props);
  const view = panel.type(panel.props);
  assert.ok(view, "the floating root must stay mounted for the lone check");
  assert.ok([...elements(view)].some((node) => node.props?.className === "sk-pin-check is-floating"));
});

test("more than three pinned cards collapse behind a count and expand in place", () => {
  const now = Date.now();
  const tasks = Array.from({ length: 5 }, (_, index) => ({
    id: `t-${index}`, title: `任务 ${index}`, status: "in_progress", primarySessionId: `s-${index}`,
    lastActivityAt: now - index * 1000, review: { at: now - index * 1000, sessionId: `s-${index}`, seq: index + 1 },
  }));
  const { registrations } = loadClient({}, { snapshot: { tasks } });
  const entry = registrations.get("shell.overlay").render({}).children[0];
  const panel = entry.type(entry.props);
  const stripOf = (node) => {
    const element = [...elements(node)].find((item) => item.type?.name === "ReviewStrip");
    return element ? element.type(element.props) : null;
  };
  const cards = (node) => [...elements(node || [])].filter((item) => item.props?.className?.startsWith?.("sk-pin-card"));
  const view = panel.type(panel.props);
  const strip = stripOf(view);
  assert.equal(cards(strip).length, 3);
  assert.ok([...elements(strip)].some((node) => node.type === "button" && renderedText(node) === "还有 2 项"));
  const stripElement = [...elements(view)].find((item) => item.type?.name === "ReviewStrip");
  const expanded = stripElement.type({ ...stripElement.props, expanded: true });
  assert.equal(cards(expanded).length, 5);
  assert.ok([...elements(expanded)].some((node) => renderedText(node) === "收起"));
});

test("English follows native locale and static label tables update after a language switch", () => {
  let active = "en";
  const locale = { getSnapshot: () => ({ active }) };
  const { plugin, registrations } = loadClient({ locale }, { inspect: true, snapshot: { tasks: [] } });
  assert.equal(plugin.t("任务看板"), "Task board");
  assert.equal(plugin.STATUS_META.done.label, "Done");
  assert.equal(plugin.FLOAT_TABS.acceptance, "Awaiting review");
  assert.equal(plugin.displayLocale(), "en");
  assert.equal(registrations.get("sidebar.panellist").config.label(), "Task overview");
  const root = registrations.get("main").render({}).children[0];
  const view = root.type(root.props);
  assert.doesNotMatch(renderedText(view), /\p{Script=Han}/u);
  assert.match(renderedText(view), /Task board/);
  active = "zh";
  assert.equal(plugin.STATUS_META.done.label, "已完成");
  assert.equal(plugin.FLOAT_TABS.acceptance, "待验收");
  assert.equal(registrations.get("sidebar.panellist").config.label(), "任务总览");
  assert.equal(plugin.displayLocale(), "zh-CN");
  active = "ru";
  assert.equal(plugin.STATUS_META.done.label, "Done");
});

test("changing locale refreshes projected board data and discards the preceding response", async () => {
  let active = "zh";
  const requests = [];
  const locale = { getSnapshot: () => ({ active }) };
  const changes = [];
  const { plugin } = loadClient({ locale }, {
    inspect: true,
    onState: (value) => changes.push(value),
    fetch: (_url, { headers }) => new Promise((resolve) => {
      requests.push({ language: headers["x-super-kanban-locale"], resolve });
    }),
  });
  const result = (title) => ({
    ok: true, json: async () => ({ ok: true, tasks: [{ id: "same", updatedAt: "same", title }] }),
  });
  const board = plugin.useBoardData();
  const chinese = board.reload(true);
  requests[0].resolve(result("旧任务"));
  await chinese;

  const stale = board.reload(true);
  active = "en";
  const english = board.reload(true);
  assert.deepEqual(requests.map(({ language }) => language), ["zh", "zh", "en"]);
  requests[2].resolve(result("Existing task"));
  assert.equal((await english).tasks[0].title, "Existing task");
  requests[1].resolve(result("旧任务"));
  assert.equal(await stale, null);
  assert.deepEqual(changes.filter((item) => item?.tasks).map((item) => item.tasks[0].title), ["旧任务", "Existing task"]);
});

test("scan progress shows daily AI budget usage during the AI stage and falls back cleanly for older hosts", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const live = plugin.scanProgressInfo(
    { phase: "ai", aiBudget: 12, aiBudgetUsed: 3, aiDailyUsed: 15, aiDailyLimit: 150 },
    { budgetUsed: 10 },
    { dailyAiCallLimit: 150 },
  );
  assert.equal(live.value, 3);
  assert.equal(live.total, 12);
  assert.equal(live.label, "AI 研判 3/12（今日预算 15/150）");

  const fallback = plugin.scanProgressInfo(
    { phase: "ai", aiBudget: 8, aiBudgetUsed: 2 },
    { budgetUsed: 6 },
    { dailyAiCallLimit: 100 },
  );
  assert.equal(fallback.label, "AI 研判 2/8（今日预算 6/100）");

  const bare = plugin.scanProgressInfo({ phase: "ai", aiBudget: 8, aiBudgetUsed: 2 }, null, {});
  assert.equal(bare.label, "AI 研判 2/8");
});

test("attention offers bulk review organization and list supports review filter and bulk confirm done", async () => {
  const requests = [];
  const { plugin, seedNextState } = loadClient({}, {
    inspect: true,
    fetch: async (url, options) => {
      requests.push([url.pathname, JSON.parse(options.body)]);
      return { ok: true, json: async () => ({ ok: true, data: { count: 2 } }) };
    },
  });
  const tasks = [
    { id: "r1", title: "Review 1", status: "in_progress", attention: "review", acceptanceCriteria: "Verify result 1", archived: false, updatedAt: "review-rev-1" },
    { id: "r2", title: "Review 2", status: "in_progress", attention: "acceptance", acceptanceCriteria: "Verify result 2", archived: false, updatedAt: "review-rev-2" },
    { id: "d1", title: "Done 1", status: "done", attention: null, archived: false },
  ];
  const signals = new Map([
    ["r1", { kind: "review", label: "待确认进度", rank: 2 }],
    ["r2", { kind: "acceptance", label: "等待交付验收", rank: 2 }],
  ]);
  let organized = false;
  const attentionView = plugin.TaskCollection({
    mode: "attention", tasks, signals,
    taskActions: { handlers: () => ({}), button: () => null },
    onOrganizeReview: () => { organized = true; },
  });
  const organizeBtn = [...elements(attentionView)].find((node) => node.type === "button" && renderedText(node) === "批量整理");
  assert.ok(organizeBtn, "attention view exposes bulk organize route when >=2 review cards exist");
  organizeBtn.props.onClick();
  assert.equal(organized, true);

  const notices = [];
  const selectedList = (rows) => {
    seedNextState([{id:"r1", createdAt:null}, {id:"r2", createdAt:null}], []);
    return plugin.TaskCollection({
      mode: "list", tasks: rows, signals, preset: "review",
      taskActions: { handlers: () => ({}), button: () => null },
      reload: async () => {}, pushToast: message => notices.push(message),
    });
  };
  // A review label is not permission to accept a live task or one without acceptance evidence.
  for (const blocked of [{ runningSessions: 1 }, { pendingSessions: [{ id: "waiting" }] }, { acceptanceCriteria: "" },
    {sessionContext:{verificationPending:true}}, {sessionContext:{progressUnconfirmed:true}}]) {
    const mixed = selectedList(tasks.map(task => task.id === "r2" ? { ...task, ...blocked } : task));
    assert.ok(![...elements(mixed)].some(n => n.type === "button" && renderedText(n) === "批量验收"));
  }
  const listView = selectedList(tasks);
  const listText = renderedText(listView);
  assert.match(listText, /仅显示待确认（2）/);
  assert.match(listText, /Review 1/);
  assert.doesNotMatch(listText, /Done 1/);
  const confirmBtn = [...elements(listView)].find((node) => node.type === "button" && renderedText(node) === "批量验收");
  assert.ok(confirmBtn);
  await confirmBtn.props.onClick();
  assert.deepEqual(requests[0], ["/super-kanban/api/command", { op: "task.batch", payload: {
    ids: ["r1", "r2"], accept: true, revisions: { r1: tasks[0].updatedAt, r2: tasks[1].updatedAt },
  } }]);
  const legacy = selectedList(tasks.map(task => task.id === "r2" ? { ...task, updatedAt: undefined } : task));
  const legacyConfirm = [...elements(legacy)].find(node => node.type === "button" && renderedText(node) === "批量验收");
  await legacyConfirm.props.onClick();
  assert.equal(requests.length, 1, "missing a single selected revision must block the entire acceptance request");
  assert.match(notices.at(-1), /缺少可核对的版本/);
});

test("maintenance view confirms and dispatches board.reset with the chosen window, and settings offers 3 days", async () => {
  const requests = [];
  const { plugin, seedNextState } = loadClient({}, {
    inspect: true,
    fetch: async (url, options) => {
      requests.push([url.pathname, JSON.parse(options.body)]);
      return { ok: true, json: async () => ({ ok: true, data: { removed: 1, kept: 2, initialDays: 7, rescanStarted: true } }) };
    },
  });
  const data = {
    tasks: [
      { id: "a1", origin: "auto" },
      { id: "a2", origin: "auto+edited" },
      { id: "m1", origin: "manual" },
    ],
    settings: { initialDays: 7 },
    scan: { state: "idle", message: "空闲" },
    storage: { writable: true },
    maintenance: {},
  };
  seedNextState({ count: 1, titles: ["Untouched card"], expectedSavedAt: "reset-rev" }, null, 4);
  const view = plugin.MaintenanceView({ data, reload: async () => {}, pushToast: () => {}, startScan: () => {} });
  const text = renderedText(view);
  assert.match(text, /重置自动任务并重扫/);
  assert.match(text, /将重建 1 项未手动整理的任务，并扫描最近 7 天/);
  const confirmBtn = [...elements(view)].find((node) => node.type === "button" && renderedText(node) === "确认重置并重扫");
  assert.ok(confirmBtn);
  await confirmBtn.props.onClick();
  assert.deepEqual(requests[0], ["/super-kanban/api/command", { op: "board.reset", payload: { days: 7, rescan: true, expectedSavedAt: "reset-rev" } }]);

  const settingsView = plugin.SettingsModal({
    settings: {}, route: null, modelOpen: false, workspaces: [],
    prefs: { surface: "page", floatEnabled: false, floatStyle: "badge", floatPosition: "right", floatSummaries: ["acceptance"], floatHideEmpty: false, floatSize: "normal", floatPinned: false },
    usage: null, onPrefsChange: () => {}, onClose: () => {}, onSave: async () => {}, onScan: () => {}, pushToast: () => {},
  });
  const windowSelect = [...elements(settingsView)].find(node => node.type === "select" && node.props?.["aria-label"] === "近期任务范围");
  assert.equal(windowSelect.props.value, 7);
  assert.ok([...elements(windowSelect)].some(node => node.type === "option" && node.props.value === 3), "activity window includes 3 days");
});

test("analyzeErrorToast respects structured busy codes in both English and Chinese", () => {
  const en = loadClient({ locale: { getSnapshot: () => ({ active: "en-US" }) } }, { inspect: true }).plugin;
  assert.equal(
    en.analyzeErrorToast(Object.assign(new Error("A scan is running. Try again later."), { code: "busy" })),
    "A scan is running. Try again later.",
  );
  assert.equal(
    en.analyzeErrorToast(Object.assign(new Error("Another AI task is running. Try again later."), { code: "busy" })),
    "Another AI task is running. Try again later.",
  );
  assert.equal(
    en.analyzeErrorToast(Object.assign(new Error(""), { code: "busy" })),
    "Cannot reanalyze while a scan is running",
  );
  assert.equal(
    en.analyzeErrorToast(new Error("Request timed out")),
    "Reanalysis failed: Request timed out",
  );

  const zh = loadClient({ locale: { getSnapshot: () => ({ active: "zh-CN" }) } }, { inspect: true }).plugin;
  assert.equal(
    zh.analyzeErrorToast(Object.assign(new Error("扫描进行中，请稍后再试"), { code: "busy" })),
    "扫描进行中，请稍后再试",
  );
  assert.equal(zh.analyzeErrorToast(new Error("扫描正在进行")), "扫描进行中，暂时无法重新研判");
});

test("dark-theme native select rules stay opaque on open and hover (PR #21 + legacy fallback)", () => {
  assert.match(source, /\.sk-select option,\.sk-select optgroup\{background-color:var\(--sk-surface\);color:var\(--sk-ink\)\}/);
  assert.match(source, /\.sk-select:open\{background-color:var\(--sk-surface\)\}/);
  assert.match(source, /\.sk-ws-picker \.sk-ws-select:open\{background-color:var\(--sk-surface\)\}/);
  // Hover states blend against opaque --sk-surface instead of transparent/--sk-hover so older engines without :open stay dark too.
  assert.match(source, /\.sk-select:hover\{background-color:color-mix\(in srgb,var\(--sk-ink\) 6%,var\(--sk-surface\)\)/);
  assert.match(source, /\.sk-ws-picker:hover \.sk-ws-select\{background-color:color-mix\(in srgb,var\(--sk-ink\) 5%,var\(--sk-surface\)\)/);
  assert.match(source, /\.sk-ws-picker \.sk-ws-select:hover\{background-color:color-mix\(in srgb,var\(--sk-ink\) 5%,var\(--sk-surface\)\)/);
});

test("describePendingInteraction and settleInteraction support tool approval, plan review, CUA approval, and legacy fallback", async () => {
  const { plugin } = loadClient({
    locale: {
      getSnapshot: () => ({ active: "zh" }),
      resolveText: (obj) => obj.zh || obj.en,
    },
  }, { inspect: true });

  // 1. Tool approval (PendingApproval carrier)
  const decisions = [];
  let settled = false;
  const toolCarrier = {
    key: "approval:1",
    kind: "approval",
    toolName: "bash",
    callId: "call-bash-1",
    reason: "Run privileged command",
    displayReason: { en: "Run privileged command", zh: "需要批准执行沙箱外命令" },
    get answerable() { return !settled; },
    async answer(outcome) {
      decisions.push(outcome);
      settled = true;
    },
  };
  const approval = plugin.describePendingInteraction(toolCarrier, "sess-1", "部署会话");
  assert.equal(approval.kind, "approval");
  assert.equal(approval.canAct, true);
  assert.equal(approval.toolName, "bash");
  assert.equal(approval.callId, "call-bash-1");
  assert.equal(approval.headline, "需要批准执行沙箱外命令");
  const ok = await plugin.settleInteraction(approval, "allow");
  assert.equal(ok.ok, true);
  assert.deepEqual(decisions, ["allowed-once"]);
  // Already settled requests fail closed with a friendly stale message.
  const stale = await plugin.settleInteraction(approval, "reject");
  assert.equal(stale.ok, false);
  assert.equal(stale.stale, true);

  // 2. Plan review (PendingQuestion with review + RPC channel auto-dismiss)
  const planAnswers = [];
  let dismissed = false;
  const planCarrier = {
    key: "question:plan-1",
    kind: "plan-review",
    review: {
      id: "plan-q",
      question: "Approve plan?",
      plan: "# 重构计划\n\n先补接口测试，再改前端组件。",
      approve: { label: "Approve and start" },
    },
    snapshot: () => ({ channel: "rpc", closed: false }),
    async answer(payload) { planAnswers.push(payload); },
    async dismiss() { dismissed = true; },
  };
  const plan = plugin.describePendingInteraction(planCarrier, "sess-2", "方案会话");
  assert.equal(plan.kind, "plan-review");
  assert.equal(plan.canAct, true);
  assert.equal(plan.headline, "重构计划");
  assert.match(plan.description, /先补接口测试/);
  const planRes = await plugin.settleInteraction(plan, "allow");
  assert.equal(planRes.ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(planAnswers)), [{ answers: [{ id: "plan-q", selected: ["Approve and start"] }] }]);
  assert.equal(dismissed, true);

  // 3. CUA application approval with explicit always option and warning
  const cuaAnswers = [];
  const cuaCarrier = {
    key: "question:cua-1",
    kind: "question",
    questions: [{
      id: "cua-app-access",
      question: "Allow Safari?",
      detail: "Control Safari windows",
      intent: {
        kind: "approval",
        approve: "allow-session",
        reject: "deny",
        always: "allow-always",
        subject: { name: "Safari" },
        display: { question: { zh: "允许控制 Safari", en: "Allow Safari" } },
      },
    }],
    snapshot: () => ({ channel: "waterfall", closed: false }),
    async answer(payload) { cuaAnswers.push(payload); },
  };
  const cua = plugin.describePendingInteraction(cuaCarrier, "sess-3", "桌面操作");
  assert.equal(cua.kind, "cua-approval");
  assert.equal(cua.canAct, true);
  assert.equal(cua.subject.name, "Safari");
  assert.ok(cua.warning.length > 0);
  assert.equal(cua.alwaysLabel, "始终允许");
  assert.equal((await plugin.settleInteraction(cua, "always")).ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(cuaAnswers)), [{ answers: [{ id: "cua-app-access", selected: ["allow-always"] }] }]);

  // 4. Plain question and legacy string/marker fall back to read-only open-session behavior
  const plainQ = plugin.describePendingInteraction({
    kind: "question",
    questions: [{ id: "q1", question: "选择哪个数据库？" }, { id: "q2", question: "需要迁移吗？" }],
  }, "sess-4", "需求沟通");
  assert.equal(plainQ.canAct, false);
  assert.equal(plainQ.headline, "选择哪个数据库？");
  assert.match(plainQ.description, /共 2 个问题/);

  const legacy = plugin.describePendingInteraction({ kind: "approval" }, "sess-5", "旧版宿主");
  assert.equal(legacy.canAct, false);
  assert.equal(legacy.label, "待审批");
});

test("DSH rc.2 reads the live plan detail and the exact named option, leaving recorded and ambiguous questions passive", async () => {
  const { plugin } = loadClient({}, { inspect: true });
  const sent = [];
  let channel = "waterfall";
  const question = {
    id: "plan-review", question: "Approve this plan?", detail: "# Plan\n" + "step\n".repeat(100) + "last line",
    options: [{ label: "Keep planning" }, { label: "Approve" }],
    intent: { kind: "plan-review", approve: "Approve", callId: "plan-call" },
  };
  const carrier = { kind: "plan-review", key: "question:plan", sessionId: "source", questions: [question],
    snapshot: () => ({ channel, closed: false }), answer: value => sent.push(value) };
  const describe = (overrides = {}) => plugin.describePendingInteraction({ ...carrier, ...overrides }, "source", "Session");
  const item = describe();
  assert.equal(item.callId, "plan-call");
  assert.equal(item.planMarkdown, question.detail);
  assert.equal(item.canAnswer(), true);
  for (const invalid of [
    { sessionId: "someone-else" }, { review: [] }, { review: [{ id: "plan-review", selected: ["Approve"] }] },
    { questions: [question, question] }, { questions: [{ ...question, multiSelect: true }] },
    { questions: [{ ...question, detail: "  " }] }, { questions: [{ ...question, intent: { kind: "approval", approve: "Approve" } }] },
    ...[[], [{ label: "Keep planning" }], [{ label: "Approve" }, { label: "Approve" }], [...question.options, { label: "Edit" }]]
      .map(options => ({ questions: [{ ...question, options }] })),
  ]) {
    const passive = describe(invalid);
    assert.equal(passive.canAct, false);
    assert.equal((await plugin.settleInteraction(passive, "allow")).ok, false);
  }
  channel = "none";
  assert.equal((await plugin.settleInteraction(item, "allow")).stale, true);
  channel = "waterfall";
  let dismissed = false;
  for (const receipt of [false, { ok: false }]) {
    const refused = describe({ snapshot: () => ({ channel: "rpc", closed:false }), answer: async () => receipt, dismiss: () => { dismissed = true; } });
    assert.equal((await plugin.settleInteraction(refused, "allow")).ok, false);
  }
  assert.equal(dismissed, false);
  assert.equal((await plugin.settleInteraction(item, "typo")).ok, false);
  assert.equal((await plugin.settleInteraction(item, "allow")).ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ answers: [{ id: "plan-review", selected: ["Approve"] }] }]);
});

test("DSH rc.2 only offers CUA decisions named in this request and separates system input from app permissions", async () => {
  const { plugin } = loadClient({}, { inspect: true });
  const sent = [];
  const intent = { kind: "approval", approve: "Allow for this session", reject: "Deny", subject: { name: "Fixture" },
    remember: { approve: "Always allow", reject: "Always deny" } };
  const options = ["Always deny", "Deny", "Always allow", "Allow for this session"].map(label => ({ label }));
  const describe = overrides => plugin.describePendingInteraction({
    kind: "question", sessionId: "s", questions: [{ id: "cua-app-access", question: "Allow?", detail: "Scope", intent, options, ...overrides }],
    snapshot: () => ({ channel: "waterfall", closed: false }), answer: value => sent.push(value.answers[0].selected[0]),
  }, "s", "Fixture");
  for (const bad of [{ id:"unknown" }, { id:"cua-system-input" }, { detail:"" }, { multiSelect:true }, { options: options.slice(1) },
    { intent:{ ...intent, subject:undefined } }, { intent:{ ...intent, remember: { approve: "Deny", reject: "Always deny" } } }]) {
    assert.equal(describe(bad).canAct, false);
  }
  const item = describe({});
  assert.equal((await plugin.settleInteraction(item, "allow")).message, "已允许本次会话使用");
  assert.equal((await plugin.settleInteraction(item, "alwaysReject")).message, "已设为始终拒绝");
  const input = describe({ id: "cua-system-input", intent: { kind: "approval", approve: intent.approve, reject: intent.reject },
    options: [{ label: intent.approve }, { label: intent.reject }] });
  assert.equal(input.systemInput, true);
  assert.equal(input.always, null);
  assert.equal((await plugin.settleInteraction(input, "always")).ok, false);
  assert.equal((await plugin.settleInteraction(input, "reject")).ok, true);
  assert.deepEqual(sent, ["Allow for this session", "Always deny", "Deny"]);
});

test("DSH rc.3 blocking-question deadlines show a countdown and hold when the card is attended", async () => {
  const { plugin } = loadClient({}, { inspect: true });
  let held = 0;
  let autoReject = { remainingMs: 30_500, hold() { held += 1; autoReject = undefined; } };
  let listener;
  let unsubscribed = 0;
  const pending = {
    kind: "question", key: "question:deadline", sessionId: "deadline-session",
    questions: [{
      id: "cua-app-access", question: "Allow?", detail: "Scope",
      intent: { kind: "approval", approve: "Allow once", reject: "Deny", subject: { name: "Fixture" }, always: "Always allow" },
      options: [{ label: "Deny" }, { label: "Allow once" }, { label: "Always allow" }],
    }],
    snapshot: () => ({ channel: "waterfall", closed: false, autoReject }),
    subscribe: (notify) => { listener = notify; return () => { listener = null; unsubscribed += 1; }; },
    answer: () => {},
  };
  const item = plugin.describePendingInteraction(pending, "deadline-session", "Fixture");
  assert.equal(item.autoRejectSeconds(), 31);
  const card = plugin.PendingInteractionCard({ item, openSession() {}, pushToast() {} });
  const reject = [...elements(card)].find((node) => node.type === "button" && renderedText(node) === "拒绝 (31s)");
  assert.ok(reject);
  let notified = 0;
  const stop = item.subscribeAutoReject(() => { notified += 1; });
  listener();
  assert.equal(notified, 1);
  stop();
  assert.equal(unsubscribed, 1);
  card.props.onMouseMove();
  assert.equal(held, 1);
  assert.equal(item.autoRejectSeconds(), null);
  assert.equal(item.holdAutoReject(), false);
  const legacy = plugin.describePendingInteraction({ ...pending, snapshot: () => ({ channel: "waterfall", closed: false }) }, "deadline-session", "Fixture");
  assert.equal(legacy.autoRejectSeconds(), null);
  assert.equal(legacy.holdAutoReject(), false);
  legacy.subscribeAutoReject(() => {})();
});

test("approval previews identify the execution host and disable grants for incomplete or mismatched receipts", async () => {
  let toolCall;
  const { plugin } = loadClient({}, { inspect: true, fetch: async () => ({
    ok: true, json: async () => ({ok: true, found: true, toolCall}),
  }) });
  for (const patch of [{}, { hostId: null }, { name: "other" }, { truncated: true }]) {
    toolCall = { callId: "call", name: "bash", hostId: "remote-fixture", cwd: "/demo", command: "echo demo", approvalContextComplete: true, ...patch };
    const item = plugin.describePendingInteraction({ kind: "approval", toolName: "bash", callId: "call", answer() {} }, "s", "Fixture");
    await plugin.fetchToolCallDetail(item);
    const card = plugin.PendingInteractionCard({ item, openSession() {} });
    if (toolCall.hostId) assert.match(renderedText(card), /执行主机：remote-fixture/);
    const allow = [...elements(card)].find(node => node.type === "button" && renderedText(node) === "允许一次");
    assert.equal(allow.props.disabled, Object.keys(patch).length > 0);
  }
});

test("settleInteraction guards against concurrent duplicate clicks and unlocks after failure", async () => {
  const { plugin } = loadClient({}, { inspect: true });
  let release;
  let calls = 0;
  const pending = {
    key: "approval:concurrent",
    kind: "approval",
    toolName: "bash",
    answerable: true,
    answer() {
      calls += 1;
      return new Promise((_resolve, reject) => {
        release = () => reject(new Error("transport reset"));
      });
    },
  };
  const item = plugin.describePendingInteraction(pending, "s-lock", "并发测试");
  const first = plugin.settleInteraction(item, "allow");
  const duplicate = await plugin.settleInteraction(item, "allow");
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.busy, true);
  assert.equal(calls, 1);
  release();
  const failed = await first;
  assert.equal(failed.ok, false);
  assert.match(failed.message, /transport reset/);

  // After failure, a retry is permitted when the carrier is still answerable.
  pending.answer = async () => {};
  const retry = await plugin.settleInteraction(item, "reject");
  assert.equal(retry.ok, true);
});

test("an approval queue remembers the session as well as the carrier key; an in-flight answer never blocks another session with the same host key", async () => {
  const { plugin } = loadClient({}, { inspect:true });
  const sent = [], release = Promise.withResolvers();
  const carrier = id => ({ kind:"approval", key:"provider-local:1", callId:"call:1", answerable:true,
    async answer(value) { sent.push([id, value]); if (id === "A") await release.promise; } });
  const statuses = new Map(["A","B"].map(id => [id,{pendingInteraction:carrier(id)}]));
  const [a,b] = plugin.collectLiveApprovals([], statuses, {sessionTitle:id=>id}).actionable;
  const modal = plugin.ApprovalModal({items:[a,b],initialKey:b.key,openSession() {},onClose() {}});
  const selected = [...elements(modal)].find(row => row.type?.name === "PendingInteractionCard");
  assert.equal(selected.props.item.id, "B", "directly opening B must not review A");
  const waiting = plugin.settleInteraction(a, "reject");
  try {
    assert.equal((await plugin.settleInteraction(a, "allow")).busy, true);
    assert.equal((await plugin.settleInteraction(b, "reject")).ok, true);
  } finally { release.resolve(); await waiting; }
  assert.deepEqual(sent, [["A","rejected"],["B","rejected"]]);
});

test("keyless legacy replacements reset confirmation while different projections of the same carrier still share their lock", () => {
  const { plugin } = loadClient({}, { inspect:true });
  const first = { kind:"question", questions:[{id:"confirm",question:"Continue?"}] };
  const key = carrier => plugin.describePendingInteraction(carrier,"one session","Fixture").key;
  assert.equal(key(first), key(first));
  assert.notEqual(key(first), key({...first}));
  const host = {kind:"approval",key:"provider-local",callId:"callA"};
  assert.notEqual(key(host),key({...host,callId:"callB"}));
});

test("collectLiveApprovals surfaces both linked tasks and unlinked active sessions ordered by urgency", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const statuses = new Map([
    ["sess-plan", { pendingInteraction: { key: "q:1", kind: "plan-review", review: { id: "r1", plan: "# Plan", approve: { label: "OK" } }, answer: async () => {} } }],
    ["sess-unlinked", { pendingInteraction: { key: "a:1", kind: "approval", toolName: "bash", answerable: true, answer: async () => {} } }],
    ["sess-question", { pendingInteraction: { key: "q:2", kind: "question", questions: [{ id: "q", question: "哪个分支？" }] } }],
  ]);
  const tasks = [{ id: "t1", title: "方案任务", workspaceTitle: "工作区", primarySessionId: "sess-plan", sessions: [{ id: "sess-plan", title: "方案会话" }] }];
  const host = { sessionTitle: (id) => (id === "sess-unlinked" ? "未建卡新会话" : "") };
  const result = plugin.collectLiveApprovals(tasks, statuses, host);
  assert.equal(result.all.length, 3);
  assert.equal(result.actionable.length, 2);
  assert.equal(result.actionable[0].id, "sess-unlinked");
  assert.equal(result.actionable[0].title, "未建卡新会话");
  assert.equal(result.actionable[0].taskId, null);
  assert.equal(result.actionable[1].id, "sess-plan");
  assert.equal(result.actionable[1].taskId, "t1");
});

test("board banner, task card action bar, attention card, and floating strip wire in-board approval cleanly", async () => {
  const decisions = [];
  const opened = [];
  const approvalCarrier = {
    key: "approval:live-1",
    kind: "approval",
    toolName: "bash",
    callId: "call-live-1",
    reason: "Run deploy script",
    answerable: true,
    async answer(outcome) { decisions.push(outcome); },
  };
  const task = {
    id: "t-live",
    title: "发布上线",
    status: "in_progress",
    primarySessionId: "sess-live",
    sessions: [{ id: "sess-live", title: "部署会话" }],
    lastActivityAt: Date.now(),
  };
  const statuses = new Map([["sess-live", { running: true, pendingInteraction: approvalCarrier }]]);

  // 1. Main board renders the live approval banner and card-level Approve trigger.
  const openedApprovals = [];
  const { registrations, plugin } = loadClient({
    uiWorkspace: { openSession: (id) => opened.push(id) },
    sidebarRight: { screen: () => ({ sessionId: "other-session" }) },
  }, { snapshot: { tasks: [task] }, view: "board", inspect: true, fetch: async () => ({
    ok: true, json: async () => ({ ok: true, found: true, toolCall: {
      callId: "call-live-1", command: "echo test", cwd: "/demo", approvalContextComplete: true,
    } }),
  }) });
  const root = registrations.get("main").render({ useSessionStatus: (select) => select(statuses) }).children[0];
  const board = root.type(root.props);
  const view = board.type(board.props);
  const banner = [...elements(view)].find((node) => node.props?.className === "sk-approval-banner");
  assert.ok(banner, "board renders the live approval banner");
  assert.match(renderedText(banner), /1 项待审批.*发布上线.*bash/);

  // 2. TaskCard shows compact Approve button that stops propagation to avoid opening the drawer.
  const enrichedTask = { ...task, pendingSessions: [plugin.describePendingInteraction(approvalCarrier, "sess-live", "部署会话")] };
  let drawerOpened = false;
  const card = plugin.TaskCard({
    task: enrichedTask,
    signal: { label: "待审批", text: "部署会话" },
    onOpen: () => { drawerOpened = true; },
    onApprove: (key) => openedApprovals.push(key),
    taskActions: { handlers: () => ({}), button: () => null },
    onDragStart: () => {},
    onDragEnd: () => {},
  });
  const cardApproveBtn = [...elements(card)].find((node) => node.type === "button" && node.props["aria-label"] === "审批：发布上线");
  assert.ok(cardApproveBtn);
  let stopped = false;
  cardApproveBtn.props.onClick({ stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(drawerOpened, false);
  assert.deepEqual(openedApprovals, [enrichedTask.pendingSessions[0].key]);

  // 3. Inline PendingInteractionCard settles via Allow once and keeps Open session available.
  const toasts = [];
  const inlineCard = plugin.PendingInteractionCard({
    item: enrichedTask.pendingSessions[0],
    openSession: (id) => opened.push(id),
    pushToast: (text, tone) => toasts.push([text, tone]),
  });
  const openBtn = [...elements(inlineCard)].find((node) => node.type === "button" && node.props["aria-label"] === "打开会话：部署会话（待审批）");
  const allowBtn = [...elements(inlineCard)].find((node) => node.type === "button" && renderedText(node) === "允许一次");
  const rejectBtn = [...elements(inlineCard)].find((node) => node.type === "button" && renderedText(node) === "拒绝");
  assert.ok(openBtn && allowBtn && rejectBtn);
  openBtn.props.onClick();
  assert.deepEqual(opened, ["sess-live"]);
  assert.equal(allowBtn.props.disabled, true);
  assert.equal(rejectBtn.props.disabled, false);
  await allowBtn.props.onClick();
  assert.deepEqual(decisions, []);
  await plugin.fetchToolCallDetail(enrichedTask.pendingSessions[0]);
  const withContext = plugin.PendingInteractionCard({ item: enrichedTask.pendingSessions[0], openSession: () => {}, pushToast: (text, tone) => toasts.push([text, tone]) });
  const allowWithContext = [...elements(withContext)].find((node) => node.type === "button" && renderedText(node) === "允许一次");
  assert.equal(allowWithContext.props.disabled, false);
  await allowWithContext.props.onClick();
  assert.deepEqual(decisions, ["allowed-once"]);
  assert.equal(toasts[0][1], "info");

  // 4. Floating ApprovalStrip renders background approvals and fires onApprove.
  const stripPicked = [];
  const strip = plugin.ApprovalStrip({ items: enrichedTask.pendingSessions, onApprove: (key) => stripPicked.push(key) });
  const stripBtn = [...elements(strip)].find((node) => node.type === "button" && renderedText(node) === "审批");
  assert.ok(stripBtn);
  stripBtn.props.onClick({ stopPropagation() {} });
  assert.deepEqual(stripPicked, [enrichedTask.pendingSessions[0].key]);

  // 5. ApprovalModal supports multi-item paging and safe close without rejecting.
  const secondCarrier = { key: "approval:live-2", kind: "approval", toolName: "terminal_send", reason: "Send command", answerable: true, async answer() {} };
  const secondItem = plugin.describePendingInteraction(secondCarrier, "sess-2", "第二个会话");
  const modalChanges = [];
  const { plugin: modalPlugin } = loadClient({}, { inspect: true, onState: (value) => modalChanges.push(value) });
  let closed = false;
  const modal = modalPlugin.ApprovalModal({
    items: [enrichedTask.pendingSessions[0], secondItem],
    initialKey: enrichedTask.pendingSessions[0].key,
    openSession: () => {},
    pushToast: () => {},
    onClose: () => { closed = true; },
  });
  assert.match(renderedText(modal), /1 \/ 2/);
  const nextBtn = [...elements(modal)].find((node) => node.type === "button" && renderedText(node) === "下一项");
  const closeBtn = [...elements(modal)].find((node) => node.type === "button" && renderedText(node) === "关闭");
  assert.ok(nextBtn && closeBtn);
  nextBtn.props.onClick();
  assert.equal(modalChanges.pop(), secondItem.key);
  closeBtn.props.onClick();
  assert.equal(closed, true);

  // 6. fetchToolCallDetail fetches from the owner-authenticated endpoint and caches hits.
  let fetchCount = 0;
  const { plugin: fetchPlugin } = loadClient({}, {
    inspect: true,
    fetch: async (url) => {
      fetchCount += 1;
      assert.equal(url.pathname, "/super-kanban/api/session/sess-1/tool-call");
      assert.equal(url.searchParams.get("callId"), "call-99");
      return { ok: true, json: async () => ({ ok: true, found: true, toolCall: { callId: "call-99", name: "bash", command: "ls -la" } }) };
    },
  });
  const preview = fetchPlugin.describePendingInteraction({ kind: "approval", callId: "call-99" }, "sess-1", "Fixture");
  const firstFetch = await fetchPlugin.fetchToolCallDetail(preview);
  const secondFetch = await fetchPlugin.fetchToolCallDetail(preview);
  assert.equal(firstFetch.found, true);
  assert.equal(firstFetch.toolCall.command, "ls -la");
  assert.equal(secondFetch.toolCall.command, "ls -la");
  assert.equal(fetchCount, 1, "cached tool-call hits do not re-fetch");
  const freshFetch = await fetchPlugin.fetchToolCallDetail(preview, { fresh: true });
  assert.equal(freshFetch.found, true);
  assert.equal(fetchCount, 2, "fresh reload bypasses cache");
});

test("approval audit hardening: CUA least-privilege primary button, elevated sandbox warning, unlinked attention, and floating launcher consistency", async () => {
  // 1. CUA approval keeps least-privilege Allow as primary and Always allow as secondary.
  const { plugin } = loadClient({}, { inspect: true });
  const cuaItem = plugin.describePendingInteraction({
    key: "question:cua-sec",
    kind: "question",
    questions: [{
      id: "cua-app-access",
      question: "Allow Mail?",
      intent: { kind: "approval", approve: "once", reject: "deny", always: "always", subject: { name: "Mail" } },
    }],
    snapshot: () => ({ channel: "waterfall", closed: false }),
    async answer() {},
  }, "sess-cua", "邮件会话");
  const cuaCard = plugin.PendingInteractionCard({ item: cuaItem, openSession: () => {}, pushToast: () => {} });
  const allowBtn = [...elements(cuaCard)].find((node) => node.type === "button" && renderedText(node) === "once");
  const alwaysBtn = [...elements(cuaCard)].find((node) => node.type === "button" && renderedText(node) === "始终允许");
  assert.ok(allowBtn && alwaysBtn);
  assert.match(allowBtn.props.className, /\bprimary\b/, "least-privilege Allow must be the primary button");
  assert.doesNotMatch(alwaysBtn.props.className, /\bprimary\b/, "Always allow must not be styled as primary");

  // 2. Elevated sandboxPermissions triggers a visible risk warning and badge when toolCall detail is cached.
  const { plugin: permPlugin } = loadClient({}, {
    inspect: true,
    fetch: async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        found: true,
        toolCall: {
          callId: "call-elev",
          name: "bash",
          command: "chmod -R 777 /tmp/demo",
          description: "Modify directory permissions",
          sandboxPermissions: "danger-full-access",
        },
      }),
    }),
  });
  const elevItem = permPlugin.describePendingInteraction({
    key: "approval:elev",
    kind: "approval",
    toolName: "bash",
    callId: "call-elev",
    reason: "Escalated command",
    answerable: true,
    async answer() {},
  }, "sess-elev", "提权会话");
  await permPlugin.fetchToolCallDetail(elevItem);
  const elevCard = permPlugin.PendingInteractionCard({ item: elevItem, openSession: () => {}, pushToast: () => {} });
  const elevText = renderedText(elevCard);
  assert.match(elevText, /danger-full-access/);
  assert.match(elevText, /高权限执行：danger-full-access/);
  assert.match(elevText, /Modify directory permissions/);

  // 3. TaskCollection in attention mode renders unlinked active pending sessions instead of an empty state.
  const unlinkedAttention = plugin.TaskCollection({
    mode: "attention",
    tasks: [],
    signals: new Map(),
    unlinkedPending: [elevItem],
    taskActions: { handlers: () => ({}), button: () => null },
    openSession: () => {},
    pushToast: () => {},
  });
  assert.match(renderedText(unlinkedAttention), /活跃会话待处理（1）/);
  assert.doesNotMatch(renderedText(unlinkedAttention), /当前没有待处理事项/);

  // 4. Floating launcher pill/bar styles surface live pending approval counts and expanded panel does not duplicate floatingStatus.
  const liveStatuses = new Map([["sess-bg", {
    pendingInteraction: { key: "approval:bg", kind: "approval", toolName: "bash", reason: "Run tests", answerable: true, async answer() {} },
  }]]);
  for (const floatStyle of ["pill", "bar"]) {
    const { registrations } = loadClient({}, {
      snapshot: { tasks: [] },
      prefs: { floatEnabled: true, floatStyle, floatHideEmpty: false },
    });
    const entry = registrations.get("shell.overlay").render({ useSessionStatus: (select) => select(liveStatuses) }).children[0];
    const withStatus = entry.type(entry.props);
    const panel = withStatus.type(withStatus.props);
    const view = panel.type(panel.props);
    const trigger = [...elements(view)].find((node) => node.type === "button" && node.props?.className?.includes("sk-float-trigger"));
    assert.ok(trigger, `launcher renders in ${floatStyle} style`);
    assert.match(renderedText(trigger), /待审批权限\s*1/);
  }
  assert.match(source, /const floatingStatus = message && !showPanel && !reviews\.length/);
});

test("local tool scope selects mixed cards once, combines with project scope, and stays hidden on DSH-only boards", () => {
  const ref = { tool: "opencode", nativeId: "shared", title: "Trace" };
  const tasks = [
    { id:"mixed", projectId:"p", primarySessionId:"dsh", externalRefs:[ref] },
    { id:"external", projectId:"p", externalRefs:[{ ...ref, nativeId:"other" }] },
    { id:"dsh", projectId:"p" }, { id:"elsewhere", projectId:"q", externalRefs:[ref] },
  ].map((t)=>({ ...t, title:t.id, status:"backlog" }));
  const board = (list, filters, surface = "page") => {
    const { registrations } = loadClient({}, { view:"board", snapshot:{ tasks:list, projects:[{id:"p",name:"Project"}] }, filters });
    const page = registrations.get("main").render({}).children[0];
    return [...elements(page.type({ ...page.props, surface }))];
  };
  const ids = (view) => Array.from(view.find((e)=>e.type?.name === "Column" && e.props.status === "backlog").props.tasks,(task)=>task.id).sort();
  assert.deepEqual(ids(board(tasks,{project:"p",tool:"opencode"})),["external","mixed"]);
  assert.deepEqual(ids(board(tasks,{project:"p",tool:"dsh"})),["dsh","mixed"]);
  assert.deepEqual(ids(board(tasks,{project:"p"})),["dsh","external","mixed"]);
  assert.ok(!board(tasks,{}).some((e)=>e.props?.["aria-label"] === "按工具筛选"), "extra filters are disclosed on demand");
  assert.deepEqual(ids(board(tasks,{project:"p",tools:["opencode","dsh","unknown","opencode"]})),["dsh","external","mixed"]);
});

test("project discovery belongs to a scoped full board and first-time users can start from Projects", () => {
  const workspace = { id: "ws", title: "Workspace", path: "/workspace" };
  const project = { id: "p", name: "Project", workspaceId: workspace.id };
  const view = (filters, surface = "page", projects = [project]) => {
    const { registrations } = loadClient({}, { view: "board", filters,
      snapshot: { tasks: [], projects, workspaces: [workspace] } });
    const page = registrations.get("main").render({}).children[0];
    return [...elements(page.type({ ...page.props, surface }))];
  };
  const suggestions = (nodes) => nodes.find((e) => e.type?.name === "ProjectSuggestions");
  const global = view({});
  assert.ok(global.some((e) => e.type === "button" && renderedText(e) === "从项目连接本地工具"));
  assert.equal(suggestions(global), undefined);
  assert.equal(suggestions(view({ workspace: "ws" })).props.scope, "ws:ws");
  assert.deepEqual(Array.from(suggestions(view({ project: "p" })).props.directories), [workspace.path]);
  assert.equal(suggestions(view({ project: "p" }, "page", [{ ...project, archived: true }])), undefined);
  assert.equal(suggestions(view({ project: "p" }, "side")), undefined);
  assert.equal(suggestions(view({ project: "p" }, "page", [{ id: "p", name: "Unbound" }])), undefined);
});

test("an empty recent project links directly to its connected sessions and its own history", () => {
  const workspace = { id: "ws", title: "Workspace", path: "/demo/project" };
  const scope = { workspace: "ws", activity: "recent" };
  const old = Date.now() - 40 * 86400000;
  const historic = { id: "old", title: "Past task", origin: "auto", status: "done", lastActivityAt: old };
  const tasks = [{ ...historic, workspaceId: "ws" }, { ...historic, id: "other", workspaceId: "other" }];
  const stateChanges = [];
  const { registrations } = loadClient({}, { view: "board", filters: scope,
    snapshot: { tasks, workspaces: [workspace], localSources: [{ scope: "ws:ws", directory: workspace.path, tool: "codex" }] },
    onState: (next) => stateChanges.push(next) });
  const page = registrations.get("main").render({}).children[0];
  const tree = [...elements(page.type(page.props))];
  const empty = tree.find((node) => node.props?.className === "sk-empty-v3 sk-project-empty");
  assert.match(renderedText(empty), /此项目近期没有匹配的任务/);
  assert.ok(!tree.some((node) => node.props?.["aria-label"] === "按工具筛选"), "unlinked tools are session sources, not task filters");
  const actions = [...elements(empty)].filter((node) => node.type === "button");
  assert.deepEqual(actions.map(renderedText), ["新建项目任务", "查看历史任务（1）"]);
  assert.ok(tree.some((node) => node.type?.name === "ProjectActivity"));
  tree.find((node) => node.type === "button" && renderedText(node) === "查看本地会话").props.onClick();
  assert.equal(stateChanges.at(-1).scope, "ws:ws");
  assert.equal(stateChanges.at(-1).directory, workspace.path);
  actions[1].props.onClick();
  const filters = stateChanges.at(-1)(scope);
  assert.equal(filters.workspace, "ws");
  assert.equal(filters.activity, "history");
});

test("project overview recommends a real decision only; evidence counts remain accurate outside the task summary", () => {
  const { plugin } = loadClient({}, { inspect:true });
  const at = new Date().toISOString();
  const tasks = [
    { id:"rules", title:"Rules task", status:"blocked", ai:{ engine:"rules", analyzedAt:at } },
    { id:"ai", title:"AI task", status:"in_progress", ai:{ engine:"llm", analyzedAt:at } },
    { id:"external", title:"Imported task", status:"backlog", externalRefs:[{ tool:"codex", title:"Local follow-up" }] },
    { id:"archived", title:"Archived", archived:true, ai:{ engine:"llm", analyzedAt:at } },
  ];
  const signals = new Map([
    ["ai",{ rank:0, label:"等待批准" }], ["rules",{ rank:1, label:"待处理问题", text:"修复测试失败" }],
  ]);
  const opened = [];
  const overview = plugin.ProjectOverview({ tasks, summary:plugin.projectSnapshot(tasks, signals), settings:{},
    aiRoute:{ ok:true }, onOpen:(id) => opened.push(id) });
  const copy = renderedText(overview);
  const summary = plugin.projectSnapshot(tasks, signals);
  assert.equal(summary.llm, 1); assert.equal(summary.rules, 1);
  assert.equal(summary.attention.length, 2);
  assert.match(copy, /AI task.*等待批准/);
  assert.doesNotMatch(copy, /Rules task|Imported task|Local follow-up|Archived|暂无研判结果|规则整理/);
  const quiet = plugin.ProjectOverview({ summary: plugin.projectSnapshot(tasks, new Map()), historicalOpen: 2 });
  assert.match(renderedText(quiet), /近期任务没有待处理事项.*查看历史未完成任务（2）/);
  assert.doesNotMatch(renderedText(quiet), /Imported task|Rules task/);
  const first = [...elements(overview)].find((node) => node.type === "button" && renderedText(node).includes("AI task"));
  first.props.onClick();
  assert.deepEqual(opened, ["ai"]);
});

test("settings drafts only send edited fields and workspace changes", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const original = { autoScan:true, aiEnabled:true, initialDays:7, excludeWorkspaces:["skip","leave"] };
  const changes = plugin.settingsChanges(original, { ...original, initialDays:30, excludeWorkspaces:["leave","new"] });
  assert.equal(JSON.stringify(changes), JSON.stringify({
    patch:{ initialDays:30 }, workspaceChanges:[{ id:"skip", excluded:false }, { id:"new", excluded:true }],
  }));
  assert.equal(JSON.stringify(plugin.settingsChanges(original, original)), '{"patch":{},"workspaceChanges":[]}');
});

test("plan approval requires opening the plan in the same request card", async () => {
  const decisions = [], changes = [];
  const { plugin, seedNextState } = loadClient({}, { inspect: true, onState: value => changes.push(value) });
  const item = { kind: "plan-review", id: "session", key: "review-key", canAct: true, canAnswer: () => true,
    planMarkdown: "# Plan\nRun locally", allow: async () => decisions.push("approved") };
  const render = () => plugin.PendingInteractionCard({ item, openSession() {}, pushToast() {} });
  const find = (view) => [...elements(view)].find((node) => node.type === "button" && renderedText(node) === "允许一次");
  const before = find(render());
  assert.ok(before.props.disabled);
  await before.props.onClick();
  assert.deepEqual(decisions, []);
  [...elements(render())].find(node => node.type === "button" && renderedText(node) === "展开完整方案").props.onClick();
  const expanded = changes.pop();
  seedNextState({ ...expanded, key: "other" });
  assert.equal(find(render()).props.disabled, true);
  seedNextState(expanded);
  const after = find(render());
  assert.equal(after.props.disabled, false);
  await after.props.onClick();
  assert.deepEqual(decisions, ["approved"]);
});

test("manual workspace scan results name their scope, retry that scope and organize its results", async () => {
  const changes = [], requests = [];
  const workspace = { id:"ws", title:"Current workspace", path:"/demo/workspace" };
  const view = (scan, lastManualScan) => {
    const { registrations } = loadClient({}, { view:"board", filters:{ workspace:"ws", query:"stale" },
      snapshot:{ tasks:[], workspaces:[workspace], scan, lastManualScan },
      onState:(value) => changes.push(value), fetch:async (url, options) => {
        if (options?.body) requests.push(JSON.parse(options.body));
        return { ok:true, json:async () => ({ ok:true, data:{} }) };
      } });
    const page = registrations.get("main").render({}).children[0];
    return [...elements(page.type(page.props))];
  };
  const common = { state:"done", mode:"incremental", manual:true, workspaceId:"ws", workspaceTitle:workspace.title,
    message:"Scan complete", resultKind:"complete", startedAt:new Date().toISOString(), finishedAt:new Date().toISOString(), newTasks:2 };
  const result = view(common).find((node) => node.props?.className === "sk-board-notice sk-scan-result");
  assert.match(renderedText(result), /Current workspace.*Scan complete.*新增 2/);
  [...elements(result)].find((node) => renderedText(node) === "查看明细" && node.type === "button").props.onClick();
  assert.ok(changes.includes(common.startedAt));
  const background = { ...common, manual:false, workspaceId:null, workspaceTitle:null, newTasks:0, message:"Background complete" };
  const retained = view(background, common).find((node) => node.props?.className === "sk-board-notice sk-scan-result");
  assert.match(renderedText(retained), /Current workspace.*Scan complete.*新增 2/);
  const automatic = { ...background, startedAt: new Date(Date.now() - 2000).toISOString(), updatedTasks: 3 };
  const automaticReceipt = view(automatic, common).find((node) => node.props?.["aria-label"] === "查看自动更新明细");
  assert.match(automaticReceipt.props.title, /更新 3/);
  automaticReceipt.props.onClick();
  assert.equal(changes.at(-1), automatic.startedAt);
  assert.ok(!view(background, { ...common, finishedAt:new Date(Date.now()-190000).toISOString() })
    .some((node) => node.props?.className === "sk-board-notice sk-scan-result"));
  const failed = view(background, { ...common, state:"error" }).find((node) => node.props?.className === "sk-board-notice sk-scan-result");
  await [...elements(failed)].find((node) => node.type === "button" && renderedText(node) === "重试扫描").props.onClick();
  assert.deepEqual(requests[0], { op:"scan.start", payload:{ mode:"incremental", workspaceId:"ws" } });
});

test("board defaults to board view, groups scopes in one selector, and hides zero-change scan banners", () => {
  const workspaces = [
    { id: "ws-1", title: "Aurora", included: true },
    { id: "ws-2", title: "Nimbus", included: true },
  ];
  const zeroScan = {
    state: "done", manual: true, mode: "incremental", newTasks: 0, updatedTasks: 0,
    message: "扫描完成", startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), resultKind: "complete",
  };
  const { registrations } = loadClient({}, { view: null, snapshot: { tasks: [], workspaces, scan: zeroScan } });
  const page = registrations.get("main").render({}).children[0];
  const tree = [...elements(page.type(page.props))];
  const boardTab = tree.find((node) => node.type === "button" && renderedText(node) === "看板");
  assert.equal(boardTab.props["aria-pressed"], true, "default landing view should be board");
  const scope = tree.find((node) => node.type === "select" && node.props?.["aria-label"] === "按工作区或自建项目筛选");
  assert.deepEqual([...elements(scope)].filter((node) => node.type === "option").map(renderedText), ["全部范围", "Aurora", "Nimbus"]);
  assert.ok(!tree.some((node) => node.props?.className === "sk-board-notice sk-scan-result"), "zero-change manual scan should not occupy a full banner");
});

test("list view groups and handles attention, serializes batch edits, and requires a separate reviewed deletion", async () => {
  const requests = [];
  const firstReply = Promise.withResolvers();
  let busyEnded = Promise.withResolvers(), reviewed;
  const { plugin, seedNextState } = loadClient({}, {
    inspect: true,
    onState(value) {
      if (value === false) busyEnded.resolve();
      if (value?.revisions) reviewed = value;
    },
    fetch: async (url, options) => {
      requests.push([url.pathname, JSON.parse(options.body)]);
      if (requests.length === 1) await firstReply.promise;
      return { ok: true, json: async () => ({ ok: true, data: { count: 1 } }) };
    },
  });
  const tasks = [
    {
      id: "t1", title: "Deliver report", status: "in_progress", priority: "P1", attention: "acceptance",
      primarySessionId: "s1", artifacts: [{ id: "f1", kind: "deliverable", name: "report.md", path: "docs/report.md", sessionId: "s1" }],
      subtasks: [], updatedAt: "2026-12-04T00:00:00Z",
    },
  ];
  const signals = new Map([["t1", { kind: "acceptance", label: "等待交付验收", rank: 2, text: "report.md" }]]);
  const accepted = [], continued = [], openedSessions = [];
  const attView = plugin.TaskCollection({
    mode: "attention", tasks, signals,
    taskActions: { handlers: () => ({}), button: () => null },
    openSession: (id) => openedSessions.push(id),
    onAccept: (task) => accepted.push(task.id),
    onContinue: (task, purpose) => continued.push([task.id, purpose]),
  });
  const attButtons = [...elements(attView)].filter((node) => node.type === "button");
  attButtons.find((b) => renderedText(b) === "打开来源").props.onClick();
  attButtons.find((b) => renderedText(b) === "继续").props.onClick();
  attButtons.find((b) => renderedText(b) === "确认验收").props.onClick();
  assert.deepEqual(openedSessions, ["s1"]);
  assert.deepEqual(continued, [["t1", "verify"]]);
  assert.deepEqual(accepted, ["t1"]);

  const selectedList = (review = null) => {
    seedNextState([{id:"t1", createdAt:null}], [], 0, { initial: null, value: review });
    return plugin.TaskCollection({
      mode: "list", listGroup: "flat", onListGroup: () => {}, tasks, signals,
      taskActions: { handlers: () => ({}), button: () => null },
      reload: async () => {}, pushToast: () => {},
    });
  };
  const findButton = (view, label) => [...elements(view)].find(n => n.type === "button" && renderedText(n) === label);
  const priority = view => [...elements(view)].find(n => n.type?.name === "OptionPills" && n.props?.label === "批量优先级");
  const listView = selectedList();
  const groupPills = [...elements(listView)].find((node) => node.type?.name === "OptionPills" && node.props?.label === "列表分组");
  assert.deepEqual(Array.from(groupPills.props.options, (o) => o.label), ["平铺", "按工作区", "按到期日"]);
  const batchStatusPills = [...elements(listView)].find((node) => node.type?.name === "OptionPills" && node.props?.label === "批量状态");
  // Pill callbacks are fire-and-forget. While a real status write is held, another action must not run.
  batchStatusPills.props.onChange("done");
  priority(listView).props.onChange("P0");
  assert.equal(requests.length, 1);
  const revisions = { t1: tasks[0].updatedAt };
  assert.deepEqual(requests[0], ["/super-kanban/api/command", { op: "task.batch", payload: { ids: ["t1"], status: "done", revisions } }]);
  firstReply.resolve();
  await busyEnded.promise;
  busyEnded = Promise.withResolvers();
  // A successful batch clears the selection. Select the card again before the independent priority edit.
  priority(selectedList()).props.onChange("P0");
  await busyEnded.promise;
  assert.deepEqual(requests[1], ["/super-kanban/api/command", { op: "task.batch", payload: { ids: ["t1"], priority: "P0", revisions } }]);

  const start = selectedList();
  assert.equal(findButton(start, "确认删除 1 项"), undefined);
  findButton(start, "删除").props.onClick({ detail: 1 });
  assert.deepEqual(Array.from(reviewed.ids), ["t1"]);
  assert.equal(reviewed.revisions.t1, revisions.t1);
  const panel = selectedList(reviewed);
  const cancel = findButton(panel, "取消删除"), confirm = findButton(panel, "确认删除 1 项");
  assert.equal(cancel.props["aria-expanded"], true);
  assert.ok(confirm && confirm !== cancel, "confirmation must be a distinct activation target");
  cancel.props.onClick({ detail: 1 });
  assert.equal(requests.length, 2, "neither opening review nor canceling it deletes anything");

  findButton(selectedList(), "删除").props.onClick({ detail: 1 });
  busyEnded = Promise.withResolvers();
  findButton(selectedList(reviewed), "确认删除 1 项").props.onClick({ detail: 0 });
  await busyEnded.promise;
  assert.deepEqual(requests.slice(2), [["/super-kanban/api/command", { op: "task.batch", payload: { ids: ["t1"], delete: true, revisions } }]]);
});

test("TaskDrawer offers compact inline edits, the lock badge, and prev/next navigation", async () => {
  const requests = [];
  const { plugin } = loadClient({}, {
    inspect: true,
    fetch: async (url, options) => {
      requests.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ ok: true, data: {} }) };
    },
  });
  const task = {
    id: "t2", title: "Inline drawer task", status: "backlog", priority: "P2",
    lockedFields: ["status"], updatedAt: "2026-12-04T00:00:00Z",
  };
  const nav = [];
  const drawer = plugin.TaskDrawer({
    task, tasks: [task], workspaces: [], projects: [], prevTaskId: "t1", nextTaskId: "t3",
    onOpenTask: (id) => nav.push(id), ctxProps: {}, settings: {}, desktopFiles: false,
    onClose: () => {}, onChanged: async () => {}, onAskChat: () => {}, pushToast: () => {},
  });
  const nodes = [...elements(drawer)];
  assert.ok(nodes.some((n) => n.type === "button" && renderedText(n).includes("已锁定 1 项")));
  nodes.find((n) => n.type === "button" && n.props?.["aria-label"] === "下一项任务").props.onClick();
  assert.deepEqual(nav, ["t3"]);
  assert.ok(!nodes.some((n) => n.props?.className === "sk-session-line"), "an unlinked task has no empty source section");
  const priority = nodes.find((n) => n.type === "select" && n.props?.value === "P2");
  await priority.props.onChange({ target: { value: "P0" } });
  assert.deepEqual(requests[0], {
    op: "task.update",
    payload: { id: "t2", patch: { priority: "P0" }, lockFields: ["priority"], expectedUpdatedAt: task.updatedAt },
  });

  const drawerWithProjects = plugin.TaskDrawer({
    task, tasks: [task], workspaces: [],
    projects: [{ id: "p1", name: "核心研发", archived: false }, { id: "p2", name: "文档站点", archived: false }],
    prevTaskId: "t1", nextTaskId: "t3",
    onOpenTask: () => {}, ctxProps: {}, settings: {}, desktopFiles: false,
    onClose: () => {}, onChanged: async () => {}, onAskChat: () => {}, pushToast: () => {},
  });
  const projectPicker = [...elements(drawerWithProjects)].find((n) => n.type === "select" && n.props?.["aria-label"] === "所属项目");
  assert.ok(projectPicker, "drawer uses one predictable project picker even with few projects");
  assert.deepEqual([...elements(projectPicker)].filter(n => n.type === "option").map(renderedText), ["未归属项目", "核心研发", "文档站点"]);
  await projectPicker.props.onChange({ target: { value: "p2" } });
  assert.deepEqual(requests[1], {
    op: "task.update",
    payload: { id: "t2", patch: { projectId: "p2" }, expectedUpdatedAt: task.updatedAt },
  });
});

test("status locking keeps the current status and all unrelated locks without starting an assessment", async () => {
  const writes = [];
  const task = {id:"t1", title:"Verify result", origin:"auto", status:"in_progress", lockedFields:["progress"], progress:35,
    primarySessionId:"s1", updatedAt:"2026-12-14T09:00:00Z"};
  const { plugin } = loadClient({}, { inspect:true, fetch:async (_url,options) => {
    const request = JSON.parse(options.body);
    writes.push(request);
    return {ok:true,json:async () => ({ok:true,data:{...task,lockedFields:request.op === "task.update" ? ["progress","status"] : ["progress"]}})};
  }});
  const render = (overrides={}) => [...elements(plugin.TaskDrawer({ task:{...task,...overrides}, tasks:[task], workspaces:[],
    ctxProps:{}, settings:{}, onChanged:async () => {}, onClose:() => {}, pushToast:() => {} }))];
  const shortcut = nodes => nodes.find(item => item.props?.className === "sk-status-protection");
  const action = nodes => [...elements(shortcut(nodes))].find(item => item.type === "button");
  assert.ok(renderedText(shortcut(render())).includes("自动判断"));
  const pin = action(render());
  assert.equal(renderedText(pin),"固定状态");
  await Promise.all([pin.props.onClick(),pin.props.onClick()]);
  const unpin = action(render({lockedFields:["progress","status"]}));
  assert.equal(renderedText(unpin),"恢复自动判断");
  await unpin.props.onClick();
  await action(render({updatedAt:" "})).props.onClick();
  assert.deepEqual(writes,[
    {op:"task.update",payload:{id:task.id,expectedUpdatedAt:task.updatedAt,patch:{},lockFields:["status"]}},
    {op:"task.unlock",payload:{id:task.id,expectedUpdatedAt:task.updatedAt,fields:["status"]}},
  ]);
  assert.equal(shortcut(render({archived:true})),undefined);
  assert.ok(renderedText(shortcut(render({origin:"manual"}))).includes("重判可更新"));
  assert.ok(renderedText(shortcut(render({primarySessionId:null}))).includes("未固定"));
});

test("a checked plan pending verification supplies no numeric progress to the card or local continuation", () => {
  const { plugin } = loadClient({}, {inspect:true});
  const task = {id:"t1", title:"Check delivered files", status:"in_progress", primarySessionId:"s1", progress:100,
    sessionContext:{sessionId:"s1",verificationPending:true}, subtasks:[{id:"a",text:"Produce files",done:true}]};
  const card = item => plugin.TaskCard({task:item,taskActions:{handlers:()=>({}),button:()=>null}});
  for (const item of [task, {...task,subtasks:[]}, {...task,lockedFields:["status"]},
    {...task,progress:null,lockedFields:["progress"]}]) {
    assert.match(renderedText(card(item)),/待验证/);
    assert.ok(![...elements(card(item))].some(node=>node.props?.role === "progressbar"));
    const prompt = plugin.localContinuePrompt(item,"continue","s1");
    assert.match(prompt,/当前进度：待验证/);
    assert.doesNotMatch(prompt,/0%|1\/1/);
  }
  const manual = {...task,lockedFields:["progress"],progress:43};
  assert.match(renderedText(card(manual)),/手动 43%/);
  assert.match(plugin.localContinuePrompt(manual,"continue","s1"),/当前进度：手动 43%/);
  const incomplete = {...task,subtasks:[...task.subtasks,{id:"b",text:"Review",done:false}]};
  assert.match(renderedText(card(incomplete)),/子任务 1\/2/);
});

test("Wave 2 UI/UX hardening: initialEditing preserved, inline idea delete confirm, ApprovalStrip siblings, narrow project CSS", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const task = { id: "t1", title: "Edit target", status: "backlog", priority: "P1", lockedFields: ["status", "goal"], updatedAt: "2026-12-06T00:00:00Z" };
  const editDrawer = plugin.TaskDrawer({
    task, tasks: [task], workspaces: [], projects: [], initialEditing: true,
    onOpenTask: () => {}, ctxProps: {}, settings: {}, desktopFiles: false,
    onClose: () => {}, onChanged: async () => {}, onAskChat: () => {}, pushToast: () => {},
  });
  const editNodes = [...elements(editDrawer)];
  assert.ok(editNodes.some((n) => n.props?.className === "sk-edit-fields"), "initialEditing=true must stay in edit mode on mount");

  // ApprovalStrip uses sibling buttons rather than nested interactive <article role="button">
  const strip = plugin.ApprovalStrip({
    items: [{ key: "s1:p1", id: "s1", title: "Approve write", label: "等待授权", toolName: "shell", headline: "npm test" }],
    onApprove: () => {},
  });
  const stripNodes = [...elements(strip)];
  const article = stripNodes.find((n) => n.type === "article");
  assert.equal(article.props?.role, undefined, "ApprovalStrip article must not nest button inside role=button");
  assert.equal(stripNodes.filter((n) => n.type === "button" && n.props?.className?.includes("sk-pin-")).length, 2);

  // IdeaPad no longer uses window.confirm and supports blocked inert isolation
  assert.doesNotMatch(source, /window\.confirm/);
  const blockedPad = plugin.IdeaPad({ ideas: [], draft: "", blocked: true, reload: async () => {}, onClose: () => {}, pushToast: () => {} });
  assert.equal(blockedPad.props?.inert, "");

  // Narrow project view keeps .sk-narrow-views visible and board allows horizontal scroll
  assert.match(source, /\.sk-slimbar\.is-project-view>:not\(\.sk-view-switch,\.sk-view-picker,\.sk-narrow-views\)\{display:none\}/);
  assert.match(source, /\.sk-board-v3\{grid-template-columns:var\(--sk-col-tpl,repeat\(4,minmax\(0,1fr\)\)\);overflow-x:auto;overscroll-behavior-x:contain\}/);
  assert.match(source, /@media \(forced-colors:active\)/);
});

test("v0.13 DSH-native UX: initial/empty scan renders 4-column skeleton, scan banner spinner & result tone", () => {
  // 1. Empty board while scan is running renders BoardSkeleton instead of blank null
  const runningScan = {
    state: "running", first: true, mode: "incremental", processed: 2, total: 5,
    startedAt: new Date().toISOString(),
  };
  const { registrations, plugin } = loadClient({}, {
    inspect: true,
    view: "board",
    snapshot: { tasks: [], workspaces: [{ id: "ws1", title: "Aurora", included: true }], scan: runningScan },
  });
  const page = registrations.get("main").render({}).children[0];
  const tree = [...elements(page.type(page.props))];
  assert.ok(tree.some((n) => n.props?.className?.includes("sk-scan-banner is-scanning")), "running scan uses .sk-scan-banner.is-scanning");
  assert.ok(tree.some((n) => n.props?.className === "sk-scan-spinner"), "running scan shows inline spinner");
  const skelCall = tree.find((n) => n.type?.name === "BoardSkeleton");
  assert.ok(skelCall && skelCall.props?.scanning === true, "empty scanning board renders BoardSkeleton with scanning=true");

  // 2. BoardSkeleton renders 4 status columns in wide mode and single-column tabs in narrow mode
  const wideSkel = [...elements(plugin.BoardSkeleton({ narrow: false, scanning: true }))];
  assert.equal(wideSkel.filter((n) => n.props?.className === "sk-col sk-skel-col").length, 4);
  assert.ok(wideSkel.some((n) => n.props?.className?.includes("sk-skeleton-board") && n.props?.className?.includes("is-scanning")));
  const narrowSkel = [...elements(plugin.BoardSkeleton({ narrow: true, scanning: false }))];
  assert.ok(narrowSkel.some((n) => n.props?.className?.includes("sk-skeleton-narrow")));
  assert.equal(narrowSkel.filter((n) => n.props?.className === "sk-skel-card").length, 3);

  // 3. Scan result banner preserves className contract while exposing semantic data-tone
  const doneScan = {
    state: "done", manual: true, mode: "incremental", workspaceId: "ws1", workspaceTitle: "Aurora",
    newTasks: 1, updatedTasks: 0, message: "扫描完成", resultKind: "complete",
    startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(),
  };
  const doneView = loadClient({}, { view: "board", snapshot: { tasks: [], workspaces: [], scan: doneScan } });
  const donePage = doneView.registrations.get("main").render({}).children[0];
  const resultBanner = [...elements(donePage.type(donePage.props))].find((n) => n.props?.className === "sk-board-notice sk-scan-result");
  assert.equal(resultBanner?.props?.["data-tone"], "done");
});

test("v0.13 DSH-native UX: card fresh/semantic classes, accepted drawer badge, project progress, reduced-motion guard", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const taskActions = { handlers: () => ({}), button: () => null };
  const baseTask = {
    id: "t-fresh", title: "Aurora login animation", status: "in_progress", priority: "P1",
    progress: 60, workspaceTitle: "Aurora", lastActivityAt: new Date().toISOString(),
    sessionContext: { isLive: true },
    pendingSessions: [{ key: "s1:c1", id: "s1", label: "工具审批", toolName: "shell", canAct: true, canAnswer: () => true }],
  };
  const card = plugin.TaskCard({
    task: baseTask, signal: null, freshKind: "added", enterIndex: 2,
    onOpen: () => {}, onApprove: () => {}, onAccept: () => {}, taskActions,
    onDragStart: () => {}, onDragEnd: () => {}, dragging: false,
  });
  assert.match(card.props.className, /\bis-running\b/);
  assert.match(card.props.className, /\bhas-approval\b/);
  assert.match(card.props.className, /\bis-fresh-added\b/);
  assert.equal(card.props["data-fresh"], "added");
  assert.equal(card.props.style?.["--sk-enter-i"], 2);

  // Accepted drawer button receives .is-accepted styling, unaccepted ready task uses primary
  const acceptedTask = {
    id: "t-acc", title: "Delivered report", status: "done", completionBasis: "user", priority: "P2",
    history: [{ kind: "status", action: "accept", from: "in_progress", to: "done", by: "user" }],
    updatedAt: "2026-12-06T00:00:00Z",
    artifacts: [{ id: "a1", kind: "deliverable", name: "report.md", path: "docs/report.md" }],
  };
  const drawer = plugin.TaskDrawer({
    task: acceptedTask, tasks: [acceptedTask], workspaces: [], projects: [],
    onOpenTask: () => {}, ctxProps: {}, settings: {}, desktopFiles: false,
    onClose: () => {}, onChanged: async () => {}, onAskChat: () => {}, pushToast: () => {},
  });
  const accBtn = [...elements(drawer)].find((n) => n.type === "button" && renderedText(n).includes("已人工验收"));
  assert.ok(accBtn && accBtn.props.className.includes("is-accepted"), "accepted drawer button uses .is-accepted class");
  const unacceptedTask = { ...acceptedTask, id: "t-wait", status: "in_progress", completionBasis: null };
  const waitDrawer = plugin.TaskDrawer({
    task: unacceptedTask, signal: { kind: "acceptance", label: "待验收" }, tasks: [unacceptedTask], workspaces: [], projects: [],
    onOpenTask: () => {}, ctxProps: {}, settings: {}, desktopFiles: false,
    onClose: () => {}, onChanged: async () => {}, onAskChat: () => {}, pushToast: () => {},
  });
  const waitBtn = [...elements(waitDrawer)].find((n) => n.type === "button" && renderedText(n).includes("确认验收"));
  assert.ok(waitBtn && waitBtn.props.className.includes("primary"), "ready-to-accept drawer button uses .primary class");
  const draftBtn = [...elements(waitDrawer)].find((n) => n.type === "button" && renderedText(n) === "生成核验草稿");
  assert.ok(draftBtn && !draftBtn.props.className.includes("primary"));

  // ProjectsView renders DSH-native progress bar when workspace has tasks
  const projTree = [...elements(plugin.ProjectsView({
    projects: [], workspaces: [{ id: "w1", title: "Aurora", included: true }],
    tasks: [acceptedTask, { ...baseTask, workspaceId: "w1" }, { ...acceptedTask, id: "t-w1", workspaceId: "w1" }],
    historicalIds: new Set(), signals: new Map(),
    onOpen: () => {}, onWorkspace: () => {}, onEdit: () => {}, onNew: () => {}, today: "2026-12-06",
  }))];
  assert.ok(projTree.some((n) => n.props?.className === "sk-project-progress"), "project card shows DSH progress bar");

  // CSS reduced-motion guard covers all v0.13 animations and preserves DSH tokens
  assert.match(source, /\.sk-skeleton-board\.sk-loading-v3\{display:grid/);
  assert.match(source, /\.sk-card\.sk-card-v3\.is-fresh-added\{/);
  assert.match(source, /\.sk-continue-draft-field\.is-polishing::after\{/);
  assert.match(source, /@media \(prefers-reduced-motion:reduce\)\{[\s\S]*\.sk-skel-line[\s\S]*\.sk-card\.sk-card-v3\.is-fresh-added[\s\S]*animation:none!important\}/);
});

test("v0.14 UX standardization: uniform project cards, folded project header strip, 4-slot task cards, and external tasks in floating summary", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const now = Date.now();

  // 1. ProjectsView cards use uniform 4-section layout (h4 title, evidence-backed completion ratio, QuickMenuButton instead of <details>)
  const workspaces = [
    { id: "w1", title: "dsh-super-kanban", path: "/demo/a", included: true },
    { id: "w2", title: "empty-ws", path: "/demo/b", included: true },
  ];
  const tasks = [
    { id: "t1", title: "Active task", status: "in_progress", workspaceId: "w1", lastActivityAt: now },
    { id: "t2", title: "Done task", status: "done", workspaceId: "w1", lastActivityAt: now },
  ];
  const projNodes = [...elements(plugin.ProjectsView({
    projects: [], workspaces, tasks,
    connections: [{ scope: "ws:w1", tool: "codex", directory: "/demo/a" }],
    historicalIds: new Set(), signals: new Map(),
    onOpen: () => {}, onWorkspace: () => {}, onEdit: () => {}, onNew: () => {}, today: "2026-12-06",
  }))];
  assert.equal(projNodes.filter((n) => n.type === "h4").length, 2, "project card headings use h4 under h3 section");
  assert.equal(projNodes.filter((n) => n.props?.className === "sk-project-progress").length, 1, "an empty project has no implied progress");
  const ratio = projNodes.filter((n) => n.props?.className?.includes("sk-project-ratio"));
  assert.equal(ratio.length, 1);
  assert.equal(renderedText(ratio[0]), "完成 1/2");
  assert.ok(!projNodes.some((n) => n.props?.className === "sk-project-more"), "no layout-breaking <details class='sk-project-more'> inside grid cards");
  assert.equal(projNodes.filter((n) => n.type?.name === "QuickMenuButton").length, 2, "each project card uses uniform QuickMenuButton");

  // 2. Scoped project board folds overview strip by default when tasks exist
  const scoped = loadClient({}, {
    view: "board",
    filters: { workspace: "w1", activity: "recent" },
    snapshot: {
      tasks,
      workspaces,
      localSources: [{ scope: "ws:w1", directory: "/demo/a", tool: "codex" }],
    },
  });
  const scopedPage = scoped.registrations.get("main").render({}).children[0];
  const scopedTree = [...elements(scopedPage.type(scopedPage.props))];
  const toggle = scopedTree.find((n) => n.type === "button" && n.props?.className === "sk-project-strip-meta");
  assert.equal(toggle.props["aria-expanded"], false, "project top overview is collapsed by default when board already has tasks");
  assert.ok(scopedTree.some((n) => n.props?.id === toggle.props["aria-controls"] && n.props.hidden));

  // 3. A task with unknown progress has a structured origin, but no fake progress value or rail.
  const card = plugin.TaskCard({
    task: {
      id: "ext-1", title: "Codex refactor task", status: "backlog", priority: "P2",
      workspaceTitle: "dsh-super-kanban", lastActivityAt: now,
      externalRefs: [{ tool: "codex", nativeId: "c1", directory: "/demo/a", title: "Codex refactor task", at: now }],
    },
    signal: null, onOpen: () => {}, onApprove: () => {}, onAccept: () => {},
    taskActions: { handlers: () => ({}), button: () => null },
    onDragStart: () => {}, onDragEnd: () => {}, dragging: false,
  });
  const cardNodes = [...elements(card)];
  assert.ok(cardNodes.some((n) => n.props?.className === "sk-card-origin"));
  assert.ok(cardNodes.some((n) => n.props?.className === "sk-card-focus"));
  assert.ok(!cardNodes.some((n) => n.props?.className?.includes("sk-card-progress-v3") || n.props?.role === "progressbar"));

  // 4. Floating summary includes external-tool-only tasks instead of hiding them
  const extOnlyTask = {
    id: "ext-only", title: "Antigravity task", status: "in_progress", lastActivityAt: now,
    externalRefs: [{ tool: "antigravity", nativeId: "ag1", directory: "/demo/a", title: "Antigravity task", at: now }],
  };
  const floatSum = plugin.floatingSummary([extOnlyTask], new Map(), 7, now);
  assert.deepEqual(Array.from(floatSum.recent, (row) => row.task.id), ["ext-only"]);

  // 5. CSS enforces equal-height project grid, standard task card height, and folded strip
  assert.match(source, /\.sk-project-grid\{align-items:stretch;gap:12px\}/);
  assert.match(source, /\.sk-project-fold\{/);
  assert.match(source, /\.sk-source-mode-tabs\{/);
});

test("the failed attention action opens the failed source, never an unrelated primary or artifact session", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const task = { id:"fail", title:"Interrupted pipeline", status:"blocked", primarySessionId:"unrelated-primary",
    sessionContext:{ sessionId:"failed-source", lastTurnEnd:"error", isLive:false },
    artifacts:[{kind:"deliverable", path:"report.md", sessionId:"unrelated-delivery"}] };
  const opens=[];
  const result=plugin.TaskCollection({ mode:"attention", tasks:[task],
    signals:new Map([[task.id,{ sessionId:"failed-source", rank:1, label:"执行失败" }]]),
    taskActions:{handlers:()=>({}),button:()=>null}, onContinue:()=>assert.fail("must not start a continuation"),
    onAccept:()=>assert.fail("must not accept the task"), openSession:(id, owner)=>opens.push([id,owner]) });
  const action=[...elements(result)].find(n=>n.type==="button" && renderedText(n)==="打开失败会话");
  assert.ok(action); assert.match(action.props.className,/\bprimary\b/);
  action.props.onClick();
  assert.deepEqual(opens,[["failed-source",task]]);
});


test("INT-102: sidebar label preference distinguishes the two task boards", () => {
  const { registrations: defaultRegs } = loadClient({}, { snapshot: { tasks: [] } });
  assert.equal(defaultRegs.get("sidebar.panellist").config.label(), "任务总览");
  const { registrations: oldLabel } = loadClient({}, { snapshot: { tasks: [] }, prefs: { version: 2, distinguishTaskboardEntry: false } });
  assert.equal(oldLabel.get("sidebar.panellist").config.label(), "任务看板");
});

test("INT-102: read-only session matching links a Super Kanban task to dsh-taskboard candidates", () => {
  const { plugin } = loadClient({}, { inspect: true });
  const skTask = { id: "sk1", primarySessionId: "s1", sessions: [{ id: "s1" }, { id: "s2" }] };
  const board = { tasks: [
    { id: "tb1", title: "TB 1", executions: [{ sessionId: "s2" }] },
    { id: "tb2", title: "TB 2", claimedBy: "other" },
    { id: "tb3", title: "TB 3", execution: { reuseSessionId: "s1" } },
  ] };
  assert.deepEqual(Array.from(plugin.taskboardLinksForTask(skTask, board), (link) => link.id), ["tb1", "tb3"]);
  assert.equal(plugin.taskboardLinksForTask({ ...skTask, primarySessionId: null, sessions: [] }, board).length, 0);
  assert.equal(plugin.taskboardLinksForTask(skTask, { tasks: [] }).length, 0);
});
