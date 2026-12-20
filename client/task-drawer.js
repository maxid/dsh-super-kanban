function taskDraftText(draft) {
  // Include every editable field, not only the patch. Keep multiline content verbatim.
  return Object.entries(draft).map(([field, value]) => lockedFieldLabel(field) + "\n" + (value ?? "")).join("\n\n");
}

// Line breaks, font and drawer width (not character count) determine whether a citation is clipped.
function EvidenceQuote({ text }) {
  const ref = React.useRef(null);
  const id = React.useId();
  const [expanded, setExpanded] = React.useState(false);
  const [clipped, setClipped] = React.useState(false);
  React.useLayoutEffect(() => {
    const node = ref.current;
    if (expanded || !node) return;
    const measure = () => setClipped(node.scrollHeight > node.clientHeight + 1);
    measure();
    const win = node.ownerDocument.defaultView;
    if (typeof win?.ResizeObserver === "function") {
      const observer = new win.ResizeObserver(measure);
      observer.observe(node);
      return () => observer.disconnect();
    }
    win?.addEventListener("resize", measure);
    return () => win?.removeEventListener("resize", measure);
  }, [expanded, text]);
  return h(React.Fragment, null,
    h("p", { id, ref, className: cx("sk-ev-quote", expanded && "open") }, text),
    (clipped || expanded) ? h("button", { type: "button", className: "sk-ev-more",
      "aria-controls": id, "aria-expanded": expanded, onClick: () => setExpanded(value => !value) }, expanded ? t("收起") : t("展开全文")) : null);
}

// Facts about the original card, the latest saved assessment and human acceptance are independent.
function traceCreationLabel(task) {
  switch (cardCreationSource(task)) {
    case "manual": return t("手动建卡");
    case "local-tool-manual": return t("从本地工具手动建卡");
    case "local-tool": return task.creationTrigger === "manual" ? t("从本地工具手动建卡") : t("本地工具自动建卡");
    case "rules": return t("本地规则建卡");
    case "llm": return t("AI 模型建卡");
    case "session": return t("DSH 会话自动建卡");
    case "auto": return t("自动建卡");
    default: return t("未记录");
  }
}
function traceEngine(engine) {
  return engine === "llm" ? t("AI 模型") : engine === "rules" ? t("本地规则") : t("引擎未记录");
}
function assessmentReceipt(data, id) {
  const sameCard = data?.task?.id === id;
  const unchanged = sameCard && (data.ignored === true || data.unchanged === true);
  const applied = sameCard && ["llm", "rules"].includes(data.engine) && !unchanged;
  const facts = [];
  // Old hosts can return engine=rules when the AI chose to ignore a card; it is not an applied rules result.
  if (applied) facts.push(traceEngine(data.engine));
  if ((applied || unchanged) && Number(data.tokens) > 0) facts.push(`${fmtTokens(data.tokens)} tokens`);
  return {
    title: unchanged ? t("本次研判：卡片未变") : applied ? t("本次研判完成") : t("本次结果未确认"),
    text: [sameCard && data.message || (!applied && !unchanged ? t("请刷新看板，核对这张卡的最新记录。") : ""), ...facts].filter(Boolean).join(" · "),
    warn: !unchanged && !applied,
  };
}
function focusTaskDisclosure(panel) {
  if (!panel) return;
  panel.open = true;
  const heading = panel.querySelector("summary");
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: "nearest" });
}

// Both the status shortcut and the full field list operate on the same revision.
function useFieldProtection({ task, beforeChange, onChanged, blocked }) {
  const flight = React.useRef(null);
  const [pending, setPending] = React.useState(""), [reply, setReply] = React.useState(null);
  React.useLayoutEffect(() => {
    setPending(""); setReply(null);
    return () => { flight.current = null; };
  }, [task.id, task.createdAt]);
  const current = reply?.base === task.updatedAt && reply?.locks ? reply.locks : Array.isArray(task.lockedFields) ? task.lockedFields : [];
  const known = [...EDITABLE_FIELDS, "subtasks", "artifacts", "issues", "tags", "keyFacts", "milestones", "nextSteps"];
  const has = field => current.includes(field) || (field === "goal" && current.includes("goalObject"));
  // Keep a formerly protected legacy field's switch in place while it has keyboard focus.
  const fields = known.filter(field => EDITABLE_FIELDS.includes(field) || has(field) || reply?.touched === field);
  const label = field => ({
    tags:t("标签"), keyFacts:t("关键事实"), milestones:t("里程碑"), nextSteps:t("下一步"),
  })[field] || lockedFieldLabel(field);
  const toggle = async field => {
    if (task.archived || blocked || flight.current || !fields.includes(field) || !beforeChange()) return;
    const next = !has(field), owner = {};
    const unlock = field === "goal" ? ["goal", "goalObject"].filter(key => current.includes(key)) : [field];
    const revision = reply?.base === task.updatedAt && reply?.revision ? reply.revision : task.updatedAt;
    if (typeof revision !== "string" || !revision.trim()) {
      setReply({error:true, touched:field, text:t("未确认保护设置，请核对当前状态。")});
      return;
    }
    flight.current = owner; setPending(field); setReply(previous => previous ? {...previous, text:""} : null);
    try {
      const answer = await command(next ? "task.update" : "task.unlock", {id:task.id, expectedUpdatedAt:revision,
        ...(next ? {patch:{}, lockFields:[field]} : {fields:unlock})});
      if (flight.current !== owner) return;
      const saved = answer?.data;
      const locks = Array.isArray(saved?.lockedFields) ? saved.lockedFields : null;
      const confirmed = saved?.id === task.id && locks && typeof saved.updatedAt === "string" && saved.updatedAt.trim() &&
        (next ? locks.includes(field) : unlock.every(key => !locks.includes(key)));
      setReply(confirmed ? {base:task.updatedAt, revision:saved.updatedAt, locks, touched:field,
        text:next ? t("已保护「{0}」。", [label(field)]) : t("已取消「{0}」的保护。", [label(field)])} :
        {error:true, touched:field, text:t("未确认保护设置，请核对当前状态。")});
    } catch (cause) {
      if (flight.current === owner) setReply({error:true, touched:field, text:cause.status === 409 ?
        t("卡片已变化，请核对当前保护设置。") : t("未确认保护设置，请核对当前状态。")});
    } finally {
      if (flight.current === owner) {
        try { await onChanged(); } catch { /* Receipt stands; the board reports readback failures. */ }
        if (flight.current === owner) { flight.current = null; setPending(""); }
      }
    }
  };
  return { current, has, fields, label, toggle, reply, pending, busy:Boolean(pending || blocked) };
}

// A lock badge is an invitation to inspect, never a command to unlock every field.
function FieldProtection({ task, panelRef, protection }) {
  const { has, fields, label, toggle, reply, pending, busy } = protection;
  const count = fields.filter(has).length;
  return h("details", {ref:panelRef, className:"sk-field-protection"},
    h("summary", null, t("字段保护"), count ? h("small", null, t("已保护 {0} 项", [count])) : null),
    h("p", {className:"sk-note-tiny"}, task.archived ? t("归档任务的保护设置只读。") :
      t("勾选后，研判会保留该字段。取消保护不会立即改卡或调用模型。")),
    h("fieldset", {className:"sk-field-locks", "aria-busy":Boolean(pending) || undefined},
      h("legend", {className:"sk-sr-only"}, t("手动保护的字段")),
      fields.map(field => h("label", {key:field},
        h("input", {type:"checkbox", checked:has(field), disabled:Boolean(task.archived),
          "aria-disabled":busy || undefined, onChange:() => toggle(field)}), label(field)))),
    h("span", {role:"status", className:"sk-field-lock-receipt", "data-tone":reply?.error ? "warn" : undefined},
      pending ? t("保存中…") : reply?.text));
}

/* INT-102: read-only lookup of the dsh-taskboard tasks that share a session
   with this Super Kanban card. The other plugin's state route is same-origin
   and owner-authenticated; any failure simply hides the link. */
function taskboardExecutionSessionIds(task) {
  const ids = new Set();
  if (typeof task?.claimedBy === "string" && task.claimedBy) ids.add(task.claimedBy);
  for (const e of task?.executions || []) if (typeof e?.sessionId === "string" && e.sessionId) ids.add(e.sessionId);
  for (const key of ["reuseSessionId", "autoReuseSessionId"]) {
    const id = task?.execution?.[key];
    if (typeof id === "string" && id) ids.add(id);
  }
  return ids;
}

function taskboardLinksForTask(task, data) {
  const sessions = new Set([task?.primarySessionId, ...(task?.sessions || []).map((s) => s.id)].filter((id) => typeof id === "string" && id));
  if (!sessions.size) return [];
  return (Array.isArray(data?.tasks) ? data.tasks : [])
    .filter((candidate) => candidate && typeof candidate.id === "string" &&
      [...taskboardExecutionSessionIds(candidate)].some((id) => sessions.has(id)))
    .slice(0, 4)
    .map((candidate) => ({ id: candidate.id, title: typeof candidate.title === "string" ? candidate.title : candidate.id }));
}

function TaskboardLinks({ task }) {
  const [links, setLinks] = React.useState(null);
  const key = [task.id, task.primarySessionId || "", ...(task.sessions || []).map((s) => s.id || "")].join("|");
  React.useEffect(() => {
    let active = true;
    setLinks(null);
    void (async () => {
      try {
        const response = await fetch("/dsh-taskboard/state", { credentials: "same-origin" });
        if (!response.ok) return;
        const data = await response.json();
        if (active) setLinks(taskboardLinksForTask(task, data));
      } catch {
        if (active) setLinks(null);
      }
    })();
    return () => { active = false; };
  }, [key]);
  if (!links?.length) return null;
  return h("div", { className: "sk-drawer-sec sk-drawer-integration" },
    h("h3", { className: "sk-drawer-sec-title" }, t("dsh-taskboard 执行任务")),
    ...links.map((link) => h("button", { key: link.id, type: "button", className: "sk-btn sk-integration-link",
      onClick: () => { try { window.dispatchEvent(new CustomEvent("dsh-taskboard:focus-task", { detail: { id: link.id } })); } catch { /* event bridge unavailable */ } } },
      t("在 dsh-taskboard 查看：{0}", [link.title]))));
}

function TaskDrawer({ task, missingSource = false, onDraftStatus, onDiscardDraft, signal, tasks, workspaces, projects = [], onOpenTask: navigateToTask, prevTaskId, nextTaskId, initialEditing = false, initialSection = null, continueOpen = false, onContinue, ctxProps, settings, aiRoute, budgetEmpty, desktopFiles, onClose, onChanged, onAskChat, pushToast }) {
  const host = (ctxProps && ctxProps.host) || {};
  const goal = goalInfoOf(task);
  const session = sessionContextOf(task);
  const issuePanel = React.useRef(null);
  const openIssues = () => {
    const panel = issuePanel.current;
    if (!panel) return;
    panel.open = true;
    const target = panel.querySelector("summary");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  };
  const currentEditValues = () => ({
    title: task.title || "",
    goal: (goal && goal.text) || "",
    acceptanceCriteria: task.acceptanceCriteria || "",
    projectId: task.projectId || "",
    notes: task.notes || "",
    dueDate: task.dueDate || "",
    status: task.status || "backlog",
    priority: task.priority || "P2",
    progress: pct(task.progress),
  });
  const [draft, setDraft] = React.useState(currentEditValues);
  const [editing, setEditing] = React.useState(() => Boolean(initialEditing));
  const [quickBusy, setQuickBusy] = React.useState("");
  const quickPending = React.useRef(false);
  const [planningFocus, setPlanningFocus] = React.useState(null);
  const [saving, setSaving] = React.useState(false);
  const pendingSave = React.useRef(false);
  const saveOrigin = React.useRef(null);
  const editButton = React.useRef(null), goalButton = React.useRef(null), editReturnField = React.useRef(null);
  const [subtasksExpanded, setSubtasksExpanded] = React.useState(initialSection === "remaining");
  const firstIncompleteRef = React.useRef(null), checklistHeading = React.useRef(null);
  const deliveryRef = React.useRef(null);
  const focusChecklist = React.useRef(initialSection === "remaining");
  const [checklistRequest, setChecklistRequest] = React.useState(0);
  const openRemaining = () => {
    focusChecklist.current = true;
    setSubtasksExpanded(true);
    setChecklistRequest(n => n + 1);
  };
  const [evidenceOpen, setEvidenceOpen] = React.useState(false);
  const [evidenceSession, setEvidenceSession] = React.useState("");
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const tracePanel = React.useRef(null), linksPanel = React.useRef(null), protectionPanel = React.useRef(null);
  const [moreAnchor, setMoreAnchor] = React.useState(null);
  const [footerAnchor, setFooterAnchor] = React.useState(null);
  const [acceptBusy, setAcceptBusy] = React.useState(false);
  const acceptTrigger = React.useRef(null);
  const acceptedBadge = React.useRef(null);
  const [newSubtask, setNewSubtask] = React.useState("");
  const subtaskInput = React.useRef(null);
  const [enteringSubtask, setEnteringSubtask] = React.useState(false);
  const subtaskFormId = React.useId();
  React.useLayoutEffect(() => { if (enteringSubtask) subtaskInput.current?.focus(); }, [enteringSubtask]);
  const externalPanel = React.useRef(null);
  const [issueText, setIssueText] = React.useState(""), [issueBusy, setIssueBusy] = React.useState("");
  const issueInput = React.useRef(null), issueRevision = React.useRef(0), issueFlight = React.useRef(null);
  const changeIssue = value => { issueRevision.current++; setIssueText(value); };
  React.useLayoutEffect(() => () => { issueFlight.current = null; }, [task.id, task.createdAt]);
  const [subtaskBusy, setSubtaskBusy] = React.useState("");
  const subtaskPending = React.useRef(false), subtaskDraftVersion = React.useRef(0);
  const [optimisticSubtasks, setOptimisticSubtasks] = React.useState(null);
  const deletion = useTaskDeleteReview(moreAnchor ? task : null, pushToast);
  const editBase = React.useRef(null);
  const [missingId, setMissingId] = React.useState(null);
  const missing = missingSource || missingId === task.id;
  const missingRef = React.useRef(missing);
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const recoveryText = React.useRef(null);
  const discardTrigger = React.useRef(null);
  const cancelDiscard = React.useRef(null);
  const [analyzeBusy, setAnalyzeBusy] = React.useState(false);
  const [analyzeReceipt, setAnalyzeReceipt] = React.useState(null);
  const analyzeFlight = React.useRef(null);
  const hasAnalysisSource = Boolean(task.primarySessionId || task.sessions?.[0]?.id);
  const protection = useFieldProtection({ task, beforeChange: () => beforeLeave(), onChanged,
    blocked: quickBusy || acceptBusy || analyzeBusy || saving });
  const locked = protection.current;
  const statusLocked = protection.has("status");
  // A manually created task can only change status on an explicit reassessment.
  const statusMode = !hasAnalysisSource ? t("未固定") : task.origin === "manual" ? t("重判可更新") : t("自动判断");
  const unlockAction = !hasAnalysisSource ? t("取消固定") : task.origin === "manual" ? t("允许重判更新") : t("恢复自动判断");
  React.useLayoutEffect(() => {
    setAnalyzeBusy(false); setAnalyzeReceipt(null);
    return () => { analyzeFlight.current = null; };
  }, [task.id, task.createdAt]);
  const dialogRef = React.useRef(null);
  const roomy = useRoomyPanel(dialogRef);
  const titleId = React.useId();
  const createNativeReview = (mode, id) => ({ mode, id:task.id, createdAt:task.createdAt, expectedUpdatedAt:task.updatedAt,
    taskTitle:task.title, sessionId:id, title:task.sessions?.find(entry => entry.id === id)?.title || (id === session.sessionId ? session.title : id) });
  const [initialNativeReview] = React.useState(() => {
    if (initialSection === "archive-session" && !task.archived && canOfferLinkedArchive(task, host)) return createNativeReview("archive-task", task.primarySessionId);
    if (initialSection === "restore-session" && reviewedNativeLink(task, session.sessionId)) return createNativeReview("restore", session.sessionId);
    return null;
  });
  const [nativeReview, setNativeReview] = React.useState(null);
  const nativeTrigger = React.useRef(null), [, refreshNative] = React.useState(0);
  React.useEffect(() => { if (initialNativeReview) setNativeReview(initialNativeReview); }, [initialNativeReview]);
  React.useEffect(() => {
    if (typeof host.watchNativeArchive !== "function") return;
    return host.watchNativeArchive(() => refreshNative(n => n + 1));
  }, [host.watchNativeArchive]);

  const subtasks = optimisticSubtasks || subtasksOf(task);
  const subtaskDone = subtasks.filter((item) => item.done).length;
  const firstIncomplete = subtasks.find(item => !item.done);
  const facts = keyFactsOf(task);
  const artifacts = artifactsOf(task);
  const primaryArtifact = primaryArtifactOf(artifacts);
  const otherArtifacts = artifacts.filter((item) => item !== primaryArtifact);
  const pending = task.pendingSessions || [];
  const ready = signal?.kind === "acceptance";
  const accepted = isAccepted(task);
  const manual = manualCompletionInfo(task);
  const canAccept = canAcceptTask(task, primaryArtifact);
  const sessionCompletion = sessionCompletionLabel(task);
  const reviewDelivery = ready || Boolean(sessionCompletion && !taskRunningLabel(task) && !pending.length);
  const showAcceptance = reviewDelivery || Boolean(manual) || task.needsAcceptanceReview === true;
  const focusAcceptance = reviewDelivery && canAccept && !accepted;
  const issueSignal = signal?.kind === "issue";
  const focusIssues = issueSignal && !focusAcceptance && !pending.length && !task.archived;
  const overviewSignal = (showAcceptance && ready) || issueSignal ? null : signal;
  const remainingSubtasks = unfinishedSubtasks(task);
  const nextSteps = Array.isArray(task.nextSteps) ? task.nextSteps : [];
  // Match the board: concrete checklist counts, a recorded percentage, or no fabricated progress.
  const value = pct(task.progress);
  const bounded = boundedTodoProgress(task);
  const useChecklist = !bounded && subtasks.length > 0 && !hasPendingSessionTurn(task) && !(locked.includes("progress") && value !== null);
  const progressText = bounded ? taskProgressLabel(task) : useChecklist ? t("子任务 {0}/{1}", [subtaskDone, subtasks.length]) :
    value === null ? "" : locked.includes("progress") ? t("手动 {0}%", [value]) :
    task.ai?.engine === "llm" ? t("估计 {0}%", [value]) : t("进度 {0}%", [value]);
  const aiInfo = aiInfoOf(task);
  // 新旧兼容：有 provider 时显示「provider 显示名 / model」；旧任务只有 model 时保持单模型名样式。
  const aiModelText =
    aiInfo && aiInfo.engine === "llm"
      ? [aiInfo.provider ? providerLabel(aiInfo.provider) : "", aiInfo.model].filter(Boolean).join(" / ")
      : "";
  // 「可能已过期」只在会话在研判之后又产生了活动时提示：没有新活动时，
  // 旧研判仍然有效；按扫描间隔判断会让所有旧任务都误报过期。
  const lastActivityAt = Number((task.sessionContext && task.sessionContext.lastActivityAt) || task.lastActivityAt) || 0;
  const aiStale = Boolean(aiInfo && aiInfo.analyzedAt && lastActivityAt > aiInfo.analyzedAt);
  const refs = Array.isArray(task.externalRefs) ? task.externalRefs : [];
  const externalOnly = refs.length > 0 && !session.sessionId && !hasAnalysisSource;
  const toolLabels = [...new Set(refs.map(ref => toolNameOf(ref.tool)).filter(Boolean))].join(" / ");
  const lastSourceActivity = refs.reduce((at, ref) => Math.max(at, timeValue(ref.at) || 0), 0);
  const files = Array.isArray(task.localFiles) ? task.localFiles : [];
  // The external index supplies a title and activity, never a transcript or generated task brief.
  // This describes what is linked NOW, not who created the card or whether a grant is active.
  const bareExternal = externalOnly && !goal?.text && !task.notes && !task.acceptanceCriteria &&
    !subtasks.length && !task.issues?.length && !artifacts.length && !files.length && !facts.length &&
    !nextSteps.length && !task.evidence?.length && !showAcceptance && !pending.length;
  const briefText = goal?.text || task.notes || "";
  const showBrief = briefText && briefText !== task.title && briefText !== (overviewSignal?.text || nextSteps[0]);
  const evidence = (task.evidence || []).slice(0, 8).sort((a, b) => (b.time || 0) - (a.time || 0) || (b.seq || 0) - (a.seq || 0));
  const evidenceSources = new Map(evidence.filter((item) => item.sessionId).map((item) => [item.sessionId, item.sessionTitle || item.sessionId]));
  const evidenceScope = evidenceSources.has(evidenceSession) ? evidenceSession : "";
  const visibleEvidence = evidenceScope ? evidence.filter((item) => item.sessionId === evidenceScope) : evidence;
  const history = Array.isArray(task.history) ? task.history.slice().reverse().slice(0, 20) : [];

  React.useEffect(() => {
    if (!accepted || !acceptTrigger.current) return;
    if (document.activeElement === document.body || document.activeElement === acceptTrigger.current) {
      acceptedBadge.current?.focus();
    }
    acceptTrigger.current = null;
  }, [accepted]);

  const resetDraft = () => {
    const values = currentEditValues();
    editBase.current = { values, updatedAt: task.updatedAt };
    setDraft(values);
  };

  const editPlanning = (field) => {
    editReturnField.current = field;
    resetDraft();
    setPlanningFocus(field);
    setEditing(true);
  };

  React.useLayoutEffect(() => {
    if (!editing || !planningFocus) return;
    dialogRef.current?.querySelector(`[data-planning-field="${planningFocus}"]`)?.focus();
    setPlanningFocus(null);
  }, [editing, planningFocus]);

  const values = currentEditValues();
  const changes = draftChanges(editBase.current?.values || values, draft, values);
  const editDirty = editing && Object.keys(changes.patch).length > 0;
  const subtaskHint = subtaskBusy === "add" ? t("正在添加子任务，请稍候。") : newSubtask.trim() ? t("这条子任务还没添加。请先添加，或清空输入。") : "";
  const issueHint = issueBusy === "add" ? t("正在记录问题，请稍候。") : issueText.trim() ? t("这个问题还没添加。请先添加，或清空输入。") : "";
  const inlineHint = issueHint || subtaskHint;
  const dirty = editDirty || Boolean(inlineHint);
  React.useLayoutEffect(() => {
    missingRef.current = missing;
    onDraftStatus?.(task, dirty, missing, inlineHint);
  }, [task, dirty, missing, inlineHint, onDraftStatus]);
  React.useLayoutEffect(() => {
    if (missing) recoveryText.current?.focus({ preventScroll: true });
  }, [missing]);
  React.useLayoutEffect(() => {
    if (confirmDiscard) cancelDiscard.current?.focus({ preventScroll: true });
  }, [confirmDiscard]);
  React.useLayoutEffect(() => {
    // Disabling a fieldset can put keyboard focus on the document body. On a
    // failed write, return to the draft; on success return to its edit button.
    if (saving || !saveOrigin.current) return;
    const origin = saveOrigin.current;
    saveOrigin.current = null;
    const root = dialogRef.current;
    const doc = root?.ownerDocument;
    if (missing || !root?.isConnected || !doc ||
        (doc.activeElement !== doc.body && doc.activeElement !== root && doc.activeElement !== origin)) return;
    const fallback = () => root.querySelector(".sk-edit-conflict button, .sk-edit-fields input");
    const target = editing ? (root.contains(origin) && !origin.matches(":disabled") ? origin : fallback()) : (editReturnField.current === "goal" && bareExternal && goalButton.current || editButton.current);
    target?.focus({ preventScroll: true });
  }, [saving, editing, missing]);
  const cancelDraftDiscard = () => {
    setConfirmDiscard(false);
    discardTrigger.current?.focus({ preventScroll: true });
  };
  const warnDirty = () => {
    pushToast(missing ? t("原任务已移出看板，未保存的草稿仍在这里。") : inlineHint || t("请先保存或点击「取消」退出编辑"), "info");
    if (issueHint && !missing) {
      if (issuePanel.current) issuePanel.current.open = true;
      issueInput.current?.focus();
    } else if (subtaskHint && !missing) subtaskInput.current?.focus();
  };
  // Check before calling host navigation: switching a DSH view may unmount the drawer immediately.
  const beforeLeave = () => {
    if (!missing && !dirty && !pendingSave.current) return true;
    warnDirty();
    return false;
  };
  const onOpenTask = navigateToTask && (id => { if (beforeLeave()) navigateToTask(id); });
  const rebaseDraft = (preserveConflicts) => {
    if (pendingSave.current) return;
    const patch = Object.fromEntries(Object.entries(changes.patch)
      .filter(([field]) => preserveConflicts || !changes.conflicts.includes(field)));
    editBase.current = { values, updatedAt: task.updatedAt };
    setDraft({ ...values, ...patch });
  };

  // 只在切换到另一张任务卡时重置编辑态与子状态；首次挂载须保留 initialEditing（如菜单「编辑任务」）。
  const prevTaskIdRef = React.useRef(task.id);
  React.useEffect(() => {
    resetDraft();
    if (prevTaskIdRef.current !== task.id) {
      prevTaskIdRef.current = task.id;
      setEditing(Boolean(initialEditing));
      setOptimisticSubtasks(null);
      deletion.clear();
      setNewSubtask("");
      changeIssue(""); setIssueBusy("");
      setMoreAnchor(null);
      setFooterAnchor(null);
      setEvidenceSession("");
    }
  }, [task.id]);

  React.useEffect(() => {
    setOptimisticSubtasks(null);
  }, [task.updatedAt]);
  React.useEffect(() => {
    if (!missing && editing && !saving && editBase.current?.updatedAt !== task.updatedAt && !changes.conflicts.length) rebaseDraft(true);
  }, [task.updatedAt, draft, editing, saving, missing]);

  // S10：菜单关闭 / 点别处时复位「确认删除」，避免下次打开菜单直接显示「确认删除任务」。
  const closeMore = () => {
    setMoreAnchor(null);
    deletion.clear();
  };

  // Esc 分层：先收起抽屉内浮层 / 退出编辑，最后才关闭抽屉；「继续此任务」弹窗自己处理 Esc。
  const handleEscape = () => {
    if (missing) {
      if (confirmDiscard) cancelDraftDiscard();
      else warnDirty();
      return;
    }
    if (pendingSave.current || continueOpen) return;
    if (moreAnchor) {
      closeMore();
      return;
    }
    if (footerAnchor) {
      setFooterAnchor(null);
      return;
    }
    if (editing) {
      if (editDirty) return warnDirty();
      resetDraft();
      setEditing(false);
      return;
    }
    if (deletion.confirmed) {
      deletion.clear();
      return;
    }
    if (beforeLeave()) onClose();
  };
  const requestClose = () => {
    if (beforeLeave()) onClose();
  };
  useDialogFocus(dialogRef, handleEscape);
  useBodyScrollLock(dialogRef);
  React.useEffect(() => {
    if (!focusChecklist.current || !subtasksExpanded) return;
    focusChecklist.current = false;
    const first = firstIncompleteRef.current;
    const target = first && !first.disabled ? first : checklistHeading.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, [subtasksExpanded, checklistRequest]);
  React.useEffect(() => {
    if (initialSection === "issues") openIssues();
    if (initialSection === "trace") focusTaskDisclosure(tracePanel.current);
  }, [initialSection]);
  // Opening a file from a card or a list only reviews its record. Preview is a separate user action.
  React.useEffect(() => {
    if (initialSection !== "delivery") return;
    const entry = deliveryRef.current;
    const target = entry?.querySelector(".sk-artifact:not(:disabled)") || entry?.querySelector("h3");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, [initialSection]);

  const update = (patch) => {
    if (!pendingSave.current) setDraft((value) => ({ ...value, ...patch }));
  };

  const save = async () => {
    if (pendingSave.current || missingRef.current || changes.conflicts.length) return;
    if (Object.hasOwn(changes.patch, "title") && !String(changes.patch.title || "").trim()) {
      pushToast(t("标题不能为空"), "error");
      return;
    }
    // Lock synchronously: a queued change or second shortcut can precede
    // React committing the native disabled controls.
    pendingSave.current = true;
    const root = dialogRef.current;
    const focused = root?.ownerDocument?.activeElement;
    saveOrigin.current = focused && root.contains(focused) ? focused : null;
    setSaving(true);
    try {
      const patch = Object.fromEntries(Object.entries(changes.patch).map(([field, value]) =>
        [field, typeof value === "string" ? value.trim() : value]));
      const changed = Object.keys(patch);
      if (changed.length) await command("task.update", { id: task.id, patch,
        lockFields: changed.filter((field) => EDITABLE_FIELDS.includes(field)), expectedUpdatedAt: task.updatedAt });
      if (missingRef.current) return; // A newer board refresh already removed this card.
      pushToast(t("已保存"), "info");
      setEditing(false);
      resetDraft();
      await onChanged();
    } catch (cause) {
      if (cause.status === 404 && cause.message === "task-not-found") {
        // A deletion can win the race before the next board refresh reaches this window.
        missingRef.current = true;
        setMissingId(task.id);
        await onChanged();
      } else {
        pushToast(t("保存失败：") + cause.message, "error");
        if (cause.status === 409) await onChanged();
      }
    } finally {
      pendingSave.current = false;
      setSaving(false);
    }
  };

  if (missing) {
    const text = taskDraftText(draft) + (newSubtask.trim() ? "\n\n" + t("未添加的子任务") + "\n" + newSubtask : "")
      + (issueText.trim() ? "\n\n" + t("未添加的问题") + "\n" + issueText : "");
    const copy = async () => {
      const ok = await copyToClipboard(text);
      if (!ok) {
        recoveryText.current?.focus();
        recoveryText.current?.select();
      }
      pushToast(ok ? t("{0}已复制", [t("未保存的任务草稿")]) : t("浏览器拦截了剪贴板，请手动复制"), ok ? "info" : "error");
    };
    return h(React.Fragment, null,
      h("div", { className: "sk-mask", "data-window-drag-exclude": "", onClick: requestClose, "aria-hidden": "true" }),
      h("aside", { className: "sk-drawer sk-drawer-v3", ref: dialogRef, "data-window-drag-exclude": "",
        role: "dialog", "aria-modal": "true", "aria-labelledby": titleId },
        h("header", { className: "sk-drawer-head" }, h("h2", { className: "sk-drawer-title-v3", id: titleId }, t("未保存的任务草稿"))),
        h("div", { className: "sk-drawer-body" }, h("div", { className: "sk-drawer-sec" },
          h("p", { role: "alert" }, t("原任务已移出看板，未保存的草稿仍在这里。")),
          h("textarea", { ref: recoveryText, className: "sk-textarea", "aria-label": t("未保存的任务草稿"), rows: 12, readOnly: true, value: text }))),
        h("footer", { className: "sk-drawer-foot", "data-sk-reflow": "" },
          h("button", { type: "button", className: "sk-btn primary", onClick: copy }, t("复制完整草稿")),
          h("button", { type: "button", className: "sk-btn ghost", ref: discardTrigger, "aria-expanded": confirmDiscard,
            onClick: () => setConfirmDiscard(!confirmDiscard) }, t("放弃草稿并关闭")),
          confirmDiscard ? h("div", { role: "group", "aria-label": t("确认放弃草稿") },
            h("button", { type: "button", className: "sk-btn ghost", ref: cancelDiscard, onClick: cancelDraftDiscard }, t("取消")),
            h("button", { type: "button", className: "sk-btn danger", onClick: onDiscardDraft || onClose }, t("确认放弃草稿"))) : null)));
  }

  const run = async (label, fn, toastText) => {
    try {
      await fn();
      if (toastText) pushToast(toastText, "info");
      await onChanged();
    } catch (cause) {
      pushToast(label + t("失败：") + cause.message, "error");
      if (cause.status === 409) await onChanged();
    }
  };

  const submitIssue = async (value, resolve) => {
    if (!value.trim() || missingRef.current || issueFlight.current) return;
    const receipt = { version: issueRevision.current };
    issueFlight.current = receipt;
    setIssueBusy(resolve ? "resolve" : "add");
    try {
      await command("task.issue", { id: task.id, text: value, resolve, expectedUpdatedAt: task.updatedAt });
      if (issueFlight.current !== receipt || missingRef.current) return;
      if (!resolve && issueRevision.current === receipt.version) setIssueText("");
      pushToast(resolve ? t("问题已解决") : t("已记录问题"), "info");
      await onChanged();
    } catch (cause) {
      if (issueFlight.current !== receipt || missingRef.current) return;
      pushToast(t("更新问题") + t("失败：") + cause.message, "error");
      if (!resolve && cause.status === 404 && cause.message === "task-not-found") {
        missingRef.current = true; setMissingId(task.id); await onChanged();
      } else if (cause.status === 409) await onChanged();
    } finally {
      if (issueFlight.current === receipt) { issueFlight.current = null; setIssueBusy(""); }
    }
  };

  const quickAction = async (operation, work) => {
    if (quickPending.current || protection.pending) return;
    quickPending.current = true;
    setQuickBusy(operation);
    try {
      await work();
    } finally {
      quickPending.current = false;
      setQuickBusy("");
    }
  };

  const quickPatch = (patch, label) => quickAction(Object.keys(patch)[0], async () => {
    try {
      const lockFields = Object.keys(patch).filter((field) => EDITABLE_FIELDS.includes(field));
      await command("task.update", { id: task.id, patch, ...(lockFields.length ? { lockFields } : {}), expectedUpdatedAt: task.updatedAt });
      if (label) pushToast(label, "info");
      await onChanged();
    } catch (cause) {
      pushToast(t("更新失败：") + cause.message, "error");
      if (cause.status === 409) await onChanged();
    }
  });

  const changeStatus = (next) => {
    if (!task.archived && next !== statusOf(task)) {
      void quickPatch({ status: next }, t("已移动到「{0}」", [STATUS_META[next].label]));
    }
  };

  const changePriority = next => {
    if (next !== (task.priority || "P2")) void quickPatch({ priority: next }, t("优先级已设为 {0}", [next]));
  };

  const acceptTask = async (event) => {
    if (acceptBusy || protection.pending || !canAccept || accepted || remainingSubtasks) return;
    acceptTrigger.current = event.currentTarget;
    setAcceptBusy(true);
    try {
      await submitAcceptance(task, { id: task.id, expectedUpdatedAt: task.updatedAt });
      await onChanged();
      pushToast(t("已确认验收"), "info");
    } catch (cause) {
      acceptTrigger.current = null;
      pushToast(t("验收失败：") + cause.message, "error");
      if (cause.status === 409) await onChanged();
    } finally {
      setAcceptBusy(false);
    }
  };

  const openProtection = () => {
    if (!beforeLeave() || !tracePanel.current) return;
    tracePanel.current.open = true;
    focusTaskDisclosure(protectionPanel.current);
  };

  // One write per card at a time. The input stays editable while the user prepares the next item.
  const archivedCompletion = task.archived && statusOf(task) === "done";
  const mutateSubtasks = async (key, op, fields, failure, optimistic, success) => {
    if (subtaskPending.current) return;
    subtaskPending.current = true;
    setSubtaskBusy(key);
    if (optimistic) setOptimisticSubtasks(optimistic);
    try {
      await command(op, { id: task.id, ...fields, expectedUpdatedAt: task.updatedAt });
      if (!missingRef.current) success?.();
      await onChanged();
    } catch (cause) {
      // SSE may already have displayed a newer list. Never reinstall the older click-time snapshot.
      setOptimisticSubtasks(null);
      pushToast(failure + cause.message, "error");
      if (key === "add" && cause.status === 404 && cause.message === "task-not-found") {
        missingRef.current = true;
        setMissingId(task.id);
        await onChanged();
      } else if (cause.status === 409) await onChanged();
    } finally {
      setOptimisticSubtasks(null);
      subtaskPending.current = false;
      setSubtaskBusy("");
    }
  };
  const importTodos = () => mutateSubtasks("import", "task.importTodos", {}, t("导入待办失败："), null,
    () => pushToast(t("已从会话导入待办"), "info"));
  const toggleSubtask = item => {
    if (archivedCompletion && item.done) return;
    const done = !item.done;
    return mutateSubtasks("toggle:" + item.id, "task.toggleSubtask", { subtaskId: item.id, done }, t("子任务更新失败："),
      subtasks.map(entry => entry.id === item.id ? { ...entry, done } : entry));
  };
  const addSubtask = () => {
    const text = newSubtask.trim(), version = subtaskDraftVersion.current;
    if (!text || archivedCompletion) return;
    return mutateSubtasks("add", "task.addSubtask", { text }, t("新增子任务失败："), null, () => {
      if (subtaskDraftVersion.current === version) setNewSubtask("");
    });
  };
  const removeSubtask = item => mutateSubtasks("del:" + item.id, "task.removeSubtask", { subtaskId: item.id },
    t("删除子任务失败："), subtasks.filter(entry => entry.id !== item.id));

  const nativeState = archiveSessionState(host, session.sessionId);
  const reviewNative = (mode, id) => {
    if (!beforeLeave() || !reviewedNativeLink(task, id)) return;
    nativeTrigger.current = document.activeElement;
    setNativeReview(createNativeReview(mode, id));
  };
  const openSourceSession = async (id) => {
    if (!beforeLeave()) return;
    if (archiveSessionState(host, id) === "archived") {
      if (reviewedNativeLink(task, id)) reviewNative("restore", id);
      else pushToast(t("DSH 会话已归档，请在 DSH 中核对。"), "info");
      return;
    }
    const origin = dialogRef.current;
    const opened = await ctxProps?.openSession?.(id);
    if (opened === null || dialogRef.current !== origin) return;
    if (opened) onClose();
    else pushToast(t("当前无法打开会话"), "error");
  };
  const openSession = () => openSourceSession(session.sessionId);

  const attachedFile = file => h(FileSnapshot, {key:file.id, file, onRemove:() => run(t("移除凭据"), () =>
    command("source.removeFile", {id:task.id, fileId:file.id, expectedUpdatedAt:task.updatedAt}), t("已移除凭据"))});
  const artifactButton = (artifact) => h(ArtifactEntry, {
    key: artifact.id, artifact, task, host, desktopFiles, pushToast, beforePreview: beforeLeave, onPreview: onClose,
  });
  const artifactSource = primaryArtifact?.sessionId
    ? task.sessions?.find((item) => item.id === primaryArtifact.sessionId) : null;
  const deliveryDetails = primaryArtifact ? h("div", { className: "sk-overview-item", ref: primaryArtifact.kind === "deliverable" ? deliveryRef : null },
    h("h3", { tabIndex: primaryArtifact.kind === "deliverable" ? -1 : undefined }, primaryArtifact.kind === "deliverable" ? t("主交付物") : t("最近修改文件")),
    artifactButton(primaryArtifact),
    artifactSource ? h("span", { className: "sk-note-tiny" }, t("来源 · {0}", [artifactSource.title || t("关联会话")])) : null) : null;
  const acceptanceCriteria = task.acceptanceCriteria ? h("div", { className: "sk-overview-item" },
    h("h3", null, t("验收条件")), h(EvidenceQuote, { text: task.acceptanceCriteria })) : null;
  const acceptanceHint = task.needsAcceptanceReview === true
    ? task.archived ? t("验收条件已变更，恢复归档任务后可重新验收。") : t("验收条件已变更，需重新验收。")
    : ready && signal?.text && signal.text !== primaryArtifact?.name ? signal.text : "";
  const remainingHint = (primary = false) => !accepted && canAccept && remainingSubtasks
    ? h("button", { type:"button", className: primary ? "sk-btn primary sk-checklist-primary" : "sk-text sk-checklist-jump", onClick: openRemaining },
        t("查看剩余 {0} 项子任务", [remainingSubtasks])) : null;
  const acceptanceButton = canAccept ? h("button", {
    type: "button",
    ref: accepted ? acceptedBadge : undefined,
    className: cx("sk-btn", manual?.verified && "is-accepted", focusAcceptance && "primary"),
    onClick: acceptTask,
    "aria-disabled": accepted || acceptBusy,
    disabled: !accepted && (remainingSubtasks > 0 || Boolean(protection.pending)),
    "aria-busy": acceptBusy || undefined,
  }, manual?.verified ? h(Icon, { name: "check", size: 13 }) : null,
    accepted ? manual.label : acceptBusy ? t("正在确认…") : acceptanceActionLabel(task)) : null;

  const startContinue = (target, purpose) => { if (beforeLeave()) onContinue?.(target, purpose, purpose === "verify" ? primaryArtifact?.sessionId : undefined); };

  const draftIssue = (issue) => {
    if (!beforeLeave()) return;
    const source = issue.sessionId;
    const linked = source && (source === session.sessionId || task.sessions?.some(item => item.id === source));
    onContinue?.(session.sessionId ? "session" : "newSession", "continue", linked ? source : undefined,
      { issue, title: task.title, createdAt: task.createdAt, updatedAt: task.updatedAt });
  };

  const openTerminal = async () => {
    if (!session.sessionId || !beforeLeave()) return;
    const ok = await host.openTerminal?.(session.sessionId);
    if (ok === null) return; // The user chose another destination.
    if (!ok) {
      pushToast(t("无法打开来源会话的终端，请确认该会话可用且 DSH 已启用终端。"), "error");
      return;
    }
    onClose();
  };

  const copySessionId = async () => {
    const ok = await copyToClipboard(session.sessionId);
    pushToast(ok ? t("会话 ID 已复制") : t("浏览器拦截了剪贴板，请手动复制"), ok ? "info" : "error");
  };

  const removeTask = async () => {
    if (!beforeLeave()) return;
    const reviewed = deletion.begin(t("再次点击「删除任务」确认删除"));
    if (!reviewed) return;
    try {
      await command("task.delete", reviewed);
      pushToast(t("任务已移到回收站"), "info");
      onClose();
      await onChanged();
    } catch (cause) {
      pushToast(t("删除失败：") + cause.message, "error");
      if (cause.status === 409) await onChanged();
    } finally { deletion.finish(); }
  };

  const analyzeNow = async () => {
    if (task.archived || !hasAnalysisSource || protection.pending || analyzeFlight.current || !beforeLeave()) return;
    const owner = {};
    analyzeFlight.current = owner;
    if (!tracePanel.current?.open) focusTaskDisclosure(tracePanel.current);
    setAnalyzeReceipt(null); setAnalyzeBusy(true);
    try {
      const result = await command("task.analyze", { id: task.id, expectedUpdatedAt: task.updatedAt,
        expectedRoute: expectedModelRoute(settings, aiRoute, budgetEmpty) });
      if (analyzeFlight.current === owner) setAnalyzeReceipt(assessmentReceipt(result?.data, task.id));
    } catch (cause) {
      if (analyzeFlight.current === owner) setAnalyzeReceipt({ title: t("本次结果未确认"), text: analyzeErrorToast(cause), warn: true });
    } finally {
      if (analyzeFlight.current === owner) {
        analyzeFlight.current = null; setAnalyzeBusy(false);
        void onChanged(); // A readback only. Never repeat a possibly delivered review.
      }
    }
  };

  const changeArchive = () => {
    if (quickPending.current || (!task.archived && !beforeLeave())) return;
    return quickAction("archive", () => run(task.archived ? t("恢复") : t("归档"), async () => {
      await command("task.archive", { id: task.id, archived: !task.archived, expectedUpdatedAt: task.updatedAt });
      if (!task.archived) onClose();
    }, task.archived ? t("仅恢复任务卡，DSH 会话未改动。") : t("仅归档任务卡，DSH 会话未改动。")));
  };

  const drawerMenuItems = [
    { label: task.pinned ? t("取消置顶") : t("置顶任务"), icon: "arrow", run: () => run(t("置顶"), () => command("task.pin", { id: task.id, pinned: !task.pinned, expectedUpdatedAt: task.updatedAt }), task.pinned ? t("已取消置顶") : t("已置顶")) },
    { label: t("编辑详情"), icon: "edit", run: () => editPlanning("title") },
    { label: t("复制任务标题"), icon: "copy", run: () => copyWithToast(task.title, t("任务标题"), pushToast) },
    { label: analyzeBusy ? t("重新研判中…") : t("重新研判"), icon: "spark", disabled: Boolean(task.archived || protection.pending) || !hasAnalysisSource || analyzeBusy, run: analyzeNow },
    { label: t("查看字段保护"), icon: "lock", run: openProtection },
    "divider",
    { label: task.archived ? t("恢复任务") : t("归档任务"), icon: "archive", disabled: protection.busy, run: changeArchive },
    ...(!task.archived && canOfferLinkedArchive(task, host) ?
      [{ label: t("归档任务和主会话…"), icon: "archive", run: () => reviewNative("archive-task", task.primarySessionId) }] : []),
    // S10：删除二次确认在菜单内原位完成（keepOpen），菜单一关闭就复位，避免下次打开直接显示「确认删除任务」。
    { id: "delete-task", label: deletion.busy ? t("处理中…") : deletion.confirmed ? t("确认删除任务") : t("删除任务"), icon: "trash", danger: true, keepOpen: true, disabled: deletion.busy, run: removeTask },
  ];
  const askAboutTask = () => { if (beforeLeave()) onAskChat?.(task); };
  const footerMenuItems = [
    !roomy && onAskChat && { label: t("就此任务快聊"), icon: "chat", run: askAboutTask },
    { label: externalOnly ? t("在 DSH 中起草") : t("新会话继续"), icon: "spark", run: () => startContinue("newSession", "continue") },
    !externalOnly && { label: session.sessionId ? t("打开终端") : t("打开终端（未关联会话）"), icon: "tool", disabled: !session.sessionId, run: openTerminal },
    !externalOnly && { label: t("复制会话 ID"), icon: "copy", disabled: !session.sessionId, run: copySessionId },
  ];
  const visibleProjects = projects.filter((project) => !project.archived || project.id === task.projectId);
  const scopeLabel = taskScopeLabel(task);

  // One source entry in the reading flow; opening it never requests or analyzes the external conversation.
  const externalBrief = refs.length ? h("div", {className:"sk-drawer-source-brief"},
    h("details", {ref:externalPanel, className:"sk-external-source"},
      h("summary",{className:"sk-source-jump"},
        h("span",{className:"sk-source-name"}, h(Icon,{name:"chat",size:13}), t("来源：{0}", [toolLabels]), h(Icon,{name:"chevron",size:12})),
        lastSourceActivity > 0 ? h("time", {dateTime:new Date(lastSourceActivity).toISOString(), title:new Date(lastSourceActivity).toLocaleString(displayLocale())},
          t("会话活动 {0}", [shortTime(lastSourceActivity)])) : null),
      !bareExternal ? h("p", {className:"sk-note-tiny"}, t("这里只带入了会话标题和活动时间，没有导入对话正文。")) : null,
      refs.map(ref => h("article", {key:ref.tool + ":" + ref.nativeId, className:"sk-source-row"},
        h("strong", null, ref.title === ref.nativeId ? t("未命名会话") : ref.title),
        h("small", null, [toolNameOf(ref.tool), timeValue(ref.at) ? new Date(timeValue(ref.at)).toLocaleString(displayLocale()) : ""].filter(Boolean).join(" · ")),
        !task.archived ? h(AttachLocalFile, { task, source:ref, onChanged, pushToast }) : null,
        h("details", {className:"sk-source-connection"},
          h("summary", null, t("连接信息")),
          h("dl",{className:"sk-trace-facts"}, h("dt",null,t("目录")), h("dd",null,ref.directory),
            h("dt",null,t("会话 ID")), h("dd",null,ref.nativeId)),
          h("div", {className:"sk-inline-actions"}, h("button", { type:"button", className:"sk-text",
            onClick:() => copyWithToast(ref.nativeId, t("会话 ID"), pushToast) }, t("复制会话 ID")),
            h("button", {type:"button",className:"sk-text",onClick:() => run(t("解除关联"), () =>
              command("source.unlink", {id:task.id, tool:ref.tool, nativeId:ref.nativeId, expectedUpdatedAt:task.updatedAt}), t("已解除关联"))}, t("解除关联")))))),
    ),
    bareExternal ? h("p", null, t("这里只带入了会话标题和活动时间，没有导入对话正文。")) : null) : null;

  const subtaskRows = (subtasksExpanded ? subtasks : subtasks.slice(0, 8)).map((item) =>
    h(
      "div",
      { key: item.id, className: cx("sk-subtask", item.done && "done") },
      h(
        "button",
        {
          type: "button",
          className: "sk-subtask-toggle",
          ref: item === firstIncomplete ? firstIncompleteRef : undefined,
          "aria-pressed": item.done,
          disabled: Boolean(subtaskBusy) || Boolean(archivedCompletion && item.done),
          "aria-label": item.done ? t("标记未完成：{0}", [item.text]) : t("标记完成：{0}", [item.text]),
          onClick: () => toggleSubtask(item),
        },
        h("span", { className: "sk-subtask-box" }, item.done ? h(Icon, { name: "check", size: 10 }) : null),
        h("span", { className: "sk-subtask-text" }, item.text),
      ),
      h(
        "button",
        { type: "button", className: "sk-subtask-del", disabled: Boolean(subtaskBusy), title: t("删除子任务"), "aria-label": t("删除子任务：{0}", [item.text]), onClick: () => removeSubtask(item) },
        h(Icon, { name: "close", size: 11 }),
      ),
    ),
  );

  return h(
    React.Fragment,
    null,
    h("div", {
      className: "sk-mask",
      "data-window-drag-exclude": "",
      onClick: requestClose,
      "aria-hidden": "true",
    }),
    h(
      "aside",
      {
        className: "sk-drawer sk-drawer-v3",
        "data-window-drag-exclude": "",
        ref: dialogRef,
        role: "dialog",
        "aria-modal": continueOpen || nativeReview ? undefined : "true",
        inert: inertProp(continueOpen || Boolean(nativeReview)),
        "aria-labelledby": titleId,
        onClick: (event) => event.stopPropagation(),
        onKeyDown: (event) => {
          if (event.defaultPrevented || isComposingKey(event)) return;
          if (editing && (event.metaKey || event.ctrlKey) && event.key === "Enter" && !saving && !changes.conflicts.length) {
            event.preventDefault();
            void save();
          } else if (!editing && onOpenTask && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
              (event.key === "ArrowUp" || event.key === "ArrowDown")) {
            // Native selects/date pickers and inline editors own their arrows, even outside edit mode.
            const target = event.target;
            if (target?.isContentEditable || target?.closest?.(
              'input, textarea, select, form, [role="textbox"], [role="combobox"], [role="listbox"], [role="menu"], [role="tablist"], [role="slider"], [role="spinbutton"], .sk-pills, .sk-subtask-add'
            ) || target?.closest?.('[role="dialog"], [role="alertdialog"]') !== event.currentTarget) return;
            const id = event.key === "ArrowUp" ? prevTaskId : nextTaskId;
            if (!id) return;
            event.preventDefault();
            onOpenTask(id);
          }
        },
      },
      h(
        "header",
        { className: "sk-drawer-head" },
        h(
          "button",
          { type: "button", className: "sk-iconbtn-v3 sk-drawer-back", title: t("关闭任务详情"), "aria-label": t("关闭任务详情"), onClick: requestClose },
          h(Icon, { name: "close", size: 16 }),
        ),
        h("div", { className: "sk-drawer-head-text" },
          scopeLabel ? h("div", { className: "sk-drawer-kicker", title: scopeLabel }, scopeLabel) : null,
          h("h2", { className: "sk-drawer-title-v3", id: titleId, title: task.title }, task.title)),
        (prevTaskId || nextTaskId) && onOpenTask ? h("div", { className: "sk-drawer-pager" },
          h("button", { type: "button", className: "sk-iconbtn-v3", disabled: editing || !prevTaskId, title: t("上一项任务（Alt+↑）"), "aria-label": t("上一项任务"),
            onClick: () => prevTaskId && onOpenTask(prevTaskId) }, h(Icon, { name: "chevronDown", size: 13, className: "sk-icon-flip" })),
          h("button", { type: "button", className: "sk-iconbtn-v3", disabled: editing || !nextTaskId, title: t("下一项任务（Alt+↓）"), "aria-label": t("下一项任务"),
            onClick: () => nextTaskId && onOpenTask(nextTaskId) }, h(Icon, { name: "chevronDown", size: 13 }))) : null,
        !editing && h(QuickMenuButton, { label: t("更多任务操作"), expanded: Boolean(moreAnchor), onOpen: (anchor) => anchor ? setMoreAnchor(anchor) : closeMore() }),
        moreAnchor ? h(QuickMenu, { anchor: moreAnchor, label: t("更多任务操作"), items: drawerMenuItems, onClose: closeMore }) : null,
      ),
      h(
        "div",
        { className: "sk-drawer-body" },
        h(TaskboardLinks, { task }),
        h(
          "div",
          { className: "sk-drawer-sec sk-drawer-lead" },
          editing ? h("h3", { className: "sk-drawer-sec-title" }, t("编辑任务")) : null,
          editing
            ? h(
                "fieldset",
                { className: "sk-edit-fields", disabled: saving, "aria-busy": saving, "aria-label": t("编辑任务") },
                h("div", { className: "sk-edit-row" }, h("span", { className: "sk-edit-label" }, t("标题")), h("input", { className: "sk-input", "aria-label": t("标题"), "data-planning-field": "title", value: draft.title, maxLength: TEXT_LIMITS.title, onChange: (event) => update({ title: event.target.value }) })),
                h("div", { className: "sk-edit-row" }, h("span", { className: "sk-edit-label" }, t("目标")), h("textarea", { className: "sk-textarea", "aria-label": t("目标"), "data-planning-field": "goal", value: draft.goal, maxLength: TEXT_LIMITS.goal, rows: 3, onChange: (event) => update({ goal: event.target.value }) })),
                h("label", { className: "sk-field" }, t("验收条件"),
                  h("textarea", { className: "sk-textarea", value: draft.acceptanceCriteria, maxLength: TEXT_LIMITS.acceptanceCriteria,
                    rows: 3, placeholder: t("写下可检查的结果或验证步骤"), onChange: (event) => update({ acceptanceCriteria: event.target.value }) })),
                h(TaskPlanningFields, { values: draft, update, projects }),
                h(
                  "div",
                  { className: "sk-edit-row" },
                  h("span", { className: "sk-edit-label" }, t("状态")),
                  h(OptionPills, {
                    label: t("状态"),
                    value: draft.status,
                    compact: true,
                    disabled: Boolean(task.archived),
                    onChange: (value) => update({ status: value }),
                    options: STATUS_ORDER.map((status) => ({ value: status, label: STATUS_META[status].label, dot: "is-" + status })),
                  }),
                  task.archived ? h("span", { className: "sk-note-tiny" }, t("请先恢复归档任务再更改状态")) : null,
                ),
                h(
                  "div",
                  { className: "sk-edit-row" },
                  h("span", { className: "sk-edit-label" }, t("优先级")),
                  h(OptionPills, {
                    label: t("优先级"),
                    value: draft.priority,
                    compact: true,
                    onChange: (value) => update({ priority: value }),
                    options: PRIORITY_ORDER.map((priority) => ({ value: priority, label: priority })),
                  }),
                ),
                h(
                  "div",
                  { className: "sk-edit-row" },
                  h("span", { className: "sk-edit-label" }, t("进度")),
                  h("input", {
                    className: "sk-slider",
                    type: "range",
                    min: 0,
                    max: 100,
                    step: 5,
                    "aria-label": t("进度"),
                    value: draft.progress === null ? 0 : draft.progress,
                    onChange: (event) => update({ progress: Number(event.target.value) }),
                  }),
                  h("span", { className: "sk-note-tiny" }, draft.progress === null ? "—" : draft.progress + "%"),
                ),
              )
            : h(
                React.Fragment,
                null,
                h("div", { className: "sk-drawer-at-a-glance" },
                  h("div", { className: cx("sk-drawer-status", roomy && !task.archived && "is-expanded"), "data-sk-reflow": "" },
                    roomy && !task.archived ? h(OptionPills, {
                      label: t("状态"), value: statusOf(task), disabled: protection.busy,
                      options: STATUS_ORDER.map(status => ({ value: status, label: STATUS_META[status].label, dot: "is-" + status })),
                      segmented: true, compact: true, onChange: changeStatus,
                    }) : h(React.Fragment, null,
                      h("span", { className: "sk-dot is-" + statusOf(task), "aria-hidden": true }),
                      h("select", { className: "sk-select", "aria-label": t("状态"), value: statusOf(task),
                        disabled: protection.busy || task.archived, onChange: event => changeStatus(event.target.value) },
                        STATUS_ORDER.map(status => h("option", { key: status, value: status }, STATUS_META[status].label))))),
                  task.archived ? h("span", { className: "sk-note-tiny" }, t("已归档")) :
                    h("div", { className: "sk-status-protection", "data-locked": statusLocked || undefined },
                      h("span", { role: "status" }, statusLocked ? h(Icon, { name: "lock", size: 12 }) : null,
                        protection.pending === "status" ? t("保存中…") : statusLocked ? t("状态已固定") : statusMode),
                      h("button", { type: "button", className: "sk-text", "aria-disabled": protection.busy || undefined,
                        title: !hasAnalysisSource ? t("独立任务不会随 DSH 会话自动更新。") :
                          statusLocked ? t("下次研判可更新状态，不会立即改卡或调用模型。") : t("研判时保留当前状态。进度需单独保护。"),
                        onClick: () => protection.toggle("status") },
                        statusLocked ? unlockAction : t("固定状态"))),
                  progressText ? useChecklist && firstIncomplete ? h("button", { type: "button", className: "sk-text sk-drawer-progress",
                    "aria-label": t("查看子任务") + " · " + progressText, onClick: openRemaining }, progressText, h(Icon, { name: "chevron", size: 12 })) :
                    h("span", { className: "sk-drawer-progress" }, progressText) : null,
                  h("button", { type: "button", className: "sk-text sk-summary-edit", ref: editButton, disabled: saving || Boolean(protection.pending),
                    onClick: () => editPlanning("title") }, h(Icon, { name: "edit", size: 12 }), t("编辑"))),
                protection.reply?.error && protection.reply.touched === "status" ?
                  h("span", {role:"status", className:"sk-field-lock-receipt", "data-tone":"warn"}, protection.reply.text) : null,
                pending.length ? renderPendingInteractions(pending, { openSession: openSourceSession, pushToast }) : null,
                showAcceptance ? h("section", {
                  className: cx("sk-acceptance-summary", manual?.verified && "is-accepted"),
                  "aria-label": t("交付与验收"),
                },
                  h("div", { className: "sk-acceptance-heading" },
                    h("h3", null, t("交付与验收")),
                    manual ? h("div", { className: "sk-overview-actions" },
                      !accepted || !acceptanceButton ? h("span", { className: "sk-acceptance-state" }, manual.label) : null,
                      acceptanceButton) :
                      ready || sessionCompletion ? h("span", { className: "sk-acceptance-state" }, ready ? signal.label : sessionCompletion) : null),
                  acceptanceHint ? h("p", { className: "sk-note-tiny" }, acceptanceHint) : null,
                  deliveryDetails,
                  acceptanceCriteria,
                  focusAcceptance && remainingSubtasks > 0 ? h("span", { className:"sk-note-tiny" }, t("还需完成 {0} 个子任务", [remainingSubtasks])) : remainingHint()) : null,
                h("div", { className: "sk-task-overview" },
                  !pending.length && !task.writeOverlap && !issueSignal && (overviewSignal?.text || overviewSignal?.sessionId || overviewSignal?.taskId || nextSteps[0]) ? h("div", { className: "sk-overview-item sk-drawer-next" },
                      h("h3", null, overviewSignal?.label && overviewSignal.label !== progressText ? overviewSignal.label : t("下一步")),
                      overviewSignal?.taskId && tasks.some((item) => item.id === overviewSignal.taskId)
                        ? h("div", null, h("button", { type: "button", className: "sk-text sk-link-text", onClick: () => onOpenTask(overviewSignal.taskId) }, overviewSignal.text))
                        : overviewSignal?.text || nextSteps[0] ? h(EvidenceQuote, { text: overviewSignal?.text || nextSteps[0] }) : null,
                      overviewSignal?.sessionId ? h("div", null, h("button", { type: "button", className: "sk-text sk-link-text", onClick: () => openSourceSession(overviewSignal.sessionId) }, t("打开失败会话"))) : null) : null,
                  task.writeOverlap ? h("div", { className: "sk-overview-item" },
                    h("h3", null, t("可能同时修改")), h("p", null, task.writeOverlap.path),
                    renderSessionActions(task.writeOverlap.sessions.map((item) => ({
                      ...item, label: t("写入 {0}{1}", [relTime(item.at), item.seq ? ` · #${item.seq}` : ""]),
                    })), openSourceSession, t("近期写入的会话"))) : null,
                  !showAcceptance ? deliveryDetails : null,
                  showBrief ? h("div", { className: "sk-overview-item sk-task-purpose" },
                    h("h3", null, goal?.text ? t("目标") : t("备注")), h(EvidenceQuote, { text:briefText })) : null,
                  externalBrief,
                  !focusAcceptance && !manual && acceptanceButton ? h("div", { className: "sk-overview-actions" },
                    !showAcceptance ? remainingHint() : null, acceptanceButton) : null),
              ),
          editing && !saving && changes.conflicts.length
            ? h(DraftConflict, { fields: changes.conflicts, onResolve: rebaseDraft })
            : null,
        ),
        h(TaskIssues, { task, text: issueText, change: changeIssue, submit: submitIssue, busy: issueBusy, inputRef: issueInput,
          clear: () => { changeIssue(""); issueInput.current?.focus(); }, openSourceSession, onDraft: onContinue && !task.archived ? draftIssue : null, panelRef: issuePanel }),
        files.length ? h("section", {className:"sk-drawer-sec sk-drawer-files", "aria-label":t("关联文件")},
          h("h3", {className:"sk-drawer-sec-title"}, t("关联文件"), h("small",{className:"sk-fold-count"},files.length)),
          files.slice(0,3).map(attachedFile), files.length > 3 ? h("details", {className:"sk-source-connection"},
            h("summary", null, t("其他文件（{0}）", [files.length - 3])), files.slice(3).map(attachedFile)) : null) : null,
        h(
          "div",
          { className: cx("sk-drawer-sec sk-work-checklist", !subtasks.length && !enteringSubtask && "is-empty") },
          h(
            "div",
            { className: "sk-drawer-sec-head" },
            subtasks.length || enteringSubtask ? h("h3", { className: "sk-drawer-sec-title", ref: checklistHeading, tabIndex: -1 }, t("子任务")) :
              !archivedCompletion ? h("button", { type:"button", className:"sk-text sk-checklist-start", "aria-expanded":false,
                "aria-controls":subtaskFormId, onClick:() => setEnteringSubtask(true) }, h(Icon,{name:"plus",size:13}), t("新增子任务")) : null,
            subtasks.length ? h("span", { className: "sk-note-tiny" }, bounded?.historical
              ? t("历史子任务：{0}/{1}", [subtaskDone, subtasks.length]) : task.sessionContext?.todoCoverage
              ? t("已列出 {0} 项", [subtasks.length]) : `${subtaskDone}/${subtasks.length}`) : null,
            h("span", { className: "sk-grow" }),
            session.sessionId ? h("button", { type: "button", className: "sk-text", onClick: importTodos, disabled: Boolean(subtaskBusy) }, subtaskBusy === "import" ? t("导入中…") : t("从会话导入待办")) : null,
          ),
          bounded?.value === null && task.sessionContext?.verificationPending && task.sessionContext.todoCoverage !== "partial" &&
            subtasks.length > 0 && subtaskDone === subtasks.length ?
            h("span", {className:"sk-note-tiny"}, t("待办已勾完，验证结果仍待确认")) : null,
          subtasks.length
            ? h(
                "div",
                { className: "sk-subtasks" },
                subtaskRows,
                subtasks.length > 8
                  ? h("button", { type: "button", className: "sk-text sk-subtask-more", onClick: () => setSubtasksExpanded((value) => !value) }, subtasksExpanded ? t("收起") : t("展开全部 {0} 项", [subtasks.length]))
                  : null,
              )
            : null,
          h(
            "div",
            { className: "sk-subtask-add", id:subtaskFormId, hidden:!subtasks.length && !enteringSubtask },
            h("input", {
              className: "sk-input",
              "aria-label": t("新增子任务"),
              ref: subtaskInput, onFocus:() => setEnteringSubtask(true), value: newSubtask, readOnly: Boolean(archivedCompletion),
              maxLength: TEXT_LIMITS.subtaskText,
              placeholder: t("新增子任务…"),
              onChange: (event) => { subtaskDraftVersion.current++; setNewSubtask(event.target.value); },
              onKeyDown: (event) => {
                if (event.key === "Enter" && !isComposingKey(event) && !subtaskPending.current && !archivedCompletion) addSubtask();
              },
            }),
            h("button", { type: "button", className: "sk-btn", onClick: addSubtask, disabled: !newSubtask.trim() || Boolean(subtaskBusy) || Boolean(archivedCompletion) }, t("添加")),
            newSubtask.trim() ? h("button", { type: "button", className: "sk-text", disabled: subtaskBusy === "add", "aria-label": t("清空子任务输入"),
              onClick: () => { subtaskDraftVersion.current++; setNewSubtask(""); subtaskInput.current?.focus(); } }, t("清空")) : null,
          ),
        ),
        archivedCompletion ? h("p", { className: "sk-note-tiny" }, t("任务已归档且已完成。请先恢复任务，再新增子任务或取消勾选。")) : null,
        !editing ? h(React.Fragment, null,
          h("details", { className: "sk-drawer-sec sk-drawer-fold sk-props-fold" },
            h("summary", null, t("任务属性")),
            h("div", { className: "sk-drawer-inline-props" },
              h("div", { className: "sk-drawer-prop-row", "data-sk-reflow": "" },
                h("span", { className: "sk-drawer-prop-label" }, t("优先级")),
                roomy ? h(OptionPills, {
                  label: t("优先级"), value: task.priority || "P2", options: PRIORITY_ORDER,
                  onChange: changePriority, disabled: protection.busy, compact: true, segmented: true,
                }) : h("select", { className: "sk-select", "aria-label": t("优先级"),
                  value: task.priority || "P2", disabled: protection.busy, onChange: event => changePriority(event.target.value),
                }, PRIORITY_ORDER.map(priority => h("option", { key: priority, value: priority }, priority)))),
              visibleProjects.length ? h("label", { className: "sk-drawer-prop-row" },
                h("span", { className: "sk-drawer-prop-label" }, t("项目")),
                h("select", { className: "sk-select",
                  "aria-label": t("所属项目"),
                  title: visibleProjects.find((project) => project.id === task.projectId)?.name,
                  value: task.projectId || "",
                  disabled: protection.busy,
                  onChange: (event) => {
                    const projectId = event.target.value || null;
                    if ((task.projectId || null) !== projectId) void quickPatch({ projectId }, t("已更新项目归属"));
                  },
                }, h("option", { value: "" }, t("未归属项目")),
                visibleProjects.map((project) => h("option", { key: project.id, value: project.id },
                  project.name + (project.archived ? t("（已归档）") : ""))))) : null,
              h("label", { className: "sk-drawer-prop-row" },
                h("span", { className: "sk-drawer-prop-label" }, t("到期日")),
                h("input", { type: "date", className: "sk-drawer-date", title: t("设置或修改到期日"),
                  value: task.dueDate || "", disabled: protection.busy,
                  onChange: (event) => {
                    const nextDue = event.target.value || null;
                    if ((task.dueDate || null) !== nextDue) void quickPatch({ dueDate: nextDue }, nextDue ? t("到期日已设为 {0}", [nextDue]) : t("已清除到期日"));
                  },
                })),
              h("div", { className: "sk-drawer-plan" },
                locked.length > 0 ? h("button", {
                  type: "button",
                  className: "sk-lock-badge",
                  title: t("查看字段保护"), onClick: openProtection,
                }, h(Icon, { name: "lock", size: 11 }), t("已锁定 {0} 项", [locked.length])) : null,
                h("button", { type: "button", className: "sk-text sk-planning-action", onClick: () => editPlanning("notes") },
                  task.notes ? t("编辑备注") : t("添加备注"))))),
          (goal?.text && task.notes) || (!showAcceptance && acceptanceCriteria) ? h("details", { className: "sk-drawer-sec sk-drawer-fold sk-context-fold" },
            h("summary", null, t("任务说明")),
            !showAcceptance ? acceptanceCriteria : null,
            goal?.text && task.notes ? h("div", { className: "sk-overview-item" }, h("h3", null, t("备注")), h("p", { className: "sk-preserve-lines" }, task.notes)) : null) : null,
          h("details", { ref: tracePanel, className: "sk-drawer-sec sk-drawer-fold sk-task-trace" },
            h("summary", null, t("来源与研判")),
            h("dl", { className: "sk-trace-facts" },
              h("dt", null, t("建卡方式")), h("dd", null, traceCreationLabel(task)),
              !externalOnly || aiInfo ? h(React.Fragment, null, h("dt", null, t("最近保存的研判")), h("dd", null, aiInfo
                ? [traceEngine(aiInfo.engine), aiModelText, aiInfo.analyzedAt ? relTime(aiInfo.analyzedAt) : "",
                  aiInfo.engine === "llm" && aiInfo.confidence !== null ? t("置信度 {0}%", [aiInfo.confidence]) : "",
                  aiStale ? t("可能已过期") : ""].filter(Boolean).join(" · ") : t("未记录"))) : null,
              !externalOnly || task.needsAcceptanceReview || manual ? h(React.Fragment, null, h("dt", null, t("人工验收")),
                h("dd", null, task.needsAcceptanceReview ? t("待重新验收") : manual?.label || t("无人工验收记录"))) : null),
            h(FieldProtection, {key:task.id + ":" + task.createdAt, task, panelRef:protectionPanel, protection}),
            aiInfo?.reason ? h("p", { className: "sk-trace-reason" }, aiInfo.reason) : null,
            !task.archived && hasAnalysisSource ? h("div", { className:"sk-trace-review" },
              h("button", { type:"button", className:"sk-btn", "aria-disabled":analyzeBusy || Boolean(protection.pending) || undefined, onClick:analyzeNow },
                h(Icon, { name:"refresh", size:13 }), t("重新研判")),
              h("small", null, !settings?.aiEnabled ? t("只用本地规则；不会代为验收。") :
                budgetEmpty ? t("今日研判额度已用完。当前仅可用本地规则；不会代为验收。") :
                aiRoute?.ok === false ? t("当前模型不可用。仅可用本地规则；不会代为验收。") :
                  aiRoute?.ok ? t("将会话摘要发送给 {0} 研判，仍需手动验收。", [modelLabel(aiRoute.provider, aiRoute.model)]) :
                  t("按当前 AI 设置研判；不会代为验收。"))) :
              !task.archived ? h("div", { className:"sk-trace-review" },
                h("button", { type:"button", className:"sk-text", onClick:() => focusTaskDisclosure(linksPanel.current) }, t("关联 DSH 会话")),
                h("small", null, externalOnly ? t("可选。只研判关联的 DSH 会话，不会分析外部对话。") : t("关联后可重新研判这张卡。"))) : null,
            h("div", { className:"sk-trace-result", role:"status", "aria-live":"polite", "aria-atomic":"true",
              "data-tone":analyzeReceipt?.warn ? "warn" : undefined },
              analyzeBusy ? h(React.Fragment, null, h("span", { className:"sk-scan-spinner is-inline", "aria-hidden":"true" }), t("重新研判中…")) :
                analyzeReceipt ? h(React.Fragment, null, h("strong", null, analyzeReceipt.title),
                  analyzeReceipt.text ? h("span", null, analyzeReceipt.text) : null) : null),
            history.length ? h("div", { className:"sk-trace-log" }, h("h3", null, t("最近变更")),
              h("ul", null, history.slice(0, historyOpen ? 20 : 3).map((entry,index) => h("li", { key:index },
                h("small", null, [historyActor(entry), relTimeValue(entry.at)].filter(Boolean).join(" · ")),
                h("span", null, entry.note || TIMELINE_HISTORY[entry.kind] || t("任务更新"))))),
              history.length > 3 ? h("button", { type:"button", className:"sk-text", "aria-expanded":historyOpen,
                onClick:() => setHistoryOpen(value => !value) }, historyOpen ? t("收起") : t("显示更多记录")) : null) : null),
        ) : null,
        facts.length ? h(
          "details",
          { className: "sk-drawer-sec sk-drawer-fold" },
          h("summary", null, t("关键事实"), h("span", { className: "sk-fold-count" }, t("{0} 条", [facts.length]))),
          h(
                "div",
                { className: "sk-facts" },
                facts.map((fact) => {
                  const meta = factMeta(fact.kind);
                  const tone =
                    fact.kind === "progress"
                      ? "var(--sk-brand-accent)"
                      : fact.kind === "issue"
                        ? "var(--dsw-alias-state-warn-primary,#f59e0b)"
                        : fact.kind === "artifact"
                          ? "color-mix(in srgb,var(--dsw-alias-state-success-primary,#22c55e) 80%,transparent)"
                          : "color-mix(in srgb,var(--sk-ink) 45%,transparent)";
                  return h(
                    "div",
                    { key: fact.id, className: "sk-fact" },
                    h("span", { className: "sk-fact-icon", style: { "--fact-tone": tone } }, h(Icon, { name: meta.icon, size: 14 })),
                    h("span", { className: "sk-fact-text" }, fact.text),
                  );
                }),
              ),
        ) : null,
        nextSteps.length
          ? h("details", { className: "sk-drawer-sec sk-relation-editor" },
              h("summary", null, t("建议下一步 · {0} 项", [nextSteps.length])),
              h("ul", { className: "sk-overview-steps" },
                nextSteps.map((step, index) => h("li", { key: index }, step))))
          : null,
        session.sessionId ? h(
          "div",
          { className: "sk-drawer-sec" },
          h(
            "div",
            { className: "sk-drawer-sec-head" },
            h("span", { className: "sk-drawer-sec-title" }, t("会话")),
            h("span", { className: "sk-grow" }),
            h("button", { type: "button", className: "sk-text sk-link-text", onClick: openSession }, nativeState === "archived" ? t("恢复并打开 DSH 会话") : t("打开会话")),
          ),
          h(
            "div",
            { className: "sk-session-line" },
            h(Icon, { name: "chat", size: 14, className: "sk-session-icon" }),
            h("span", { className: cx("sk-live-dot", !session.isLive && "off", session.isLive && !task.sessionContext?.estimated && "is-live") }),
            h("span", { className: "sk-session-title", title: session.title }, session.title),
          ),
          h(
            "div",
            { className: "sk-session-meta" },
            nativeState === "archived" ? h("span", null, t("DSH 会话已归档")) : null,
            task.archived && task.primarySessionId && nativeState !== "archived" ?
              h("button", { type:"button", className:"sk-text", onClick:() => reviewNative("archive", task.primarySessionId) }, t("核对主会话归档")) : null,
            nativeState === "archived" ? null : h("span", null, pending.find((item) => item.id === session.sessionId)?.label || (session.isLive
              ? task.sessionContext?.estimated ? t("可能运行中") : t("会话运行中")
              : session.lastTurnEnd === "error" ? t("会话出错") : session.lastTurnEnd === "interrupted" ? t("会话中断") : t("会话空闲"))),
            session.turnCount ? h("span", null, t("第 {0} 轮", [session.turnCount])) : null,
            task.sessionContext?.todoCoverage === "partial" ? h("span", null, t("会话待办记录不完整，不能判断整体进度。")) :
              session.todoTotal ? h("span", null, t("待办 {0}/{1}", [session.todoDone, session.todoTotal])) : null,
          ),
        ) : null,
        h(TaskLinks, { task, tasks, host, run, panelRef: linksPanel, onOpenTask, beforeOpenSession: beforeLeave, reviewArchivedSession: reviewNative, pushToast }),
        otherArtifacts.length
          ? h(
              "details",
              { className: "sk-drawer-sec" },
              h("summary", { className: "sk-drawer-sec-title" }, t("{0} · {1} 项", [primaryArtifact ? t("其他文件") : t("产物记录"), otherArtifacts.length])),
              h("div", { className: "sk-artifacts" }, otherArtifacts.map(artifactButton)),
            )
          : null,
        evidence.length
          ? h(
              "div",
              { className: "sk-fold" },
              h("button", { type: "button", className: "sk-fold-head", "aria-expanded": evidenceOpen, onClick: () => setEvidenceOpen((value) => !value) }, h(Icon, { name: evidenceOpen ? "chevronDown" : "chevron", size: 12 }), t("活动与证据"), h("span", { className: "sk-fold-count" }, t("{0} 条", [evidence.length]))),
              evidenceOpen
                ? h(
                    "div",
                    { className: "sk-evidence" },
                    evidenceSources.size > 1 ? h("select", { className: "sk-select", "aria-label": t("按来源会话筛选证据"), value: evidenceScope, onChange: (event) => setEvidenceSession(event.target.value) },
                      h("option", { value: "" }, t("全部来源")),
                      [...evidenceSources].map(([id, title]) => h("option", { key: id, value: id }, title))) : null,
                    visibleEvidence.map((item) => {
                      const meta = KIND_META[item.kind] || KIND_META.assistant;
                      const text = item.quote || item.text || "";
                      const key = JSON.stringify([item.sessionId, item.id, item.kind, item.seq, item.time, text]);
                      return h(
                        "div",
                        { key, className: "sk-ev" },
                        h("div", { className: "sk-ev-icon" }, h(Icon, { name: meta.icon, size: 12 })),
                        h(
                          "div",
                          { className: "sk-ev-body" },
                          h(
                            "div",
                            { className: "sk-ev-meta" },
                            h("span", { className: "kind" }, meta.label),
                            item.time ? h("span", null, shortTime(item.time)) : null,
                            seqOf(item.seq) ? h("span", null, "#" + seqOf(item.seq)) : null,
                            item.sessionId ? h("button", { className: "sk-text", type: "button", onClick: () => openSourceSession(item.sessionId) }, t("打开来源会话")) : null,
                          ),
                          h(EvidenceQuote, { text }),
                        ),
                      );
                    }),
                  )
                : null,
            )
          : null,
      ),
      h(
        "footer",
        { className: "sk-drawer-foot", "data-sk-reflow": "" },
        editing
          ? h(
              React.Fragment,
              null,
              h("button", { type: "button", className: "sk-btn primary", onClick: save, disabled: saving || changes.conflicts.length > 0 }, saving ? t("保存中…") : t("保存")),
              h("button", { type: "button", className: "sk-btn ghost", disabled: saving, onClick: event => {
                if (pendingSave.current) return;
                saveOrigin.current = event.currentTarget;
                resetDraft();
                setEditing(false);
              } }, t("取消")),
            )
          : h(
              React.Fragment,
              null,
              h("div", { className: "sk-drawer-action-row" },
                task.archived ? h("button", { type: "button", className: "sk-btn primary", disabled: protection.busy, onClick: changeArchive }, t("恢复任务")) :
                  focusAcceptance ? (remainingSubtasks > 0 ? remainingHint(true) : acceptanceButton) :
                  focusIssues ? h("button", { type: "button", className: "sk-btn primary sk-primary-issue", onClick: openIssues }, h(Icon, { name: "alert", size: 14 }), t("查看问题")) : null,
                externalOnly && !reviewDelivery ? (!task.archived && !focusIssues && !focusAcceptance ?
                  h("button", {type:"button",className:"sk-btn primary", ref:bareExternal ? goalButton : undefined, onClick:bareExternal ? () => editPlanning("goal") :
                    firstIncomplete ? openRemaining : () => focusTaskDisclosure(externalPanel.current)},
                    bareExternal ? t("补充任务目标") : firstIncomplete ? t("查看子任务") : t("查看来源记录")) : null) :
                  h("button", { type: "button", className: cx("sk-btn", (task.archived || focusAcceptance || focusIssues) ? "ghost" : "primary"), onClick: () => startContinue(externalOnly ? "newSession" : "session", reviewDelivery ? "verify" : task.status === "blocked" ? "unblock" : "continue") }, reviewDelivery ? t("生成核验草稿") : t("继续此任务")),
                roomy && onAskChat ? h("button", { type:"button", className:"sk-btn sk-task-chat",
                  "aria-label": t("就此任务快聊"), "data-sk-tip": t("就此任务快聊"), onClick: askAboutTask },
                  h(Icon, { name:"chat", size:14 }), t("快聊")) : null),
              h(QuickMenuButton, { label: t("更多继续操作"), expanded: Boolean(footerAnchor), onOpen: setFooterAnchor }),
              footerAnchor ? h(QuickMenu, { anchor: footerAnchor, label: t("更多继续操作"), items: footerMenuItems, onClose: () => setFooterAnchor(null) }) : null,
            ),
      ),
    ),
    nativeReview ? h(NativeSessionReview, { key:nativeReview.mode + ":" + nativeReview.sessionId, receipt:nativeReview, task, host,
      guarded:dirty || missing || Boolean(pendingSave.current), returnFocus:nativeTrigger, onCardChanged:onChanged,
      onClose:dispatched => {
        setNativeReview(null);
        if (dispatched === "session") pushToast(t("已返回任务卡。DSH 可能仍在处理，请在会话列表核对结果。"), "info");
        if (dispatched === "task") pushToast(t("请在任务卡核对归档结果。尚未请求归档主会话。"), "info");
      },
      onOpened:() => { setNativeReview(null); onClose(); } }) : null,
  );
}
