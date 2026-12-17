"use strict";

(() => {
    const state = {
        currentUser: null,
        hasDirectReports: false,
        csrfToken: null,
        activeTab: "manager",
        pendingRequests: [],
        selectedRequest: null,
        submitting: false
    };

    const el = {
        tabManager: document.getElementById("tab-manager"),
        tabHistory: document.getElementById("tab-history"),
        userSelect: document.getElementById("user-select"),
        statusBanner: document.getElementById("status-banner"),
        statusBannerText: document.getElementById("status-banner-text"),
        statusBannerClose: document.getElementById("status-banner-close"),
        errorBanner: document.getElementById("error-banner"),
        errorBannerText: document.getElementById("error-banner-text"),
        errorBannerClose: document.getElementById("error-banner-close"),
        viewManager: document.getElementById("view-manager"),
        viewHistory: document.getElementById("view-history"),
        managerSubtitle: document.getElementById("manager-subtitle"),
        managerEmptyState: document.getElementById("manager-empty-state"),
        pendingTableWrapper: document.getElementById("pending-table-wrapper"),
        pendingTbody: document.getElementById("pending-tbody"),
        refreshPendingBtn: document.getElementById("refresh-pending-btn"),
        historySubtitle: document.getElementById("history-subtitle"),
        balancesGrid: document.getElementById("balances-grid"),
        historyEmptyState: document.getElementById("history-empty-state"),
        historyTableWrapper: document.getElementById("history-table-wrapper"),
        historyTbody: document.getElementById("history-tbody"),
        refreshHistoryBtn: document.getElementById("refresh-history-btn"),
        modal: document.getElementById("approve-modal"),
        modalCloseBtn: document.getElementById("modal-close-btn"),
        modalSummary: document.getElementById("modal-summary"),
        modalError: document.getElementById("modal-error"),
        commentInput: document.getElementById("comment-input"),
        commentCount: document.getElementById("comment-count"),
        modalCancelBtn: document.getElementById("modal-cancel-btn"),
        modalConfirmBtn: document.getElementById("modal-confirm-btn")
    };

    function showStatusBanner(message) {
        hideErrorBanner();
        el.statusBannerText.textContent = message;
        el.statusBanner.classList.remove("hidden");
    }

    function hideStatusBanner() {
        el.statusBanner.classList.add("hidden");
        el.statusBannerText.textContent = "";
    }

    function showErrorBanner(message) {
        el.errorBannerText.textContent = message;
        el.errorBanner.classList.remove("hidden");
    }

    function hideErrorBanner() {
        el.errorBanner.classList.add("hidden");
        el.errorBannerText.textContent = "";
    }

    function showModalError(message) {
        el.modalError.textContent = message;
        el.modalError.classList.remove("hidden");
    }

    function hideModalError() {
        el.modalError.classList.add("hidden");
        el.modalError.textContent = "";
    }

    function formatDecimal(val) {
        if (val === null || val === undefined) {
            return "N/A";
        }
        const num = Number(val);
        return Number.isNaN(num) ? String(val) : num.toFixed(2);
    }

    function formatTimestamp(iso) {
        if (!iso) {
            return "\u2014";
        }
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) {
            return iso;
        }
        return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
    }

    function createCell(text, className) {
        const td = document.createElement("td");
        td.textContent = text;
        if (className) {
            td.className = className;
        }
        return td;
    }

    function createStatusBadge(status) {
        const span = document.createElement("span");
        span.textContent = status;
        if (status === "APPROVED") {
            span.className = "badge badge-approved";
        } else if (status === "PENDING") {
            span.className = "badge badge-pending";
        } else {
            span.className = "badge badge-other";
        }
        return span;
    }

    async function apiFetch(url, options = {}) {
        const headers = Object.assign({ "Accept": "application/json" }, options.headers || {});
        const method = (options.method || "GET").toUpperCase();
        if (method !== "GET" && method !== "HEAD") {
            if (state.csrfToken) {
                headers["X-CSRF-Token"] = state.csrfToken;
            }
            if (options.body !== undefined && !headers["Content-Type"]) {
                headers["Content-Type"] = "application/json";
            }
        }

        const response = await fetch(url, Object.assign({}, options, {
            method,
            headers,
            credentials: "same-origin"
        }));

        let data = null;
        const contentType = response.headers.get("content-type") || "";
        if (contentType.includes("application/json")) {
            data = await response.json();
        }

        if (!response.ok) {
            const err = new Error((data && data.message) || ("Request failed with status " + response.status));
            err.status = response.status;
            err.code = data && data.code;
            err.details = data && data.details;
            throw err;
        }

        return data;
    }

    function applySession(sessionData) {
        state.currentUser = sessionData.currentUser;
        state.hasDirectReports = Boolean(sessionData.hasDirectReports);
        state.csrfToken = sessionData.csrfToken;
        if (state.currentUser && el.userSelect.options.length > 0) {
            el.userSelect.value = state.currentUser.id;
        }
    }

    async function loadSession() {
        const sessionData = await apiFetch("/api/session");
        applySession(sessionData);
    }

    async function loadUsers() {
        const data = await apiFetch("/api/users");
        const users = data.users || [];
        el.userSelect.replaceChildren();
        for (const user of users) {
            const opt = document.createElement("option");
            opt.value = user.id;
            opt.textContent = user.displayName + " (" + user.role + ")";
            el.userSelect.appendChild(opt);
        }
        if (state.currentUser) {
            el.userSelect.value = state.currentUser.id;
        }
    }

    async function loadManagerDashboard() {
        el.managerSubtitle.textContent = state.currentUser
            ? "Direct-report requests awaiting approval by " + state.currentUser.displayName
            : "";

        if (!state.hasDirectReports) {
            state.pendingRequests = [];
            el.pendingTableWrapper.classList.add("hidden");
            el.managerEmptyState.textContent =
                "You have no direct reports assigned. Switch to a manager account or open My Leave History.";
            el.managerEmptyState.classList.remove("hidden");
            return;
        }

        const data = await apiFetch("/api/manager/pending-requests");
        state.pendingRequests = data.requests || [];
        renderPendingRequests();
    }

    function renderPendingRequests() {
        el.pendingTbody.replaceChildren();

        if (state.pendingRequests.length === 0) {
            el.pendingTableWrapper.classList.add("hidden");
            el.managerEmptyState.textContent = "No pending leave requests for your direct reports.";
            el.managerEmptyState.classList.remove("hidden");
            return;
        }

        el.managerEmptyState.classList.add("hidden");
        el.pendingTableWrapper.classList.remove("hidden");

        for (const req of state.pendingRequests) {
            const tr = document.createElement("tr");
            tr.dataset.requestId = String(req.id);

            tr.appendChild(createCell("#" + req.id));
            tr.appendChild(createCell(req.employeeName));
            tr.appendChild(createCell(req.leaveType));
            tr.appendChild(createCell(req.startDate + " to " + req.endDate));
            tr.appendChild(createCell(formatDecimal(req.duration) + " " + req.durationUnit));

            const balanceText = req.currentBalance === null || req.currentBalance === undefined
                ? "N/A"
                : formatDecimal(req.currentBalance) + " " + req.durationUnit;
            tr.appendChild(createCell(balanceText));
            tr.appendChild(createCell(formatTimestamp(req.submittedAt)));

            const actionTd = document.createElement("td");
            const approveBtn = document.createElement("button");
            approveBtn.type = "button";
            approveBtn.className = "btn btn-primary";
            approveBtn.textContent = "Approve";
            approveBtn.addEventListener("click", () => openApproveModal(req));
            actionTd.appendChild(approveBtn);
            tr.appendChild(actionTd);

            el.pendingTbody.appendChild(tr);
        }
    }

    async function loadEmployeeHistory() {
        const data = await apiFetch("/api/employee/leave-history");
        el.historySubtitle.textContent = "Leave balances and request history for " + data.employeeName;

        el.balancesGrid.replaceChildren();
        const balances = data.balances || [];
        if (balances.length === 0) {
            const emptyBal = document.createElement("div");
            emptyBal.className = "section-subtitle";
            emptyBal.textContent = "No leave balances recorded.";
            el.balancesGrid.appendChild(emptyBal);
        } else {
            for (const bal of balances) {
                const card = document.createElement("div");
                card.className = "balance-card";

                const typeDiv = document.createElement("div");
                typeDiv.className = "balance-type";
                typeDiv.textContent = bal.leaveType;

                const valDiv = document.createElement("div");
                valDiv.className = "balance-value";
                valDiv.textContent = formatDecimal(bal.remainingBalance) + " " + bal.unit;

                card.appendChild(typeDiv);
                card.appendChild(valDiv);
                el.balancesGrid.appendChild(card);
            }
        }

        const history = data.history || [];
        el.historyTbody.replaceChildren();

        if (history.length === 0) {
            el.historyTableWrapper.classList.add("hidden");
            el.historyEmptyState.textContent = "No leave requests found in your history.";
            el.historyEmptyState.classList.remove("hidden");
            return;
        }

        el.historyEmptyState.classList.add("hidden");
        el.historyTableWrapper.classList.remove("hidden");

        for (const item of history) {
            const tr = document.createElement("tr");
            tr.appendChild(createCell("#" + item.id));
            tr.appendChild(createCell(item.leaveType));
            tr.appendChild(createCell(item.startDate + " to " + item.endDate));
            tr.appendChild(createCell(formatDecimal(item.duration) + " " + item.durationUnit));

            const statusTd = document.createElement("td");
            statusTd.appendChild(createStatusBadge(item.status));
            tr.appendChild(statusTd);

            const commentText = item.managerComment && item.managerComment.length > 0
                ? item.managerComment
                : "\u2014";
            tr.appendChild(createCell(commentText, "comment-cell"));

            const approverText = item.approvedByName || item.approvedBy || "\u2014";
            tr.appendChild(createCell(approverText));

            tr.appendChild(createCell(formatTimestamp(item.approvedAt)));
            el.historyTbody.appendChild(tr);
        }
    }

    function openApproveModal(req) {
        state.selectedRequest = req;
        hideModalError();
        el.commentInput.value = "";
        el.commentCount.textContent = "0";
        el.modalConfirmBtn.disabled = false;

        el.modalSummary.replaceChildren();
        const lines = [
            "Request #" + req.id + " \u2014 " + req.employeeName,
            "Leave Type: " + req.leaveType + " (" + req.startDate + " to " + req.endDate + ")",
            "Duration: " + formatDecimal(req.duration) + " " + req.durationUnit
                + " | Current Balance: "
                + (req.currentBalance === null || req.currentBalance === undefined
                    ? "N/A"
                    : formatDecimal(req.currentBalance) + " " + req.durationUnit)
        ];
        for (const text of lines) {
            const p = document.createElement("p");
            p.className = "modal-summary-line";
            p.textContent = text;
            el.modalSummary.appendChild(p);
        }

        if (typeof el.modal.showModal === "function") {
            el.modal.showModal();
        } else {
            el.modal.setAttribute("open", "open");
        }
        el.commentInput.focus();
    }

    function closeApproveModal() {
        state.selectedRequest = null;
        hideModalError();
        el.commentInput.value = "";
        el.commentCount.textContent = "0";
        if (el.modal.open) {
            el.modal.close();
        }
    }

    async function confirmApproval() {
        if (!state.selectedRequest || state.submitting) {
            return;
        }
        const requestId = state.selectedRequest.id;
        const comment = el.commentInput.value;

        state.submitting = true;
        el.modalConfirmBtn.disabled = true;
        hideModalError();

        try {
            const result = await apiFetch("/api/manager/leave-requests/" + encodeURIComponent(requestId) + "/approve", {
                method: "POST",
                body: JSON.stringify({ comment })
            });

            closeApproveModal();
            state.pendingRequests = state.pendingRequests.filter((r) => r.id !== requestId);
            renderPendingRequests();
            showStatusBanner(result.message || ("Leave request #" + requestId + " has been approved."));
        } catch (err) {
            if (err.status === 400) {
                showModalError(err.message);
            } else if (err.status === 409) {
                closeApproveModal();
                showErrorBanner(err.message);
                await loadManagerDashboard();
            } else {
                closeApproveModal();
                showErrorBanner(err.message);
            }
        } finally {
            state.submitting = false;
            el.modalConfirmBtn.disabled = false;
        }
    }

    async function switchTab(tab) {
        state.activeTab = tab;
        const isManager = tab === "manager";
        el.tabManager.classList.toggle("active", isManager);
        el.tabManager.setAttribute("aria-selected", String(isManager));
        el.tabHistory.classList.toggle("active", !isManager);
        el.tabHistory.setAttribute("aria-selected", String(!isManager));

        el.viewManager.classList.toggle("hidden", !isManager);
        el.viewHistory.classList.toggle("hidden", isManager);

        try {
            if (isManager) {
                await loadManagerDashboard();
            } else {
                await loadEmployeeHistory();
            }
        } catch (err) {
            showErrorBanner(err.message);
        }
    }

    async function handleUserSwitch() {
        const userId = el.userSelect.value;
        hideStatusBanner();
        hideErrorBanner();
        try {
            const sessionData = await apiFetch("/api/session/switch-user", {
                method: "POST",
                body: JSON.stringify({ userId })
            });
            applySession(sessionData);
            if (state.activeTab === "manager") {
                await loadManagerDashboard();
            } else {
                await loadEmployeeHistory();
            }
        } catch (err) {
            showErrorBanner(err.message);
            if (state.currentUser) {
                el.userSelect.value = state.currentUser.id;
            }
        }
    }

    function bindEvents() {
        el.tabManager.addEventListener("click", () => switchTab("manager"));
        el.tabHistory.addEventListener("click", () => switchTab("history"));
        el.userSelect.addEventListener("change", handleUserSwitch);

        el.statusBannerClose.addEventListener("click", hideStatusBanner);
        el.errorBannerClose.addEventListener("click", hideErrorBanner);

        el.refreshPendingBtn.addEventListener("click", () => {
            hideErrorBanner();
            loadManagerDashboard().catch((err) => showErrorBanner(err.message));
        });
        el.refreshHistoryBtn.addEventListener("click", () => {
            hideErrorBanner();
            loadEmployeeHistory().catch((err) => showErrorBanner(err.message));
        });

        el.commentInput.addEventListener("input", () => {
            el.commentCount.textContent = String(el.commentInput.value.length);
        });

        el.modalCancelBtn.addEventListener("click", closeApproveModal);
        el.modalCloseBtn.addEventListener("click", closeApproveModal);
        el.modalConfirmBtn.addEventListener("click", confirmApproval);

        el.modal.addEventListener("cancel", (event) => {
            event.preventDefault();
            closeApproveModal();
        });
    }

    async function init() {
        bindEvents();
        try {
            // Strictly await GET /api/session first so session actor & CSRF token are ready
            await loadSession();
            await loadUsers();
            await loadManagerDashboard();
        } catch (err) {
            showErrorBanner(err.message || "Failed to initialize application.");
        }
    }

    document.addEventListener("DOMContentLoaded", init);
})();
