// AC v2.0c MENUSTRUCTNMFREDEEM

// ======================================================
// Work Map — Milestone Cards Overview
// Single-glance view of all milestones. Click a card to
// expand an inline ToDo/Task panel next to it, in place,
// without losing sight of the other milestones.
// ======================================================

let wmMilestones = [];
let wmTodos = [];
let wmTaskLogs = [];

let wmSelectedMilestoneId = null;
let wmEditingTodoId = null;
let wmAddingLogForTodoId = null;
let wmEditingLogId = null;
let wmAddingTodoForMilestoneId = null;

const WM_CLOSED_STATUSES = ["Completed", "Cancelled"];
const WM_STANDALONE_ID = "__standalone__";
const WM_UNLINKED_ID = "__unlinked__";
const WM_FALLBACK_ACTIVITY_ID = "00000000-0000-0000-0000-000000000000";


document.addEventListener(
    "DOMContentLoaded",
    async () => {

        await requireAuthentication();

        await initializeLayout();

        populateMilestoneStatusOptions();

        await loadWorkMapData();

        renderWorkMap();

        checkEodNudge();
        loadLoggingStreak();
    }
);


function populateMilestoneStatusOptions() {

    const select = document.getElementById("wmModalStatus");

    select.innerHTML =
        MASTERS.MILESTONE_STATUS
            .map(s => `<option value="${s}">${s}</option>`)
            .join("");
}


// 🌙 EOD Nudge — same pattern as Dashboard's, independently implemented
// here since this page doesn't share a common utility file for it.
async function checkEodNudge() {

    const nudgeEl = document.getElementById("eodNudge");
    if (!nudgeEl) {
        return;
    }

    const todayStr = getToday();
    const dismissKey = `EOD_NUDGE_DISMISSED_${todayStr}`;

    if (sessionStorage.getItem(dismissKey)) {
        nudgeEl.style.display = "none";
        return;
    }

    const currentHour = new Date().getHours();
    if (currentHour < 17) {
        nudgeEl.style.display = "none";
        return;
    }

    const todayLogs = await getData(`task_log?task_date=eq.${todayStr}`);
    const hasLoggedToday = Array.isArray(todayLogs) && todayLogs.length > 0;

    if (hasLoggedToday) {
        nudgeEl.style.display = "none";
        return;
    }

    nudgeEl.style.display = "flex";
    nudgeEl.innerHTML = `
        <div class="eod-nudge-text">🌙 It's after 5pm and nothing's logged today yet.</div>
        <div class="eod-nudge-actions">
            <button type="button" class="btn btn-primary" onclick="window.location.href='task-log.html?action=new'">Log Now</button>
            <button type="button" class="btn btn-secondary" onclick="dismissEodNudge()">Dismiss</button>
        </div>
    `;
}


function dismissEodNudge() {
    const todayStr = getToday();
    sessionStorage.setItem(`EOD_NUDGE_DISMISSED_${todayStr}`, "1");
    document.getElementById("eodNudge").style.display = "none";
}


// 🔥 Logging Streak — reuses wmTaskLogs (already loaded, all-time data),
// no new fetch needed.
function loadLoggingStreak() {

    const chipEl = document.getElementById("wmSummaryStreak");
    if (!chipEl) {
        return;
    }

    if (!Array.isArray(wmTaskLogs) || wmTaskLogs.length === 0) {
        chipEl.textContent = "Streak: 0 days";
        return;
    }

    const distinctDates = [...new Set(wmTaskLogs.map(l => l.task_date))].sort();
    const dateSet = new Set(distinctDates);

    let current = 0;
    let cursor = new Date(getToday() + "T00:00:00");

    while (dateSet.has(toLocalDateStrWm(cursor))) {
        current++;
        cursor.setDate(cursor.getDate() - 1);
    }

    chipEl.textContent = current === 0 ? "Streak: 0 days" : `🔥 Streak: ${current} day${current === 1 ? "" : "s"}`;
}


function toLocalDateStrWm(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}


// ======================================================
// DATA LOADING
// All-time data — the "no task logs yet" critical flag
// needs to know about ALL history, not just a recent window.
// ======================================================

async function loadWorkMapData() {

    wmMilestones =
        await getData(
            "vw_milestone_details?enabled=eq.true&order=target_date.desc"
        );

    if (!Array.isArray(wmMilestones)) {
        wmMilestones = [];
    }

    wmTodos =
        await getData("vw_todo");

    if (!Array.isArray(wmTodos)) {
        wmTodos = [];
    }

    wmTaskLogs =
        await getData("vw_task_log_details");

    if (!Array.isArray(wmTaskLogs)) {
        wmTaskLogs = [];
    }
}


async function refreshWorkMap() {

    await loadWorkMapData();

    renderWorkMap();
}


function isMilestoneClosed(status) {

    return WM_CLOSED_STATUSES.includes(status);
}


// ======================================================
// STATS PER MILESTONE
// ======================================================

function getTodosForMilestoneId(milestoneId) {

    if (milestoneId === WM_STANDALONE_ID) {
        return wmTodos.filter(t => !t.milestone_id);
    }

    return wmTodos.filter(t => t.milestone_id === milestoneId);
}


// Different question from getMilestoneStats (which tracks whether time
// has been logged) — this tracks completion/due-date health: Done vs.
// Open-not-yet-due vs. Overdue. Reuses todosForMilestone, already loaded
// in memory — no new fetch needed.
function getMilestoneHealthRatio(milestoneId) {

    const todosForMilestone = getTodosForMilestoneId(milestoneId);

    if (todosForMilestone.length === 0) {
        return null;
    }

    const todayStr = getToday();

    let done = 0;
    let overdue = 0;
    let open = 0;

    todosForMilestone.forEach(todo => {

        if (todo.status === "Completed" || todo.status === "Cancelled") {
            done++;
        } else if (todo.due_date && todo.due_date < todayStr) {
            overdue++;
        } else {
            open++;
        }
    });

    const total = todosForMilestone.length;

    return {
        donePct: (done / total) * 100,
        openPct: (open / total) * 100,
        overduePct: (overdue / total) * 100,
        done, open, overdue, total
    };
}


function getMilestoneStats(milestoneId) {

    const todosForMilestone = getTodosForMilestoneId(milestoneId);

    let loggedCount = 0;
    let pendingCount = 0;
    let totalMinutes = 0;

    todosForMilestone.forEach(todo => {

        const logs =
            wmTaskLogs.filter(l => l.todo_id === todo.todo_id);

        totalMinutes +=
            logs.reduce((sum, l) => sum + (l.minutes_spent || 0), 0);

        if (logs.length > 0) {
            loggedCount++;
        } else if (todo.status === "Open" || todo.status === "In Progress") {
            pendingCount++;
        }
    });

    return {
        todoCount: todosForMilestone.length,
        loggedCount,
        pendingCount,
        totalMinutes,
        isCritical: pendingCount > 0
    };
}


function getDaysRemaining(targetDate) {

    if (!targetDate) {
        return null;
    }

    const today = new Date();
    const target = new Date(targetDate);

    return Math.ceil((target - today) / (1000 * 60 * 60 * 24));
}


// ======================================================
// NEAREST DATE + HEAT TIER
// Urgency is driven by whichever comes first: the
// milestone's own target date, or the earliest due_date
// among its still-active ToDos. A distant milestone with
// an urgent ToDo underneath it should still run hot.
// ======================================================

function getNearestDateInfo(milestone, todosForMilestone) {

    const candidates = [];

    if (milestone.target_date) {
        candidates.push({
            date: milestone.target_date,
            source: "milestone"
        });
    }

    todosForMilestone
        .filter(t =>
            t.due_date &&
            t.status !== "Completed" &&
            t.status !== "Cancelled"
        )
        .forEach(t => {
            candidates.push({
                date: t.due_date,
                source: "todo",
                text: t.todo_text
            });
        });

    if (candidates.length === 0) {
        return null;
    }

    candidates.sort((a, b) => a.date.localeCompare(b.date));

    const nearest = candidates[0];

    return {
        ...nearest,
        daysRemaining: getDaysRemaining(nearest.date)
    };
}


function getEarliestActiveTodoDate(todosForMilestone) {

    const dated =
        todosForMilestone
            .filter(t =>
                t.due_date &&
                t.status !== "Completed" &&
                t.status !== "Cancelled"
            )
            .slice()
            .sort((a, b) => a.due_date.localeCompare(b.due_date));

    return dated.length > 0 ? dated[0] : null;
}


function getHeatTier(daysRemaining) {

    if (daysRemaining === null || daysRemaining === undefined) {
        return "neutral";
    }

    if (daysRemaining <= 3) {
        return "critical";
    }

    if (daysRemaining <= 7) {
        return "hot";
    }

    if (daysRemaining <= 14) {
        return "warm";
    }

    return "neutral";
}


// ======================================================
// RENDER — CARD GRID
// ======================================================

function renderWorkMap() {

    const grid = document.getElementById("wmCardGrid");

    const searchText =
        (document.getElementById("wmSearchBox").value || "")
            .toLowerCase()
            .trim();

    let visibleMilestones =
        wmMilestones.filter(m =>
            !searchText ||
            (m.milestone_name || "").toLowerCase().includes(searchText) ||
            (m.project_name || "").toLowerCase().includes(searchText)
        );

    const realMilestoneCount = visibleMilestones.length;

    const standaloneTodos = wmTodos.filter(t => !t.milestone_id);

    const standaloneMatchesSearch =
        !searchText ||
        "standalone".includes(searchText) ||
        "unassigned".includes(searchText) ||
        standaloneTodos.some(t => (t.todo_text || "").toLowerCase().includes(searchText));

    if (standaloneTodos.length > 0 && standaloneMatchesSearch) {

        visibleMilestones = visibleMilestones.concat([{
            milestone_id: WM_STANDALONE_ID,
            milestone_name: "Standalone ToDos",
            project_name: "Not tied to any milestone",
            portfolio_name: "",
            status: "Open",
            target_date: null
        }]);
    }

    if (visibleMilestones.length === 0) {

        grid.innerHTML = `<div class="wb-empty-state">No milestones match your search.</div>`;

        updateWorkMapSummary(0, 0);

        return;
    }

    let criticalCount = 0;

    const withStats =
        visibleMilestones.map(milestone => {

            const stats = getMilestoneStats(milestone.milestone_id);

            const todosForMilestone =
                getTodosForMilestoneId(milestone.milestone_id);

            const nearest =
                getNearestDateInfo(milestone, todosForMilestone);

            if (stats.isCritical) {
                criticalCount++;
            }

            return { milestone, stats, nearest };
        });

    // Open milestones first (sorted by urgency), closed ones always at the
    // end regardless of how overdue their old target date looks.
    withStats.sort((a, b) => {

        const closedA = isMilestoneClosed(a.milestone.status) ? 1 : 0;
        const closedB = isMilestoneClosed(b.milestone.status) ? 1 : 0;

        if (closedA !== closedB) {
            return closedA - closedB;
        }

        const daysA = a.nearest ? a.nearest.daysRemaining : Infinity;
        const daysB = b.nearest ? b.nearest.daysRemaining : Infinity;

        return daysA - daysB;
    });

    grid.innerHTML =
        withStats
            .map(({ milestone, stats, nearest }) => {

                const isSelected =
                    milestone.milestone_id === wmSelectedMilestoneId;

                if (isSelected) {
                    return renderExpandedRow(milestone, stats, nearest);
                }

                return renderMilestoneCard(milestone, stats, nearest);
            })
            .join("");

    // Unlinked Task Logs — logs with no ToDo at all (e.g. quick-logged from
    // the Task Log page's "Standalone" option). Always rendered last,
    // regardless of urgency/sort, since it's housekeeping, not planning.
    const unlinkedLogs = wmTaskLogs.filter(l => !l.todo_id);

    const unlinkedMatchesSearch =
        !searchText ||
        "unlinked".includes(searchText) ||
        unlinkedLogs.some(l => (l.task_description || "").toLowerCase().includes(searchText));

    if (unlinkedLogs.length > 0 && unlinkedMatchesSearch) {

        grid.innerHTML +=
            (wmSelectedMilestoneId === WM_UNLINKED_ID)
                ? renderUnlinkedExpandedRow(unlinkedLogs)
                : renderUnlinkedCard(unlinkedLogs);
    }

    updateWorkMapSummary(realMilestoneCount, criticalCount);

    populateOpenEditPickers();
}


function renderUnlinkedCard(unlinkedLogs) {

    const totalMinutes = unlinkedLogs.reduce((sum, l) => sum + (l.minutes_spent || 0), 0);

    return `
        <div class="wm-card wm-heat-neutral" onclick="selectMilestone('${WM_UNLINKED_ID}')">

            <div class="wm-card-top">
                <span class="badge-pill badge-status-not-started">Unlinked</span>
            </div>

            <div class="wm-card-name">📎 Unlinked Task Logs</div>
            <div class="wm-card-context">Not tied to any ToDo</div>

            <div class="wm-card-date-row">
                <span class="wm-date-placeholder">Housekeeping — no urgency</span>
            </div>

            <div class="wm-card-stats-row" style="justify-content:center;">
                <div class="wm-card-stat">
                    <div class="wm-card-stat-value">${unlinkedLogs.length}</div>
                    <div class="wm-card-stat-label">Unlinked Log(s)</div>
                </div>
                <div class="wm-card-stat">
                    <div class="wm-card-stat-value">${formatMinutesAsHours(totalMinutes)}</div>
                    <div class="wm-card-stat-label">Total</div>
                </div>
            </div>

        </div>
    `;
}


function renderUnlinkedExpandedRow(unlinkedLogs) {

    const totalMinutes = unlinkedLogs.reduce((sum, l) => sum + (l.minutes_spent || 0), 0);

    const sorted =
        unlinkedLogs.slice().sort((a, b) => {

                const dateCompare = (b.task_date || "").localeCompare(a.task_date || "");
                if (dateCompare !== 0) return dateCompare;

                if (!a.start_time && !b.start_time) return 0;
                if (!a.start_time) return 1;
                if (!b.start_time) return -1;

                return b.start_time.localeCompare(a.start_time);
            });

    const logsHtml = sorted.map(log => renderLogRow(log)).join("");

    const isAddingHere = (wmAddingLogForTodoId === WM_UNLINKED_ID);

    const addLogSection =
        isAddingHere
            ? renderAddLogForm(WM_UNLINKED_ID)
            : `<button type="button" class="wm-add-log-btn" onclick="showAddLogForm('${WM_UNLINKED_ID}')">+ Add Task Log</button>`;

    return `
        <div class="wm-expanded-row">

            <div class="wm-card wm-card-selected wm-heat-neutral" onclick="selectMilestone('${WM_UNLINKED_ID}')">

                <div class="wm-card-top">
                    <span class="badge-pill badge-status-not-started">Unlinked</span>
                </div>

                <div class="wm-card-name">📎 Unlinked Task Logs</div>
                <div class="wm-card-context">Not tied to any ToDo</div>

                <div class="wm-card-stats-row" style="justify-content:center;">
                    <div class="wm-card-stat">
                        <div class="wm-card-stat-value">${unlinkedLogs.length}</div>
                        <div class="wm-card-stat-label">Unlinked Log(s)</div>
                    </div>
                    <div class="wm-card-stat">
                        <div class="wm-card-stat-value">${formatMinutesAsHours(totalMinutes)}</div>
                        <div class="wm-card-stat-label">Total</div>
                    </div>
                </div>

                <div class="wm-card-collapse-hint">Click to collapse</div>

            </div>

            <div class="wm-detail-panel">

                <div class="wm-detail-panel-header">
                    <div class="wm-detail-panel-title">Unlinked Task Logs</div>
                    <a class="wm-open-detail-icon" href="workmap-detail.html?milestone_id=${WM_UNLINKED_ID}" title="Open full detail view">⤢</a>
                </div>

                <div class="wm-detail-panel-body">
                    ${logsHtml}
                    ${addLogSection}
                </div>

            </div>

        </div>
    `;
}


function renderMilestoneCard(milestone, stats, nearest) {

    const closed = isMilestoneClosed(milestone.status);
    const isStandalone = (milestone.milestone_id === WM_STANDALONE_ID);

    const heatTier = closed ? "neutral" : getHeatTier(nearest ? nearest.daysRemaining : null);

    const criticalClass = (stats.isCritical && !closed) ? "wm-card-critical" : "";

    return `
        <div class="wm-card wm-heat-${heatTier} ${criticalClass}" onclick="selectMilestone('${milestone.milestone_id}')">

            <div class="wm-card-top">
                ${isStandalone ? `<span class="badge-pill badge-status-not-started">Standalone</span>` : statusBadgeHtml(milestone.status)}
                ${(stats.isCritical && !closed) ? `<span class="wm-critical-flag" title="Has ToDo(s) started with zero task logs">⚠️ Needs attention</span>` : ""}
                ${renderStalledFlag(milestone.milestone_id, closed)}
                <div class="wm-card-actions">
                    ${isStandalone ? "" : `<button type="button" class="wm-icon-btn" title="Edit milestone" onclick="event.stopPropagation(); editMilestone('${milestone.milestone_id}')">✏️</button>`}
                </div>
            </div>

            <div class="wm-card-name">${milestone.milestone_name}</div>
            <div class="wm-card-context">${milestone.project_name || ""}</div>

            ${renderNearestDateBlock(milestone, nearest, closed)}

            ${renderMilestoneHealthBar(milestone.milestone_id, closed)}

            <div class="wm-card-stats-row">
                <div class="wm-card-stat">
                    <div class="wm-card-stat-value">${stats.todoCount}</div>
                    <div class="wm-card-stat-label">ToDos</div>
                </div>
                <div class="wm-card-stat">
                    <div class="wm-card-stat-value" style="color: var(--success);">${stats.loggedCount}</div>
                    <div class="wm-card-stat-label">Logged</div>
                </div>
                <div class="wm-card-stat">
                    <div class="wm-card-stat-value" style="color: ${stats.pendingCount > 0 ? "var(--danger-strong)" : "var(--text-faint)"};">${stats.pendingCount}</div>
                    <div class="wm-card-stat-label">Pending</div>
                </div>
            </div>

        </div>
    `;
}


function renderStalledFlag(milestoneId, closed) {

    if (closed) {
        return "";
    }

    const STALLED_DAYS = 14;

    const logsForMilestone = wmTaskLogs.filter(l => l.milestone_id === milestoneId);

    if (logsForMilestone.length === 0) {
        // No logs at all is already covered by the existing "Needs
        // attention" critical flag — don't double up on the same signal.
        return "";
    }

    const mostRecent = logsForMilestone.reduce((latest, l) => (l.task_date > latest ? l.task_date : latest), logsForMilestone[0].task_date);
    const daysSince = Math.floor((new Date(getToday()) - new Date(mostRecent)) / (1000 * 60 * 60 * 24));

    if (daysSince < STALLED_DAYS) {
        return "";
    }

    return `<span class="wm-critical-flag" style="color:var(--text-muted);" title="No task log activity in ${daysSince} days">💤 Stalled — ${daysSince}d</span>`;
}


function renderMilestoneHealthBar(milestoneId, closed) {

    // Closed milestones (Completed/Cancelled) don't need a health check —
    // there's nothing left to track. Skip the bar entirely rather than
    // showing a misleading all-green or empty one.
    if (closed) {
        return "";
    }

    const ratio = getMilestoneHealthRatio(milestoneId);

    if (!ratio) {
        return "";
    }

    return `
        <div class="wm-health-bar" title="${ratio.done} Done · ${ratio.open} Open · ${ratio.overdue} Overdue">
            ${ratio.donePct > 0 ? `<div class="wm-health-seg wm-health-done" style="width:${ratio.donePct}%;"></div>` : ""}
            ${ratio.openPct > 0 ? `<div class="wm-health-seg wm-health-open" style="width:${ratio.openPct}%;"></div>` : ""}
            ${ratio.overduePct > 0 ? `<div class="wm-health-seg wm-health-overdue" style="width:${ratio.overduePct}%;"></div>` : ""}
        </div>
    `;
}


function renderNearestDateBlock(milestone, nearest, closed) {

    const isStandalone = (milestone.milestone_id === WM_STANDALONE_ID);

    const todosForMilestone = getTodosForMilestoneId(milestone.milestone_id);

    const earliestTodo = getEarliestActiveTodoDate(todosForMilestone);

    let secondLine = `<span class="wm-date-placeholder">No active ToDo due date</span>`;

    if (earliestTodo && !closed) {

        const todoDays = getDaysRemaining(earliestTodo.due_date);

        secondLine = `
            <span title="${earliestTodo.todo_text}">📌 ${formatDate(earliestTodo.due_date)}</span>
            <span class="wm-days-chip ${todoDays < 0 ? "wm-days-overdue" : ""}">${todoDays < 0 ? Math.abs(todoDays) + "d overdue" : todoDays + "d left"}</span>
        `;
    }

    if (isStandalone) {
        // No milestone target date exists for the standalone bucket —
        // just show the nearest active ToDo due date, full width.
        return `<div class="wm-card-date-row">${secondLine}</div>`;
    }

    const milestoneDateLabel =
        `🎯 ${formatDate(milestone.target_date) || "—"}`;

    const milestoneDays = getDaysRemaining(milestone.target_date);

    const milestoneDaysChip =
        (milestone.target_date && !closed)
            ? `<span class="wm-days-chip ${milestoneDays < 0 ? "wm-days-overdue" : ""}">${milestoneDays < 0 ? Math.abs(milestoneDays) + "d overdue" : milestoneDays + "d left"}</span>`
            : "";

    return `
        <div class="wm-card-date-row">
            <span>${milestoneDateLabel}</span>
            ${milestoneDaysChip}
        </div>
        <div class="wm-card-date-row">
            ${secondLine}
        </div>
    `;
}


function renderExpandedRow(milestone, stats, nearest) {

    const closed = isMilestoneClosed(milestone.status);
    const isStandalone = (milestone.milestone_id === WM_STANDALONE_ID);

    const heatTier = closed ? "neutral" : getHeatTier(nearest ? nearest.daysRemaining : null);

    const criticalClass = (stats.isCritical && !closed) ? "wm-card-critical" : "";

    return `
        <div class="wm-expanded-row">

            <div class="wm-card wm-card-selected wm-heat-${heatTier} ${criticalClass}" onclick="selectMilestone('${milestone.milestone_id}')">

                <div class="wm-card-top">
                    ${isStandalone ? `<span class="badge-pill badge-status-not-started">Standalone</span>` : statusBadgeHtml(milestone.status)}
                    ${(stats.isCritical && !closed) ? `<span class="wm-critical-flag">⚠️ Needs attention</span>` : ""}
                    <div class="wm-card-actions">
                        ${isStandalone ? "" : `<button type="button" class="wm-icon-btn" title="Edit milestone" onclick="event.stopPropagation(); editMilestone('${milestone.milestone_id}')">✏️</button>`}
                    </div>
                </div>

                <div class="wm-card-name">${milestone.milestone_name}</div>
                <div class="wm-card-context">${milestone.project_name || ""}</div>

                ${renderNearestDateBlock(milestone, nearest, closed)}

                <div class="wm-card-stats-row">
                    <div class="wm-card-stat">
                        <div class="wm-card-stat-value">${stats.todoCount}</div>
                        <div class="wm-card-stat-label">ToDos</div>
                    </div>
                    <div class="wm-card-stat">
                        <div class="wm-card-stat-value" style="color: var(--success);">${stats.loggedCount}</div>
                        <div class="wm-card-stat-label">Logged</div>
                    </div>
                    <div class="wm-card-stat">
                        <div class="wm-card-stat-value" style="color: ${stats.pendingCount > 0 ? "var(--danger-strong)" : "var(--text-faint)"};">${stats.pendingCount}</div>
                        <div class="wm-card-stat-label">Pending</div>
                    </div>
                </div>

                <div class="wm-card-collapse-hint">Click to collapse</div>

            </div>

            <div class="wm-detail-panel">

                <div class="wm-detail-panel-header">
                    <div class="wm-detail-panel-title">${milestone.milestone_name} — ToDo Breakdown</div>
                    <a class="wm-open-detail-icon" href="workmap-detail.html?milestone_id=${milestone.milestone_id}" title="Open full detail view">⤢</a>
                </div>

                <div class="wm-detail-panel-body">
                    ${renderMilestoneTodoTree(milestone.milestone_id)}
                </div>

            </div>

        </div>
    `;
}


// ======================================================
// TODO / TASK LOG TREE (scoped to one milestone)
// With inline edit / delete / add-log actions.
// ======================================================

function renderMilestoneTodoTree(milestoneId) {

    const addTodoBlock = (wmAddingTodoForMilestoneId === milestoneId)
        ? renderAddTodoForm(milestoneId)
        : `<button type="button" class="wm-add-log-btn" onclick="showAddTodoForm('${milestoneId}')">+ New ToDo</button>`;

    const todos =
        getTodosForMilestoneId(milestoneId)
            .slice()
            .sort((a, b) => {

                // newest due date first; ToDos with no due date stay at the end
                const dateA = a.due_date || "0000-00-00";
                const dateB = b.due_date || "0000-00-00";

                return dateB.localeCompare(dateA);
            });

    if (todos.length === 0) {
        return `${addTodoBlock}<div class="wb-empty-state wb-empty-state-small">No ToDos under this milestone yet.</div>`;
    }

    return addTodoBlock + todos
        .map(todo => renderTodoBlock(todo))
        .join("");
}


function renderTodoBlock(todo) {

    const logs =
        wmTaskLogs
            .filter(l => l.todo_id === todo.todo_id)
            .slice()
            .sort((a, b) => {

                const dateCompare = (b.task_date || "").localeCompare(a.task_date || "");
                if (dateCompare !== 0) return dateCompare;

                if (!a.start_time && !b.start_time) return 0;
                if (!a.start_time) return 1;
                if (!b.start_time) return -1;

                return b.start_time.localeCompare(a.start_time);
            });

    const todoMinutes =
        logs.reduce((sum, l) => sum + (l.minutes_spent || 0), 0);

    const flagClass =
        logs.length === 0 &&
        (todo.status === "Open" || todo.status === "In Progress")
            ? "wm-todo-row-flagged"
            : "";

    const isEditingThisTodo = (wmEditingTodoId === todo.todo_id);
    const isAddingLogHere = (wmAddingLogForTodoId === todo.todo_id);

    // Header row always stays visible as-is; the edit icon opens a second
    // row underneath it (milestone reassignment + notes live there) rather
    // than replacing the header.
    const headerHtml = `
        <div class="wb-todo-header" style="cursor:default;">
            <div class="wb-todo-text">${todo.todo_text}</div>
            ${statusBadgeHtml(todo.status)}
            ${todo.due_date ? `<span style="font-size:0.76rem; color:var(--text-muted); white-space:nowrap;">📅 ${formatDate(todo.due_date)}</span>` : ""}
            <div class="wb-todo-stats">
                <span>${logs.length} log(s)</span>
                <span>${formatMinutesAsHours(todoMinutes)}</span>
            </div>
            <div class="wm-row-actions">
                <button type="button" class="wm-icon-btn" title="Edit ToDo" onclick="editTodoInline('${todo.todo_id}')">✏️</button>
                <button type="button" class="wm-icon-btn wm-icon-btn-danger" title="Delete ToDo" onclick="deleteTodoInline('${todo.todo_id}')">🗑️</button>
            </div>
        </div>
    `;

    const editPanelHtml =
        isEditingThisTodo
            ? renderTodoEditForm(todo)
            : "";

    const logsHtml =
        logs
            .map(log => renderLogRow(log))
            .join("");

    const addLogSection =
        isAddingLogHere
            ? renderAddLogForm(todo.todo_id)
            : `<button type="button" class="wm-add-log-btn" onclick="showAddLogForm('${todo.todo_id}')">+ Add Task Log</button>`;

    const notesPreview = getNotesPreview(todo.notes, 90);

    return `
        <div class="wb-todo-row ${flagClass}">
            ${headerHtml}
            ${notesPreview ? `<div class="wm-todo-notes-preview">📝 ${notesPreview}</div>` : ""}
            ${editPanelHtml}
            <div class="wb-todo-body" style="display:block;">
                ${addLogSection}
                ${logs.length > 0 ? logsHtml : `<div class="wb-empty-state wb-empty-state-small">Not started — no task logs yet.</div>`}
            </div>
        </div>
    `;
}


function renderLogRow(log) {

    if (wmEditingLogId === log.task_log_id) {
        return renderLogEditForm(log);
    }

    const durationHtml =
        (log.start_time && log.end_time)
            ? `${formatMinutesAsHours(log.minutes_spent || 0)}<br><small style="font-weight:600; color:var(--text-muted);">[ ${formatTime(log.start_time)} - ${formatTime(log.end_time)} ]</small>`
            : formatMinutesAsHours(log.minutes_spent || 0);

    return `
        <div class="wb-task-log-row">
            <div class="wb-task-log-date">${formatDateWithDay(log.task_date)}</div>
            <div class="wb-task-log-desc">${log.task_description || ""}</div>
            <div class="wb-task-log-minutes">${durationHtml}</div>
            <div class="wm-row-actions">
                <button type="button" class="wm-icon-btn" title="Edit log" onclick="editLogInline('${log.task_log_id}')">✏️</button>
                <button type="button" class="wm-icon-btn wm-icon-btn-danger" title="Delete log" onclick="deleteLogInline('${log.task_log_id}')">🗑️</button>
            </div>
        </div>
    `;
}


// ======================================
// ATTACHMENTS — same design as todo.js, keyed by todoId here since
// multiple inline edit forms could theoretically exist across
// different milestone cards (state kept per-todo rather than a single
// flat array).
// ======================================

let wmStagedAttachments = {};

const WM_ATTACHMENT_BUCKET = "todo-attachments";
const WM_ATTACHMENT_MAX_MB = 49;


function wmSanitizeFileNameForPath(name) {
    return name.replace(/[^a-zA-Z0-9._-]/g, "_");
}


function wmAddStagedAttachment(input, todoId) {

    if (!wmStagedAttachments[todoId]) {
        wmStagedAttachments[todoId] = [];
    }

    const rejected = [];

    Array.from(input.files).forEach(file => {

        const sizeMB = file.size / (1024 * 1024);

        if (sizeMB > WM_ATTACHMENT_MAX_MB) {
            rejected.push(`"${file.name}" (${sizeMB.toFixed(1)} MB)`);
            return;
        }

        wmStagedAttachments[todoId].push({ file, label: "" });
    });

    wmRenderStagedAttachments(todoId, rejected);

    input.value = "";
}


function wmRenderStagedAttachments(todoId, rejected) {

    const container = document.getElementById(`wmStagedAttachments_${todoId}`);
    if (!container) return;

    let html = "";

    (wmStagedAttachments[todoId] || []).forEach((staged, index) => {

        const sizeMB = staged.file.size / (1024 * 1024);

        html += `
            <div style="display:flex; align-items:center; gap:8px; padding:6px 8px; background:var(--surface-alt); border-radius:6px; margin-top:6px;">
                <span style="font-size:0.9rem;">📄</span>
                <span style="font-size:0.72rem; font-weight:600; flex:1;">${staged.file.name}</span>
                <input type="text" placeholder="Label (optional)" value="${staged.label}"
                    style="font-size:0.68rem; padding:3px 6px; border:1px solid var(--border); border-radius:4px; width:110px;"
                    onchange="wmUpdateStagedAttachmentLabel('${todoId}', ${index}, this.value)">
                <span style="font-size:0.64rem; color:var(--text-muted);">${sizeMB.toFixed(1)} MB</span>
                <span style="color:var(--danger); cursor:pointer; font-size:0.8rem;" onclick="wmRemoveStagedAttachment('${todoId}', ${index})">✕</span>
            </div>
        `;
    });

    if (rejected && rejected.length > 0) {
        html += `<div style="background:var(--danger-bg); color:var(--danger); font-size:0.68rem; padding:6px 8px; border-radius:4px; margin-top:6px;">⚠️ Too large (over ${WM_ATTACHMENT_MAX_MB} MB), not attached: ${rejected.join(", ")}</div>`;
    }

    container.innerHTML = html;
}


function wmUpdateStagedAttachmentLabel(todoId, index, value) {
    if (wmStagedAttachments[todoId] && wmStagedAttachments[todoId][index]) {
        wmStagedAttachments[todoId][index].label = value;
    }
}


function wmRemoveStagedAttachment(todoId, index) {
    wmStagedAttachments[todoId].splice(index, 1);
    wmRenderStagedAttachments(todoId);
}


async function wmLoadExistingAttachments(todoId) {

    const container = document.getElementById(`wmExistingAttachments_${todoId}`);
    if (!container) return;

    const rows = await getData(`todo_attachments?todo_id=eq.${todoId}&order=uploaded_at.asc`);
    const attachments = Array.isArray(rows) ? rows : [];

    if (attachments.length === 0) {
        container.innerHTML = `<div style="font-size:0.7rem; color:var(--text-faint);">No attachments yet.</div>`;
        return;
    }

    let html = "";

    for (const att of attachments) {

        const { data: signedData } = await supabaseClient
            .storage
            .from(WM_ATTACHMENT_BUCKET)
            .createSignedUrl(att.storage_path, 3600);

        const url = signedData ? signedData.signedUrl : "#";
        const sizeMB = att.file_size ? (att.file_size / (1024 * 1024)).toFixed(1) : "?";

        html += `
            <div style="display:flex; align-items:center; gap:8px; padding:5px 6px; border-bottom:1px solid var(--border);">
                <span style="font-size:0.85rem;">📄</span>
                <div style="flex:1;">
                    <a href="${url}" target="_blank" style="font-size:0.72rem; font-weight:600; color:var(--primary); text-decoration:none;">${att.label || att.file_name}</a>
                    <div style="font-size:0.6rem; color:var(--text-muted);">${att.file_name} · ${sizeMB} MB</div>
                </div>
                <span style="color:var(--danger); cursor:pointer; font-size:0.75rem;" onclick="wmDeleteAttachment('${att.attachment_id}', '${att.storage_path}', '${todoId}')">🗑️</span>
            </div>
        `;
    }

    container.innerHTML = html;
}


async function wmDeleteAttachment(attachmentId, storagePath, todoId) {

    if (!confirmAction("Delete this attachment?")) {
        return;
    }

    try {
        await supabaseClient.storage.from(WM_ATTACHMENT_BUCKET).remove([storagePath]);
        await deleteData("todo_attachments", "attachment_id", attachmentId);
        await wmLoadExistingAttachments(todoId);
        showSuccess("Attachment deleted");
    } catch (error) {
        console.error(error);
        showError("Unable to delete attachment");
    }
}


async function wmUploadStagedAttachments(todoId) {

    const staged = wmStagedAttachments[todoId] || [];

    for (const item of staged) {

        const uniquePrefix = crypto.randomUUID();
        const safeName = wmSanitizeFileNameForPath(item.file.name);
        const storagePath = `${todoId}/${uniquePrefix}-${safeName}`;

        const { error: uploadError } = await supabaseClient
            .storage
            .from(WM_ATTACHMENT_BUCKET)
            .upload(storagePath, item.file);

        if (uploadError) {
            console.error(uploadError);
            showError(`Failed to upload "${item.file.name}" — the ToDo itself was still saved`);
            continue;
        }

        await insertData("todo_attachments", {
            todo_id: todoId,
            file_name: item.file.name,
            storage_path: storagePath,
            file_size: item.file.size,
            label: item.label || null,
            uploaded_by: getCurrentUser()
        });
    }

    wmStagedAttachments[todoId] = [];
}


function showAddTodoForm(milestoneId) {

    wmAddingTodoForMilestoneId = milestoneId;
    wmEditingTodoId = null;
    wmAddingLogForTodoId = null;
    wmEditingLogId = null;

    wmStagedAttachments[milestoneId] = [];

    renderWorkMap();
}


function cancelAddTodo() {

    if (wmAddingTodoForMilestoneId) {
        delete wmStagedAttachments[wmAddingTodoForMilestoneId];
    }

    wmAddingTodoForMilestoneId = null;

    renderWorkMap();
}


function renderAddTodoForm(milestoneId) {

    return `
        <div class="wm-inline-edit-form wm-inline-edit-form-full">

            <div class="wm-edit-field-row">
                <label>ToDo</label>
                <input type="text" id="wmNewTodoText_${milestoneId}" maxlength="200" placeholder="What needs to be done?">
            </div>

            <div class="wm-edit-field-row wm-edit-field-row-split">
                <div>
                    <label>Status</label>
                    <select id="wmNewTodoStatus_${milestoneId}">
                        <option value="Open" selected>Open</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Completed">Completed</option>
                        <option value="Cancelled">Cancelled</option>
                    </select>
                </div>
                <div>
                    <label>Due Date</label>
                    <input type="date" id="wmNewTodoDue_${milestoneId}">
                </div>
            </div>

            <div class="wm-edit-field-row">
                <label>Notes</label>
                <textarea id="wmNewTodoNotes_${milestoneId}" rows="2"></textarea>
            </div>

            <div class="wm-edit-field-row">
                <label>Attachments</label>
                <label style="display:inline-block; border:1px dashed var(--border); background:var(--surface-alt); border-radius:6px; padding:6px 12px; font-size:0.72rem; color:var(--primary); cursor:pointer; margin-top:6px;">
                    📎 Add Files
                    <input type="file" multiple style="display:none;" onchange="wmAddStagedAttachment(this, '${milestoneId}')">
                </label>
                <div id="wmStagedAttachments_${milestoneId}"></div>
            </div>

            <div class="wm-inline-edit-actions">
                <button type="button" class="btn btn-primary" onclick="saveNewTodo('${milestoneId}')">Save</button>
                <button type="button" class="btn btn-secondary" onclick="cancelAddTodo()">Cancel</button>
            </div>
        </div>
    `;
}


async function saveNewTodo(milestoneId) {

    const text = document.getElementById(`wmNewTodoText_${milestoneId}`).value.trim();

    if (!text) {
        showError("ToDo text is required");
        return;
    }

    const status = document.getElementById(`wmNewTodoStatus_${milestoneId}`).value;
    const dueDate = document.getElementById(`wmNewTodoDue_${milestoneId}`).value;
    const notes = document.getElementById(`wmNewTodoNotes_${milestoneId}`).value;

    try {
        const result = await insertData("todo", {
            todo_text: text,
            status: status,
            due_date: dueDate || null,
            milestone_id: milestoneId,
            notes: notes || null,
            activity_id: "00000000-0000-0000-0000-000000000000",
            display_order: 100,
            enabled: true,
            created_by: getCurrentUser(),
            updated_by: getCurrentUser()
        });

        const newTodoId = Array.isArray(result) && result[0] ? result[0].todo_id : null;

        // Staged files were collected under milestoneId (no real todo_id
        // existed yet) — move them to the real id now that we have one.
        if (newTodoId) {
            wmStagedAttachments[newTodoId] = wmStagedAttachments[milestoneId] || [];
            delete wmStagedAttachments[milestoneId];

            if (wmStagedAttachments[newTodoId].length > 0) {
                await wmUploadStagedAttachments(newTodoId);
            }
        }

        wmAddingTodoForMilestoneId = null;

        await loadWorkMapData();
        renderWorkMap();

        showSuccess("ToDo added");
    } catch (error) {
        console.error(error);
        showError("Unable to add ToDo");
    }
}


function renderTodoEditForm(todo) {

    const suffix = todo.todo_id;

    return `
        <div class="wm-inline-edit-form wm-inline-edit-form-full">

            <div class="wm-edit-field-row">
                <label>ToDo</label>
                <input type="text" id="wmEditTodoText_${suffix}" value="${(todo.todo_text || "").replace(/"/g, "&quot;")}" maxlength="200">
            </div>

            <div class="wm-edit-field-row wm-edit-field-row-split">
                <div>
                    <label>Status</label>
                    <select id="wmEditTodoStatus_${suffix}">
                        <option value="Open" ${todo.status === "Open" ? "selected" : ""}>Open</option>
                        <option value="In Progress" ${todo.status === "In Progress" ? "selected" : ""}>In Progress</option>
                        <option value="Completed" ${todo.status === "Completed" ? "selected" : ""}>Completed</option>
                        <option value="Cancelled" ${todo.status === "Cancelled" ? "selected" : ""}>Cancelled</option>
                    </select>
                </div>
                <div>
                    <label>Due Date</label>
                    <input type="date" id="wmEditTodoDue_${suffix}" value="${todo.due_date || ""}">
                </div>
            </div>

            <div class="wm-edit-field-row">
                <label>Milestone</label>
                <div class="activity-picker-row">
                    <select id="wmEditTodoMilestone_${suffix}" onchange="wmMilestonePickerChanged('${suffix}')"></select>
                    <input type="search" id="wmEditTodoMilestoneSearch_${suffix}" placeholder="Filter milestones..." onkeyup="wmFilterMilestonePicker('${suffix}')">
                </div>
            </div>

            <div class="wm-edit-field-row">
                <label>Context</label>
                <div class="activity-context-box" id="wmEditTodoMilestoneContext_${suffix}">Standalone Action</div>
            </div>

            <div class="wm-edit-field-row">
                <label>Notes</label>
                <textarea id="wmEditTodoNotes_${suffix}" rows="2">${todo.notes || ""}</textarea>
            </div>

            <div class="wm-edit-field-row">
                <label>Attachments</label>
                <div id="wmExistingAttachments_${suffix}"></div>
                <label style="display:inline-block; border:1px dashed var(--border); background:var(--surface-alt); border-radius:6px; padding:6px 12px; font-size:0.72rem; color:var(--primary); cursor:pointer; margin-top:6px;">
                    📎 Add Files
                    <input type="file" multiple style="display:none;" onchange="wmAddStagedAttachment(this, '${suffix}')">
                </label>
                <div id="wmStagedAttachments_${suffix}"></div>
            </div>

            <div class="wm-inline-edit-actions">
                <button type="button" class="btn btn-primary" onclick="saveTodoEdit('${suffix}')">Save</button>
                <button type="button" class="btn btn-secondary" onclick="cancelEditTodo()">Cancel</button>
            </div>
        </div>
    `;
}


function renderAddLogForm(todoId) {

    const relatedTodo = wmTodos.find(t => t.todo_id === todoId);

    const defaultDesc =
        relatedTodo
            ? `Action Taken: ${relatedTodo.todo_text}`
            : "Action Taken: ";

    return `
        <div class="wm-add-log-form">
            <input type="date" id="wmNewLogDate_${todoId}" value="${getToday()}">
            <input type="text" id="wmNewLogDesc_${todoId}" placeholder="What did you do?" value="${defaultDesc.replace(/"/g, "&quot;")}">
            <input type="time" id="wmNewLogStart_${todoId}" onchange="wmCalcNewLogTime('${todoId}')" title="Start time">
            <input type="number" id="wmNewLogMinutes_${todoId}" placeholder="Minutes" min="1" onchange="wmCalcNewLogTime('${todoId}')">
            <input type="time" id="wmNewLogEnd_${todoId}" onchange="wmCalcNewLogTime('${todoId}')" title="End time">
            <div class="wm-inline-edit-actions">
                <button type="button" class="btn btn-primary" onclick="saveNewLog('${todoId}')">Save</button>
                <button type="button" class="btn btn-secondary" onclick="cancelAddLog()">Cancel</button>
            </div>
        </div>
    `;
}


function renderLogEditForm(log) {

    const suffix = log.task_log_id;

    return `
        <div class="wm-inline-edit-form wm-inline-edit-form-full" style="margin-left:34px;">

            <div class="wm-edit-field-row wm-edit-field-row-split">
                <div>
                    <label>Date</label>
                    <input type="date" id="wmEditLogDate_${suffix}" value="${log.task_date || ""}">
                </div>

                <div>
                    <label>Minutes</label>
                    <input type="number" id="wmEditLogMinutes_${suffix}" value="${log.minutes_spent || 0}" min="1" onchange="wmCalcEditLogTime('${suffix}')">
                </div>

            </div>

            <div class="wm-edit-field-row wm-edit-field-row-split">
                <div>
                    <label>Start</label>
                    <input type="time" id="wmEditLogStart_${suffix}" value="${log.start_time || ""}" onchange="wmCalcEditLogTime('${suffix}')">
                </div>
                <div>
                    <label>End</label>
                    <input type="time" id="wmEditLogEnd_${suffix}" value="${log.end_time || ""}" onchange="wmCalcEditLogTime('${suffix}')">
                </div>
            </div>

            <div class="wm-edit-field-row">
                <label>Description</label>
                <input type="text" id="wmEditLogDesc_${suffix}" value="${(log.task_description || "").replace(/"/g, "&quot;")}">
            </div>

            <div class="wm-edit-field-row">
                <label>ToDo (move this log)</label>
                <div class="activity-picker-row">
                    <select id="wmEditLogTodo_${suffix}" onchange="wmLogTodoPickerChanged('${suffix}')"></select>
                    <input type="search" id="wmEditLogTodoSearch_${suffix}" placeholder="Filter ToDos..." onkeyup="wmFilterLogTodoPicker('${suffix}')">
                </div>
            </div>

            <div class="wm-edit-field-row">
                <label>Context</label>
                <div class="activity-context-box" id="wmEditLogTodoContext_${suffix}">—</div>
            </div>

            <div class="wm-inline-edit-actions">
                <button type="button" class="btn btn-primary" onclick="saveLogEdit('${suffix}')">Save</button>
                <button type="button" class="btn btn-secondary" onclick="cancelEditLog()">Cancel</button>
            </div>
        </div>
    `;
}


// ======================================================
// SELECT / COLLAPSE
// ======================================================

function selectMilestone(milestoneId) {

    wmSelectedMilestoneId =
        (wmSelectedMilestoneId === milestoneId) ? null : milestoneId;

    wmEditingTodoId = null;
    wmAddingLogForTodoId = null;
    wmEditingLogId = null;

    renderWorkMap();
}


// ======================================================
// MILESTONE EDIT
// ======================================================

function editMilestone(milestoneId) {

    const milestone =
        wmMilestones.find(m => m.milestone_id === milestoneId);

    if (!milestone) {
        return;
    }

    document.getElementById("wmModalMilestoneId").value = milestone.milestone_id;
    document.getElementById("wmModalStatus").value = milestone.status;
    document.getElementById("wmModalTargetDate").value = milestone.target_date || "";

    openModal("wmMilestoneModal");
}


async function saveMilestoneEdit() {

    const milestoneId = document.getElementById("wmModalMilestoneId").value;
    const status = document.getElementById("wmModalStatus").value;
    const targetDate = document.getElementById("wmModalTargetDate").value;

    try {

        await updateData("milestone", "milestone_id", milestoneId, {
            status: status,
            target_date: targetDate || null,
            updated_by: getCurrentUser()
        });

        closeModal("wmMilestoneModal");

        await refreshWorkMap();

        showSuccess("Milestone updated");

    } catch (error) {

        console.error(error);
        showError("Unable to update milestone");
    }
}


// ======================================================
// TODO INLINE EDIT / DELETE
// ======================================================

function editTodoInline(todoId) {

    wmEditingTodoId = todoId;
    wmAddingLogForTodoId = null;
    wmEditingLogId = null;

    renderWorkMap();

    wmStagedAttachments[todoId] = [];
    wmLoadExistingAttachments(todoId);
}


function cancelEditTodo() {

    wmEditingTodoId = null;

    renderWorkMap();
}


async function saveTodoEdit(todoId) {

    const text = document.getElementById(`wmEditTodoText_${todoId}`).value.trim();
    const status = document.getElementById(`wmEditTodoStatus_${todoId}`).value;
    const dueDate = document.getElementById(`wmEditTodoDue_${todoId}`).value;
    const milestoneId = document.getElementById(`wmEditTodoMilestone_${todoId}`).value;
    const notes = document.getElementById(`wmEditTodoNotes_${todoId}`).value.trim();

    if (!text) {
        showError("ToDo text can't be empty");
        return;
    }

    try {

        await updateData("todo", "todo_id", todoId, {
            todo_text: text,
            status: status,
            due_date: dueDate || null,
            milestone_id: milestoneId || null,
            notes: notes || null,
            updated_by: getCurrentUser()
        });

        if ((wmStagedAttachments[todoId] || []).length > 0) {
            await wmUploadStagedAttachments(todoId);
        }

        wmEditingTodoId = null;

        await refreshWorkMap();

        showSuccess("ToDo updated");

    } catch (error) {

        console.error(error);
        showError("Unable to update ToDo");
    }
}


// ======================================================
// MILESTONE PICKER (inside ToDo edit form)
// Mirrors the picker pattern from the ToDo modal:
// dropdown + search filter + read-only context line.
// ======================================================

function populateOpenEditPickers() {

    if (wmEditingTodoId) {

        populateWmMilestonePicker(wmEditingTodoId, "");

        const todo = wmTodos.find(t => t.todo_id === wmEditingTodoId);

        if (todo) {

            const select = document.getElementById(`wmEditTodoMilestone_${wmEditingTodoId}`);

            if (select) {
                select.value = todo.milestone_id || "";
            }

            updateWmMilestoneContext(wmEditingTodoId, todo.milestone_id);
        }
    }

    if (wmEditingLogId) {

        populateWmLogTodoPicker(wmEditingLogId, "");

        const log = wmTaskLogs.find(l => l.task_log_id === wmEditingLogId);

        if (log) {

            const select = document.getElementById(`wmEditLogTodo_${wmEditingLogId}`);

            if (select) {
                select.value = log.todo_id || "";
            }

            updateWmLogTodoContext(wmEditingLogId, log.todo_id);
        }
    }
}


function populateWmMilestonePicker(suffix, searchText) {

    const select = document.getElementById(`wmEditTodoMilestone_${suffix}`);

    if (!select) {
        return;
    }

    const search = (searchText || "").toLowerCase();

    const filtered =
        wmMilestones.filter(m =>
            !search ||
            (m.milestone_name || "").toLowerCase().includes(search) ||
            (m.project_name || "").toLowerCase().includes(search) ||
            (m.portfolio_name || "").toLowerCase().includes(search)
        );

    const currentValue = select.value;

    select.innerHTML =
        `<option value="">⭐ Standalone / Unassigned Action</option>` +
        filtered
            .map(m => `<option value="${m.milestone_id}">${m.project_name ? m.project_name + " → " : ""}${m.milestone_name}</option>`)
            .join("");

    select.value = currentValue;
}


function wmFilterMilestonePicker(suffix) {

    const searchText =
        document.getElementById(`wmEditTodoMilestoneSearch_${suffix}`).value;

    populateWmMilestonePicker(suffix, searchText);
}


function wmMilestonePickerChanged(suffix) {

    const value =
        document.getElementById(`wmEditTodoMilestone_${suffix}`).value;

    updateWmMilestoneContext(suffix, value);
}


function updateWmMilestoneContext(suffix, milestoneId) {

    const box = document.getElementById(`wmEditTodoMilestoneContext_${suffix}`);

    if (!box) {
        return;
    }

    if (!milestoneId) {
        box.textContent = "Standalone Action";
        return;
    }

    const milestone =
        wmMilestones.find(m => m.milestone_id === milestoneId);

    box.textContent =
        milestone
            ? `${milestone.portfolio_name || ""} | ${milestone.project_name || ""} | ${milestone.milestone_name}`
            : "Standalone Action";
}


async function deleteTodoInline(todoId) {

    if (!confirmAction("Delete this ToDo? Any task logs against it will be kept but unlinked.")) {
        return;
    }

    try {

        await deleteData("todo", "todo_id", todoId);

        await refreshWorkMap();

        showSuccess("ToDo deleted");

    } catch (error) {

        console.error(error);
        showError("Unable to delete ToDo — make sure the task_log FK is set to ON DELETE SET NULL");
    }
}


// ======================================================
// TASK LOG INLINE ADD / DELETE
// ======================================================

function showAddLogForm(todoId) {

    wmAddingLogForTodoId = todoId;
    wmEditingTodoId = null;
    wmEditingLogId = null;

    renderWorkMap();
}


function cancelAddLog() {

    wmAddingLogForTodoId = null;

    renderWorkMap();
}


// Overlap check — same date only, hard block. Same logic as task-log.js's
// findTimeOverlap, duplicated since these files don't share a utility
// file. Reuses wmTaskLogs (already loaded, all-time data).
function findTimeOverlapWm(dateStr, newStart, newEnd, excludeLogId) {

    if (!newStart || !newEnd) {
        return null;
    }

    // Normalize to HH:MM — same fix as task-log.js's findTimeOverlap.
    // Comparing "17:15" (input) against "17:15:00" (stored) as raw
    // strings treats the shorter as "less than" even at an identical
    // moment, falsely flagging a legitimate back-to-back boundary.
    const normStart = newStart.substring(0, 5);
    const normEnd = newEnd.substring(0, 5);

    for (const log of wmTaskLogs) {

        if (log.task_date !== dateStr) continue;
        if (excludeLogId && String(log.task_log_id) === String(excludeLogId)) continue;
        if (!log.start_time || !log.end_time) continue;

        const logStart = log.start_time.substring(0, 5);
        const logEnd = log.end_time.substring(0, 5);

        if (normStart < logEnd && logStart < normEnd) {
            return log;
        }
    }

    return null;
}


async function saveNewLog(todoId) {

    const date = document.getElementById(`wmNewLogDate_${todoId}`).value;
    const description = document.getElementById(`wmNewLogDesc_${todoId}`).value.trim();
    const minutes = parseInt(document.getElementById(`wmNewLogMinutes_${todoId}`).value, 10);
    const startTime = document.getElementById(`wmNewLogStart_${todoId}`).value || null;
    const endTime = document.getElementById(`wmNewLogEnd_${todoId}`).value || null;

    // The Unlinked card reuses this same form with a sentinel "todoId" —
    // that's a DOM-id suffix only, not a real ToDo, so it saves as null.
    const realTodoId = (todoId === WM_UNLINKED_ID) ? null : todoId;

    if (!description || !minutes || minutes <= 0) {
        showError("Please add a description and minutes spent");
        return;
    }

    const newLogDate = date || getToday();
    const conflict = findTimeOverlapWm(newLogDate, startTime, endTime, null);

    if (conflict) {
        showError(`Time overlaps with an existing entry on this date: "${conflict.task_description}" (${formatTime(conflict.start_time)}–${formatTime(conflict.end_time)}) under ToDo: ${conflict.todo_text || "(Standalone)"}`);
        return;
    }

    try {

        await insertData("task_log", {
            todo_id: realTodoId,
            activity_id: realTodoId || WM_FALLBACK_ACTIVITY_ID,
            task_date: newLogDate,
            task_description: description,
            minutes_spent: minutes,
            start_time: startTime,
            end_time: endTime,
            created_by: getCurrentUser(),
            updated_by: getCurrentUser()
        });

        wmAddingLogForTodoId = null;

        await refreshWorkMap();

        showSuccess("Task log added");

    } catch (error) {

        console.error(error);
        showError("Unable to add task log");
    }
}


async function deleteLogInline(taskLogId) {

    if (!confirmAction("Delete this task log?")) {
        return;
    }

    try {

        await deleteData("task_log", "task_log_id", taskLogId);

        await refreshWorkMap();

        showSuccess("Task log deleted");

    } catch (error) {

        console.error(error);
        showError("Unable to delete task log");
    }
}


function editLogInline(taskLogId) {

    wmEditingLogId = taskLogId;
    wmEditingTodoId = null;
    wmAddingLogForTodoId = null;

    renderWorkMap();
}


function cancelEditLog() {

    wmEditingLogId = null;

    renderWorkMap();
}


async function saveLogEdit(taskLogId) {

    const date = document.getElementById(`wmEditLogDate_${taskLogId}`).value;
    const description = document.getElementById(`wmEditLogDesc_${taskLogId}`).value.trim();
    const minutes = parseInt(document.getElementById(`wmEditLogMinutes_${taskLogId}`).value, 10);
    const todoId = document.getElementById(`wmEditLogTodo_${taskLogId}`).value || null;
    const startTime = document.getElementById(`wmEditLogStart_${taskLogId}`).value || null;
    const endTime = document.getElementById(`wmEditLogEnd_${taskLogId}`).value || null;

    if (!description || !minutes || minutes <= 0) {
        showError("Please add a description and minutes spent");
        return;
    }

    const editLogDate = date || getToday();
    const conflict = findTimeOverlapWm(editLogDate, startTime, endTime, taskLogId);

    if (conflict) {
        showError(`Time overlaps with an existing entry on this date: "${conflict.task_description}" (${formatTime(conflict.start_time)}–${formatTime(conflict.end_time)}) under ToDo: ${conflict.todo_text || "(Standalone)"}`);
        return;
    }

    try {

        await updateData("task_log", "task_log_id", taskLogId, {
            task_date: editLogDate,
            task_description: description,
            minutes_spent: minutes,
            todo_id: todoId,
            activity_id: todoId || WM_FALLBACK_ACTIVITY_ID,
            start_time: startTime,
            end_time: endTime,
            updated_by: getCurrentUser()
        });

        wmEditingLogId = null;

        await refreshWorkMap();

        showSuccess("Task log updated");

    } catch (error) {

        console.error(error);
        showError("Unable to update task log");
    }
}


// ======================================================
// TODO PICKER (inside Task Log edit form) — lets a log be
// reassigned to a different ToDo entirely, in case it was
// logged against the wrong one.
// ======================================================

function populateWmLogTodoPicker(suffix, searchText) {

    const select = document.getElementById(`wmEditLogTodo_${suffix}`);

    if (!select) {
        return;
    }

    const search = (searchText || "").toLowerCase();

    const filtered =
        wmTodos.filter(t =>
            !search ||
            (t.todo_text || "").toLowerCase().includes(search) ||
            (t.milestone_name || "").toLowerCase().includes(search)
        );

    const currentValue = select.value;

    select.innerHTML =
        `<option value="">⭐ General / Standalone Task (No ToDo Link)</option>` +
        filtered
            .map(t => `<option value="${t.todo_id}">${t.milestone_name ? t.milestone_name + " → " : "(No milestone) → "}${t.todo_text}</option>`)
            .join("");

    select.value = currentValue;
}


function wmFilterLogTodoPicker(suffix) {

    const searchText =
        document.getElementById(`wmEditLogTodoSearch_${suffix}`).value;

    populateWmLogTodoPicker(suffix, searchText);
}


function wmLogTodoPickerChanged(suffix) {

    const value =
        document.getElementById(`wmEditLogTodo_${suffix}`).value;

    updateWmLogTodoContext(suffix, value);
}


function updateWmLogTodoContext(suffix, todoId) {

    const box = document.getElementById(`wmEditLogTodoContext_${suffix}`);

    if (!box) {
        return;
    }

    const todo =
        wmTodos.find(t => t.todo_id === todoId);

    box.textContent =
        todo
            ? `${todo.portfolio_name || ""} | ${todo.project_name || ""} | ${todo.milestone_name || "No Milestone"} | ${todo.todo_text}`
            : "Standalone Entry";
}


// ======================================================
// UTIL
// ======================================================

// ======================================================
// TIME FIELD AUTO-CALC — mirrors Task Log page exactly:
// Start+End -> Minutes, Start+Minutes -> End, End+Minutes -> Start.
// ======================================================

function wmApplyTimeCalc(startEl, endEl, minutesEl) {

    if (!startEl || !endEl || !minutesEl) {
        return;
    }

    const start = startEl.value;
    const end = endEl.value;
    const minutes = parseInt(minutesEl.value || 0);

    if (start && end) {

        minutesEl.value = Math.round(
            (new Date(`2000-01-01T${end}`) - new Date(`2000-01-01T${start}`)) / 60000
        );

        return;
    }

    if (start && minutes > 0 && !end) {

        const d = new Date(`2000-01-01T${start}`);
        d.setMinutes(d.getMinutes() + minutes);
        endEl.value = d.toTimeString().substring(0, 5);

        return;
    }

    if (end && minutes > 0 && !start) {

        const d = new Date(`2000-01-01T${end}`);
        d.setMinutes(d.getMinutes() - minutes);
        startEl.value = d.toTimeString().substring(0, 5);
    }
}



function wmCalcNewLogTime(todoId) {

    wmApplyTimeCalc(
        document.getElementById(`wmNewLogStart_${todoId}`),
        document.getElementById(`wmNewLogEnd_${todoId}`),
        document.getElementById(`wmNewLogMinutes_${todoId}`)
    );
}


function wmCalcEditLogTime(logId) {

    wmApplyTimeCalc(
        document.getElementById(`wmEditLogStart_${logId}`),
        document.getElementById(`wmEditLogEnd_${logId}`),
        document.getElementById(`wmEditLogMinutes_${logId}`)
    );
}


function formatMinutesAsHours(minutes) {

    if (!minutes) {
        return "0h";
    }

    const hours = Math.round((minutes / 60) * 100) / 100;

    return `${hours}h`;
}


function updateWorkMapSummary(total, critical) {

    document.getElementById("wmSummaryTotal").textContent =
        `${total} Milestone(s)`;

    document.getElementById("wmSummaryCritical").textContent =
        critical > 0
            ? `⚠️ ${critical} need attention`
            : `All caught up`;
}
