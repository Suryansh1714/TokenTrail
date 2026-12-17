(function () {
  const ROUTES = {
    "/": "Overview",
    "/logs": "Logs & PII Audit",
    "/playground": "Playground & SDK",
    "/insights": "AI Insights",
    "/settings": "Settings & Pricing",
  };

  const state = {
    route: ROUTES[window.location.pathname] ? window.location.pathname : "/",
    currency: localStorage.getItem("tt_currency") === "USD" ? "USD" : "INR",
    usdToInr: 85,
    scope: "all",
    logsTab: "logs",
    teamFilter: "all",
    statusFilter: "all",
    chatMessages: [],
    optimizerResult: null,
    optimizerError: null,
    newApiKey: null,
  };

  const viewRoot = document.getElementById("view-root");
  const topbarTitle = document.getElementById("topbar-title");
  const sidebar = document.getElementById("sidebar");

  function esc(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function formatMoney(usdAmount) {
    const safe = Number.isFinite(Number(usdAmount)) ? Number(usdAmount) : 0;
    if (state.currency === "INR") {
      const inr = safe * state.usdToInr;
      const d = inr > 0 && inr < 1 ? 3 : 2;
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      }).format(inr);
    }
    const d = safe > 0 && safe < 0.01 ? 5 : 2;
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    }).format(safe);
  }

  function formatNum(n) {
    return new Intl.NumberFormat("en-IN").format(Math.round(Number(n) || 0));
  }

  function syncThemeButton() {
    const isDark = document.documentElement.classList.contains("dark");
    document.getElementById("theme-toggle").textContent = isDark ? "Light mode" : "Dark mode";
  }

  function syncCurrencyButtons() {
    document.getElementById("cur-inr").classList.toggle("active", state.currency === "INR");
    document.getElementById("cur-usd").classList.toggle("active", state.currency === "USD");
  }

  function syncNav() {
    topbarTitle.textContent = ROUTES[state.route] || "TokenTrail";
    document.querySelectorAll("#sidebar-nav .nav-link").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.route === state.route);
    });
  }

  function navigate(route) {
    if (!ROUTES[route]) route = "/";
    state.route = route;
    window.history.pushState({}, "", route);
    sidebar.classList.remove("open");
    syncNav();
    void renderCurrentRoute();
  }

  async function api(url, options) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !url.startsWith("/api/v1/")) {
      window.location.href = `/login?next=${encodeURIComponent(state.route)}`;
      throw new Error("Unauthorized");
    }
    return { ok: res.ok, status: res.status, data };
  }

  async function loadShellInfo() {
    try {
      const h = await fetch("/api/health").then((r) => r.json());
      if (h.usd_to_inr) state.usdToInr = Number(h.usd_to_inr) || 85;
      if (!h.supabase_configured) {
        document.getElementById("env-banner").classList.remove("hidden");
        document.getElementById("sidebar-workspace").textContent = "Setup Required";
        return;
      }
      const me = await fetch("/api/auth/me");
      if (me.ok) {
        const info = await me.json();
        document.getElementById("sidebar-workspace").textContent =
          info.workspace?.name || "Workspace";
        document.getElementById("sidebar-email").textContent = info.email
          ? `Signed in: ${info.email}`
          : "";
      }
    } catch {}
  }

  function renderBreakdown(title, subtitle, rows) {
    if (!rows || rows.length === 0) {
      return `<div class="card">
        <div style="font-size:13.5px;font-weight:600">${esc(title)}</div>
        <div class="page-sub" style="margin-bottom:14px">${esc(subtitle)}</div>
        <div class="page-sub">No data recorded yet.</div>
      </div>`;
    }
    const items = rows
      .slice(0, 6)
      .map(
        (r) => `<div class="breakdown-row">
          <div class="row-between" style="font-size:12px">
            <span style="font-weight:500">${esc(r.label)}</span>
            <span class="mono" style="color:var(--muted)">
              ${r.calls}x · <strong style="color:var(--text)">${esc(formatMoney(r.cost_usd))}</strong> · ${r.share_pct}%
            </span>
          </div>
          <div class="breakdown-bar-bg">
            <div class="breakdown-bar-fg" style="width:${Math.max(3, Math.min(100, r.share_pct))}%"></div>
          </div>
        </div>`
      )
      .join("");
    return `<div class="card">
      <div style="font-size:13.5px;font-weight:600">${esc(title)}</div>
      <div class="page-sub" style="margin-bottom:14px">${esc(subtitle)}</div>
      ${items}
    </div>`;
  }

  async function renderOverview() {
    viewRoot.innerHTML = `<div class="card">Loading overview...</div>`;
    const res = await api(`/api/analytics?days=14&scope=${state.scope}`);
    if (!res.ok) {
      viewRoot.innerHTML = `<div class="card">${esc(res.data.error || "Failed to load analytics")}</div>`;
      return;
    }

    const { workspace_name, pii_mode, summary } = res.data;
    const isEmpty = summary.total_calls === 0;
    const maxCost = Math.max(...summary.daily_spend.map((d) => d.cost_usd), 0.0001);

    const headerHtml = `
      <div class="row-between">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <h1 class="page-title">${esc(workspace_name)}</h1>
            ${summary.has_demo_data ? `<span class="pill pill-amber">Includes labelled demo data</span>` : ""}
            <span class="pill mono">PII Guard: ${esc(pii_mode.toUpperCase())}</span>
          </div>
          <p class="page-sub">Real-time spend attribution, budget pacing, and Indian PII protection.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <div class="segmented" id="scope-switch">
            <button data-scope="all" class="${state.scope === "all" ? "active" : ""}">All</button>
            <button data-scope="live" class="${state.scope === "live" ? "active" : ""}">Live</button>
            <button data-scope="demo" class="${state.scope === "demo" ? "active" : ""}">Demo</button>
          </div>
          <button id="load-demo-btn" class="btn btn-primary" type="button">Load demo data</button>
          ${summary.has_demo_data ? `<button id="clear-demo-btn" class="btn btn-outline" type="button">Clear demo</button>` : ""}
        </div>
      </div>`;

    const alertHtml = summary.budget_alert_triggered
      ? `<div class="alert alert-rose row-between">
          <div>
            <strong>Budget alert: ${summary.budget_used_pct}% of monthly LLM budget used</strong>
            <div style="margin-top:3px">
              Month spend is ${esc(formatMoney(summary.month_spend_usd))} out of ${esc(formatMoney(summary.monthly_budget_usd))} (80% threshold crossed).
            </div>
          </div>
          <button class="btn btn-danger" id="goto-optimizer-btn" type="button">View savings →</button>
        </div>`
      : "";

    if (isEmpty) {
      viewRoot.innerHTML = `${headerHtml}${alertHtml}
        <div class="empty-state">
          <h2 style="margin:0 0 6px;font-size:16px">No LLM calls recorded yet</h2>
          <p class="page-sub" style="max-width:440px;margin:0 auto 16px">
            Send a request through the Playground or Node.js gateway, or click Load demo data to explore team breakdowns and AI insights.
          </p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button id="empty-load-demo" class="btn btn-primary" type="button">Load demo data</button>
            <button id="empty-goto-play" class="btn btn-outline" type="button">Open Playground</button>
          </div>
        </div>`;
    } else {
      const budgetClass =
        summary.budget_used_pct >= 100
          ? "danger"
          : summary.budget_used_pct >= 80
            ? "warn"
            : "";

      const barsHtml = summary.daily_spend
        .map((pt, i) => {
          const totalPct = (pt.cost_usd / maxCost) * 100;
          const livePct = pt.cost_usd > 0 ? (pt.live_cost_usd / pt.cost_usd) * 100 : 0;
          const h = pt.cost_usd > 0 ? Math.max(6, totalPct) : 2;
          return `<div class="chart-col" data-bar-idx="${i}" title="${esc(pt.date)}: ${esc(formatMoney(pt.cost_usd))} (${pt.calls} calls)">
            <div class="chart-bar" style="height:${h}%">
              ${pt.demo_cost_usd > 0 ? `<div class="chart-bar-demo" style="height:${100 - livePct}%"></div>` : ""}
              ${pt.live_cost_usd > 0 ? `<div class="chart-bar-live" style="height:${livePct}%"></div>` : ""}
            </div>
          </div>`;
        })
        .join("");

      const topRows = summary.top_expensive_calls
        .map(
          (c) => `<tr>
            <td><strong>${esc(c.team)}</strong><div class="mono" style="font-size:11px;color:var(--muted)">${esc(c.workflow)}</div></td>
            <td class="mono">${esc(c.model)}</td>
            <td class="mono">${esc(formatNum(c.input_tokens + c.output_tokens))}</td>
            <td class="mono">${c.latency_ms} ms</td>
            <td><span class="pill ${c.is_demo ? "pill-amber" : "pill-emerald"}">${c.is_demo ? "DEMO" : "LIVE"}</span></td>
            <td class="text-right mono"><strong>${esc(formatMoney(c.cost_usd))}</strong></td>
          </tr>`
        )
        .join("");

      viewRoot.innerHTML = `${headerHtml}${alertHtml}
        <div class="kpi-grid">
          <div class="card">
            <div class="kpi-label">Month-to-date Spend</div>
            <div class="kpi-value mono">${esc(formatMoney(summary.month_spend_usd))}</div>
            <div class="kpi-foot">${summary.budget_used_pct}% of ${esc(formatMoney(summary.monthly_budget_usd))} budget</div>
          </div>
          <div class="card">
            <div class="kpi-label">Total Logged Calls</div>
            <div class="kpi-value mono">${esc(formatNum(summary.total_calls))}</div>
            <div class="kpi-foot">Avg latency: <span class="mono">${summary.avg_latency_ms} ms</span></div>
          </div>
          <div class="card">
            <div class="kpi-label">Total Tokens (14d)</div>
            <div class="kpi-value mono">${esc(formatNum(summary.total_input_tokens + summary.total_output_tokens))}</div>
            <div class="kpi-foot mono">${esc(formatNum(summary.total_input_tokens))} in / ${esc(formatNum(summary.total_output_tokens))} out</div>
          </div>
          <div class="card">
            <div class="kpi-label">PII Guard Interventions</div>
            <div class="kpi-value mono">${esc(formatNum(summary.pii_interventions_count))}</div>
            <div class="kpi-foot">${summary.blocked_calls_count} blocked before leaving</div>
          </div>
        </div>

        <div class="card">
          <div class="row-between" style="margin-bottom:10px">
            <div>
              <div style="font-size:13.5px;font-weight:600">Monthly Budget Pacing</div>
              <div class="page-sub">Alert triggers automatically at 80% utilization.</div>
            </div>
            <div class="mono" style="font-size:12px">
              <strong>${esc(formatMoney(summary.month_spend_usd))}</strong> / ${esc(formatMoney(summary.monthly_budget_usd))}
            </div>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${budgetClass}" style="width:${Math.min(100, summary.budget_used_pct)}%"></div>
            <div class="progress-marker" title="80% threshold"></div>
          </div>
        </div>

        <div class="card">
          <div class="row-between">
            <div>
              <div style="font-size:13.5px;font-weight:600">Daily LLM Spend</div>
              <div class="page-sub">Last ${summary.daily_spend.length} days (${summary.total_calls} calls)</div>
            </div>
            <div id="chart-hover-readout" class="mono" style="font-size:11.5px;color:var(--muted)">
              Hover a bar for daily spend
            </div>
          </div>
          <div class="chart-bars">${barsHtml}</div>
          <div class="chart-axis mono">
            <span>${esc(summary.daily_spend[0]?.date || "")}</span>
            <span>${esc(summary.daily_spend[Math.floor(summary.daily_spend.length / 2)]?.date || "")}</span>
            <span>${esc(summary.daily_spend[summary.daily_spend.length - 1]?.date || "")}</span>
          </div>
        </div>

        <div class="grid-3">
          ${renderBreakdown("Spend by Team", "Cost attribution per department", summary.by_team)}
          ${renderBreakdown("Spend by Workflow", "Which feature drives the bill", summary.by_workflow)}
          ${renderBreakdown("Spend by Model", "Distribution across providers", summary.by_model)}
        </div>

        <div class="card" style="padding:0;overflow:hidden">
          <div class="row-between" style="padding:16px 20px;border-bottom:1px solid var(--border)">
            <div>
              <div style="font-size:13.5px;font-weight:600">Most Expensive Calls</div>
              <div class="page-sub">Highest-cost individual LLM requests</div>
            </div>
            <button id="goto-logs-btn" class="btn btn-outline" type="button">View all logs</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Team / Workflow</th>
                  <th>Model</th>
                  <th>Tokens</th>
                  <th>Latency</th>
                  <th>Source</th>
                  <th class="text-right">Cost</th>
                </tr>
              </thead>
              <tbody>${topRows}</tbody>
            </table>
          </div>
        </div>`;

      document.querySelectorAll(".chart-col").forEach((col) => {
        col.addEventListener("mouseenter", () => {
          const pt = summary.daily_spend[Number(col.dataset.barIdx)];
          if (pt) {
            document.getElementById("chart-hover-readout").innerHTML =
              `${esc(pt.date)} · <strong>${esc(formatMoney(pt.cost_usd))}</strong> · ${pt.calls} calls`;
          }
        });
      });
    }

    document.querySelectorAll("#scope-switch button").forEach((b) => {
      b.addEventListener("click", () => {
        state.scope = b.dataset.scope;
        void renderOverview();
      });
    });

    const handleDemo = async (action) => {
      const btn = document.getElementById("load-demo-btn");
      if (btn) btn.disabled = true;
      await api("/api/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      await renderOverview();
    };

    document.getElementById("load-demo-btn")?.addEventListener("click", () => void handleDemo("load"));
    document.getElementById("empty-load-demo")?.addEventListener("click", () => void handleDemo("load"));
    document.getElementById("clear-demo-btn")?.addEventListener("click", () => void handleDemo("clear"));
    document.getElementById("empty-goto-play")?.addEventListener("click", () => navigate("/playground"));
    document.getElementById("goto-optimizer-btn")?.addEventListener("click", () => navigate("/insights"));
    document.getElementById("goto-logs-btn")?.addEventListener("click", () => navigate("/logs"));
  }

  async function renderLogs() {
    viewRoot.innerHTML = `<div class="card">Loading logs...</div>`;
    const qs = new URLSearchParams();
    if (state.teamFilter !== "all") qs.set("team", state.teamFilter);
    if (state.statusFilter !== "all") qs.set("status", state.statusFilter);

    const res = await api(`/api/logs?${qs.toString()}`);
    if (!res.ok) {
      viewRoot.innerHTML = `<div class="card">${esc(res.data.error || "Failed to load logs")}</div>`;
      return;
    }

    const logs = res.data.logs || [];
    const pii = res.data.pii_events || [];
    const teams = Array.from(new Set(logs.map((l) => l.team))).sort();

    const logsTable = logs.length
      ? `<table>
          <thead><tr>
            <th>Timestamp</th><th>Team / Workflow</th><th>Model</th><th>Prompt Preview (Redacted)</th><th>Tokens</th><th>Status</th><th class="text-right">Cost</th>
          </tr></thead>
          <tbody>
            ${logs
              .map(
                (l) => `<tr>
                  <td class="mono" style="font-size:11px;white-space:nowrap;color:var(--muted)">
                    ${esc(new Date(l.created_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }))}
                    ${l.is_demo ? `<span class="pill pill-amber" style="margin-left:4px;font-size:9px">DEMO</span>` : ""}
                  </td>
                  <td><strong>${esc(l.team)}</strong><div class="mono" style="font-size:11px;color:var(--muted)">${esc(l.workflow)}</div></td>
                  <td class="mono">${esc(l.model)}</td>
                  <td style="max-width:300px;color:var(--muted)">${esc(l.prompt_preview)}</td>
                  <td class="mono" style="white-space:nowrap">${esc(formatNum(l.input_tokens))} / ${esc(formatNum(l.output_tokens))}</td>
                  <td><span class="pill ${l.status === "blocked" ? "pill-rose" : l.status === "error" ? "pill-amber" : "pill-emerald"}">${esc(l.status)}</span></td>
                  <td class="text-right mono"><strong>${esc(formatMoney(l.cost_usd))}</strong></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>`
      : `<div style="padding:36px;text-align:center" class="page-sub">No LLM logs match the current filter.</div>`;

    const piiTable = pii.length
      ? `<table>
          <thead><tr>
            <th>Timestamp</th><th>Team / Workflow</th><th>Detected PII Types</th><th>Matches</th><th>Action Taken</th>
          </tr></thead>
          <tbody>
            ${pii
              .map(
                (ev) => `<tr>
                  <td class="mono" style="font-size:11px;white-space:nowrap;color:var(--muted)">
                    ${esc(new Date(ev.created_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }))}
                    ${ev.is_demo ? `<span class="pill pill-amber" style="margin-left:4px;font-size:9px">DEMO</span>` : ""}
                  </td>
                  <td><strong>${esc(ev.team)}</strong><div class="mono" style="font-size:11px;color:var(--muted)">${esc(ev.workflow)}</div></td>
                  <td>${(ev.detected_types || []).map((t) => `<span class="pill mono" style="margin-right:4px">${esc(t)}</span>`).join("")}</td>
                  <td class="mono">${ev.match_count}</td>
                  <td><span class="pill ${ev.action_taken === "blocked" ? "pill-rose" : ev.action_taken === "masked" ? "pill-emerald" : "pill-amber"}">${esc(ev.action_taken)}</span></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>`
      : `<div style="padding:36px;text-align:center" class="page-sub">No PII guard interventions recorded yet.</div>`;

    viewRoot.innerHTML = `
      <div class="row-between">
        <div>
          <h1 class="page-title">Logs &amp; PII Audit</h1>
          <p class="page-sub">Every LLM request and Indian sensitive-data intervention. Raw PII is never stored.</p>
        </div>
        <button id="refresh-logs-btn" class="btn btn-outline" type="button">Refresh</button>
      </div>

      <div class="row-between">
        <div class="segmented" id="logs-tabs">
          <button data-tab="logs" class="${state.logsTab === "logs" ? "active" : ""}">LLM Requests (${logs.length})</button>
          <button data-tab="pii" class="${state.logsTab === "pii" ? "active" : ""}">PII Interventions (${pii.length})</button>
        </div>
        ${
          state.logsTab === "logs"
            ? `<div style="display:flex;gap:8px">
                <select id="team-filter" class="select" style="width:auto">
                  <option value="all">All teams</option>
                  ${teams.map((t) => `<option value="${esc(t)}" ${state.teamFilter === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                </select>
                <select id="status-filter" class="select" style="width:auto">
                  <option value="all">All statuses</option>
                  <option value="success" ${state.statusFilter === "success" ? "selected" : ""}>success</option>
                  <option value="blocked" ${state.statusFilter === "blocked" ? "selected" : ""}>blocked</option>
                  <option value="error" ${state.statusFilter === "error" ? "selected" : ""}>error</option>
                </select>
              </div>`
            : ""
        }
      </div>

      <div class="card table-wrap" style="padding:0;overflow:hidden">
        ${state.logsTab === "logs" ? logsTable : piiTable}
      </div>`;

    document.getElementById("refresh-logs-btn").addEventListener("click", () => void renderLogs());
    document.querySelectorAll("#logs-tabs button").forEach((b) => {
      b.addEventListener("click", () => {
        state.logsTab = b.dataset.tab;
        void renderLogs();
      });
    });
    document.getElementById("team-filter")?.addEventListener("change", (e) => {
      state.teamFilter = e.target.value;
      void renderLogs();
    });
    document.getElementById("status-filter")?.addEventListener("change", (e) => {
      state.statusFilter = e.target.value;
      void renderLogs();
    });
  }

  function renderPlayground() {
    const samples = [
      {
        label: "Clean Support Prompt",
        team: "Support",
        workflow: "ticket-triage",
        prompt:
          "A merchant says their IMPS payout from 2 hours ago is still pending. Write a concise, reassuring 2-sentence reply.",
      },
      {
        label: "Aadhaar + Mobile Leak",
        team: "KYC & Risk",
        workflow: "kyc-doc-extract",
        prompt:
          "Verify onboarding details for applicant Priya Sharma: Aadhaar 4123 4567 8901, mobile +91 98765 43210. Summarize status.",
      },
      {
        label: "PAN + Email + Card",
        team: "Support",
        workflow: "refund-escalation",
        prompt:
          "Customer rahul.verma@startup.in (PAN ABCDE1234F) was double-charged on card 4111 1111 1111 1111. Draft refund escalation note.",
      },
    ];

    const origin = window.location.origin;

    const getSnippet = (team, workflow, model, logOnly) => `// Drop-in Node.js fetch call to TokenTrail Gateway
const res = await fetch("${origin}/api/v1/chat", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": \`Bearer \${process.env.TOKENTRAIL_API_KEY}\`,
  },
  body: JSON.stringify({
    team: "${team}",
    workflow: "${workflow}",
    model: "${model}",
    log_only: ${logOnly},
    prompt: userPrompt,
  }),
});`;

    viewRoot.innerHTML = `
      <div>
        <h1 class="page-title">Gateway Playground &amp; SDK</h1>
        <p class="page-sub">Test <code>POST /api/v1/chat</code>, trigger the Indian PII guard, and copy the Node.js snippet.</p>
      </div>

      <div class="grid-12">
        <form id="pg-form" class="card">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
            <span class="page-sub" style="margin:0">Quick samples:</span>
            ${samples.map((s, i) => `<button type="button" class="btn btn-outline pg-sample" data-idx="${i}">${esc(s.label)}</button>`).join("")}
          </div>

          <div class="grid-3" style="margin-bottom:12px">
            <div class="field" style="margin:0">
              <label>Team</label>
              <input id="pg-team" class="input" value="Support" required />
            </div>
            <div class="field" style="margin:0">
              <label>Workflow</label>
              <input id="pg-workflow" class="input mono" value="ticket-triage" required />
            </div>
            <div class="field" style="margin:0">
              <label>Model</label>
              <select id="pg-model" class="select mono">
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                <option value="gemini-3.5-flash">gemini-3.5-flash</option>
                <option value="gemini-2.5-pro">gemini-2.5-pro</option>
                <option value="gpt-4o">gpt-4o (log-only)</option>
                <option value="gpt-4o-mini">gpt-4o-mini (log-only)</option>
                <option value="claude-3-7-sonnet-latest">claude-3-7-sonnet (log-only)</option>
              </select>
            </div>
          </div>

          <div class="grid-2" style="margin-bottom:12px">
            <div class="field" style="margin:0">
              <label>PII Policy (session test override)</label>
              <select id="pg-pii" class="select">
                <option value="">Use workspace setting</option>
                <option value="block">Block (HTTP 422 before LLM call)</option>
                <option value="mask">Mask (redact &amp; forward)</option>
                <option value="warn">Warn (log alert &amp; forward)</option>
              </select>
            </div>
            <div style="display:flex;align-items:flex-end;padding-bottom:6px">
              <label style="font-size:12.5px;display:flex;align-items:center;gap:8px;cursor:pointer">
                <input id="pg-log-only" type="checkbox" />
                <span><strong>Log-only mode</strong> <span style="color:var(--muted)">(no upstream call)</span></span>
              </label>
            </div>
          </div>

          <div id="pg-token-box" class="grid-2 hidden" style="margin-bottom:12px">
            <div class="field" style="margin:0">
              <label>Reported Input Tokens</label>
              <input id="pg-in-tok" type="number" min="0" value="450" class="input mono" />
            </div>
            <div class="field" style="margin:0">
              <label>Reported Output Tokens</label>
              <input id="pg-out-tok" type="number" min="0" value="140" class="input mono" />
            </div>
          </div>

          <div class="field">
            <label>Prompt</label>
            <textarea id="pg-prompt" rows="5" class="textarea" required>${esc(samples[0].prompt)}</textarea>
          </div>

          <button id="pg-submit" class="btn btn-primary" type="submit">Send via TokenTrail Gateway</button>
        </form>

        <div style="display:flex;flex-direction:column;gap:14px">
          <div class="card">
            <div class="row-between" style="margin-bottom:10px">
              <strong style="font-size:13.5px">Gateway Response</strong>
              <span id="pg-http-badge" class="pill mono hidden"></span>
            </div>
            <div id="pg-output" class="page-sub">
              Run a request to inspect PII detections, calculated cost, and LLM output.
            </div>
          </div>

          <div class="card">
            <div class="row-between" style="margin-bottom:10px">
              <strong style="font-size:13.5px">Node.js SDK Snippet</strong>
              <button id="copy-sdk-btn" class="btn btn-outline" type="button">Copy</button>
            </div>
            <pre id="pg-snippet" class="code-block"><code>${esc(getSnippet("Support", "ticket-triage", "gemini-3.5-flash-lite", false))}</code></pre>
          </div>
        </div>
      </div>`;

    const refreshSnippet = () => {
      const code = getSnippet(
        document.getElementById("pg-team").value,
        document.getElementById("pg-workflow").value,
        document.getElementById("pg-model").value,
        document.getElementById("pg-log-only").checked
      );
      document.getElementById("pg-snippet").textContent = code;
    };

    document.querySelectorAll(".pg-sample").forEach((btn) => {
      btn.addEventListener("click", () => {
        const s = samples[Number(btn.dataset.idx)];
        document.getElementById("pg-team").value = s.team;
        document.getElementById("pg-workflow").value = s.workflow;
        document.getElementById("pg-prompt").value = s.prompt;
        refreshSnippet();
      });
    });

    document.getElementById("pg-log-only").addEventListener("change", (e) => {
      document.getElementById("pg-token-box").classList.toggle("hidden", !e.target.checked);
      refreshSnippet();
    });

    ["pg-team", "pg-workflow", "pg-model"].forEach((id) => {
      document.getElementById(id).addEventListener("input", refreshSnippet);
    });

    document.getElementById("copy-sdk-btn").addEventListener("click", () => {
      navigator.clipboard.writeText(document.getElementById("pg-snippet").textContent);
      const b = document.getElementById("copy-sdk-btn");
      b.textContent = "Copied!";
      setTimeout(() => (b.textContent = "Copy"), 1500);
    });

    document.getElementById("pg-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const submit = document.getElementById("pg-submit");
      const badge = document.getElementById("pg-http-badge");
      const out = document.getElementById("pg-output");
      submit.disabled = true;
      submit.textContent = "Sending...";
      badge.classList.add("hidden");

      const logOnly = document.getElementById("pg-log-only").checked;
      const override = document.getElementById("pg-pii").value;
      const payload = {
        team: document.getElementById("pg-team").value,
        workflow: document.getElementById("pg-workflow").value,
        model: document.getElementById("pg-model").value,
        prompt: document.getElementById("pg-prompt").value,
        log_only: logOnly,
      };
      if (override) payload.override_pii_mode = override;
      if (logOnly) {
        payload.input_tokens = Number(document.getElementById("pg-in-tok").value) || 0;
        payload.output_tokens = Number(document.getElementById("pg-out-tok").value) || 0;
        payload.latency_ms = 640;
      }

      try {
        const res = await api("/api/v1/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        badge.textContent = `HTTP ${res.status}`;
        badge.className = `pill mono ${res.status === 200 ? "pill-emerald" : res.status === 422 ? "pill-rose" : "pill-amber"}`;

        let html = "";
        if (res.data.pii && res.data.pii.match_count > 0) {
          html += `<div class="alert alert-amber" style="margin-bottom:10px">
            <strong>PII Guard triggered (${esc(res.data.pii.action.toUpperCase())})</strong>
            <div style="margin:6px 0">${res.data.pii.detected_types.map((t) => `<span class="pill mono" style="margin-right:4px">${esc(t)}</span>`).join("")}</div>
            ${res.data.pii.masked_preview ? `<div class="mono" style="font-size:11px;word-break:break-word">${esc(res.data.pii.masked_preview)}</div>` : ""}
          </div>`;
        }
        if (res.data.error) {
          html += `<div class="alert alert-rose" style="margin-bottom:10px">${esc(res.data.error)}</div>`;
        }
        if (res.data.response) {
          html += `<div class="card" style="background:var(--surface-alt);padding:12px;margin-bottom:10px;white-space:pre-wrap;font-size:12.5px">${esc(res.data.response)}</div>`;
        }
        if (res.data.usage) {
          html += `<div class="grid-3 mono" style="font-size:11.5px">
            <div class="card" style="padding:8px"><div class="page-sub">COST</div><strong>${esc(formatMoney(res.data.usage.cost_usd))}</strong></div>
            <div class="card" style="padding:8px"><div class="page-sub">TOKENS</div><strong>${res.data.usage.input_tokens}+${res.data.usage.output_tokens}</strong></div>
            <div class="card" style="padding:8px"><div class="page-sub">LATENCY</div><strong>${res.data.usage.latency_ms} ms</strong></div>
          </div>`;
        }
        out.innerHTML = html || "Completed.";
      } finally {
        submit.disabled = false;
        submit.textContent = "Send via TokenTrail Gateway";
      }
    });
  }

  function renderInsights() {
    const starters = [
      "Which workflow cost us the most last week?",
      "Kaunsi team sabse zyada spend kar rahi hai aur kyun?",
      "How many PII leaks (Aadhaar / PAN) were caught?",
      "What is our budget status right now?",
    ];

    const msgsHtml = state.chatMessages.length
      ? state.chatMessages
          .map(
            (m) => `<div>
              <div class="bubble ${m.role === "user" ? "user" : m.isError ? "error" : "assistant"}">${esc(m.content)}</div>
              ${typeof m.groundedRows === "number" ? `<div class="mono" style="font-size:10px;color:var(--muted);margin-top:3px">Grounded in ${m.groundedRows} DB rows (30d)</div>` : ""}
            </div>`
          )
          .join("")
      : `<div>
          <p class="page-sub" style="margin-bottom:10px">Ask a question in English or Hinglish backed by real Postgres aggregates:</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${starters.map((q) => `<button type="button" class="btn btn-outline starter-q">${esc(q)}</button>`).join("")}
          </div>
        </div>`;

    let optHtml = `<div class="empty-state" style="padding:36px 16px">
      <div style="font-size:13px;font-weight:600">Ready to scan your recent workflow patterns</div>
      <p class="page-sub">Click "Analyze recent calls" to find cheaper model downgrades and monthly savings.</p>
    </div>`;

    if (state.optimizerError) {
      optHtml = `<div class="alert alert-amber">${esc(state.optimizerError)}</div>`;
    } else if (state.optimizerResult) {
      const { suggestions, total_monthly_savings_usd } = state.optimizerResult;
      if (!suggestions || suggestions.length === 0) {
        optHtml = `<div class="card page-sub">No obvious model downgrade savings found yet.</div>`;
      } else {
        optHtml = `
          <div class="alert alert-emerald row-between" style="margin-bottom:12px">
            <div>
              <div style="font-size:11px">Estimated Monthly Savings</div>
              <div class="mono" style="font-size:22px;font-weight:700">${esc(formatMoney(total_monthly_savings_usd))} / mo</div>
            </div>
            <div style="font-size:11.5px">${suggestions.length} workflow(s) flagged</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:10px">
            ${suggestions
              .map(
                (s) => `<div class="card" style="background:var(--surface-alt);padding:14px">
                  <div class="row-between" style="margin-bottom:6px">
                    <span style="font-size:12.5px"><strong>${esc(s.team)}</strong> · <span class="mono">${esc(s.workflow)}</span></span>
                    <span class="pill pill-emerald mono">Save ~${esc(formatMoney(s.estimated_monthly_savings_usd))}/mo</span>
                  </div>
                  <div class="mono" style="font-size:11.5px;margin-bottom:6px">
                    <span class="pill">${esc(s.current_model)}</span> → <span class="pill pill-emerald">${esc(s.suggested_model)}</span>
                    <span style="color:var(--muted);margin-left:8px">${s.sample_calls} calls sampled</span>
                  </div>
                  <div style="font-size:12px;color:var(--muted)">${esc(s.reason)}</div>
                </div>`
              )
              .join("")}
          </div>`;
      }
    }

    viewRoot.innerHTML = `
      <div>
        <h1 class="page-title">AI Insights</h1>
        <p class="page-sub">Ask questions in English or Hinglish grounded strictly in DB aggregates, and uncover model cost savings.</p>
      </div>

      <div class="grid-2">
        <div class="card chat-box">
          <div style="padding-bottom:12px;border-bottom:1px solid var(--border)">
            <strong style="font-size:13.5px">Ask your spend</strong>
            <div class="page-sub">English &amp; Hinglish • Grounded in real workspace data</div>
          </div>
          <div id="chat-messages" class="chat-messages">${msgsHtml}</div>
          <form id="ask-form" style="display:flex;gap:8px;padding-top:12px;border-top:1px solid var(--border)">
            <input id="ask-input" class="input" placeholder="e.g. Which workflow cost us the most last week?" required />
            <button id="ask-btn" class="btn btn-primary" type="submit">Ask</button>
          </form>
        </div>

        <div class="card">
          <div class="row-between" style="padding-bottom:12px;border-bottom:1px solid var(--border);margin-bottom:14px">
            <div>
              <strong style="font-size:13.5px">Cost Optimizer</strong>
              <div class="page-sub">Spots workflows overpaying for frontier models</div>
            </div>
            <button id="opt-btn" class="btn btn-primary" type="button">Analyze recent calls</button>
          </div>
          <div id="opt-body">${optHtml}</div>
        </div>
      </div>`;

    const submitQuestion = async (q) => {
      const text = q.trim();
      if (!text) return;
      state.chatMessages.push({ role: "user", content: text });
      renderInsights();
      const btn = document.getElementById("ask-btn");
      btn.disabled = true;
      btn.textContent = "...";
      try {
        const res = await api("/api/ai/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: text, currency: state.currency }),
        });
        if (!res.ok) {
          state.chatMessages.push({
            role: "assistant",
            content: res.data.error || "Could not answer right now.",
            isError: true,
          });
        } else {
          state.chatMessages.push({
            role: "assistant",
            content: res.data.answer,
            groundedRows: res.data.grounded_rows,
          });
        }
      } catch {
        state.chatMessages.push({
          role: "assistant",
          content: "Network error reaching /api/ai/ask.",
          isError: true,
        });
      }
      renderInsights();
    };

    document.querySelectorAll(".starter-q").forEach((b) => {
      b.addEventListener("click", () => void submitQuestion(b.textContent));
    });

    document.getElementById("ask-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const val = document.getElementById("ask-input").value;
      void submitQuestion(val);
    });

    document.getElementById("opt-btn").addEventListener("click", async () => {
      const btn = document.getElementById("opt-btn");
      btn.disabled = true;
      btn.textContent = "Analyzing...";
      state.optimizerError = null;
      try {
        const res = await api("/api/ai/optimize", { method: "POST" });
        if (!res.ok) {
          state.optimizerError = res.data.error || "Optimization failed";
          state.optimizerResult = null;
        } else {
          state.optimizerResult = res.data;
        }
      } catch {
        state.optimizerError = "Network error calling /api/ai/optimize";
      }
      renderInsights();
    });
  }

  async function renderSettings() {
    viewRoot.innerHTML = `<div class="card">Loading settings...</div>`;
    const res = await api("/api/settings");
    if (!res.ok) {
      viewRoot.innerHTML = `<div class="card">${esc(res.data.error || "Failed to load settings")}</div>`;
      return;
    }

    const { workspace, model_prices, capabilities } = res.data;
    let selectedMode = workspace.pii_mode;

    viewRoot.innerHTML = `
      <div>
        <h1 class="page-title">Workspace Settings &amp; Pricing</h1>
        <p class="page-sub">Configure PII Guard policy, monthly budget, gateway API key, and model costs.</p>
      </div>

      <div id="set-status" class="alert alert-emerald hidden"></div>
      <div id="set-error" class="alert alert-rose hidden"></div>

      <div class="grid-2">
        <div class="card">
          <h3 style="margin:0 0 14px;font-size:14px">Workspace &amp; PII Guard Policy</h3>
          <div class="field">
            <label>Workspace Name</label>
            <input id="set-name" class="input" value="${esc(workspace.name)}" />
          </div>
          <div class="field">
            <label>Monthly Budget (USD)</label>
            <input id="set-budget" type="number" min="1" class="input mono" value="${workspace.monthly_budget_usd}" />
          </div>
          <div class="field">
            <label>Indian PII Guard Action (Aadhaar, PAN, Phone, Email, Card)</label>
            <div class="policy-grid" id="policy-grid">
              <button type="button" class="policy-btn ${selectedMode === "block" ? "active" : ""}" data-mode="block">
                <strong style="font-size:12px">Block</strong>
                <div class="page-sub">Reject HTTP 422</div>
              </button>
              <button type="button" class="policy-btn ${selectedMode === "mask" ? "active" : ""}" data-mode="mask">
                <strong style="font-size:12px">Mask</strong>
                <div class="page-sub">Redact &amp; forward</div>
              </button>
              <button type="button" class="policy-btn ${selectedMode === "warn" ? "active" : ""}" data-mode="warn">
                <strong style="font-size:12px">Warn</strong>
                <div class="page-sub">Log &amp; forward</div>
              </button>
            </div>
          </div>
          <button id="save-policy-btn" class="btn btn-primary" type="button">Save Policy</button>
        </div>

        <div style="display:flex;flex-direction:column;gap:14px">
          <div class="card">
            <div class="row-between" style="margin-bottom:10px">
              <div>
                <strong style="font-size:14px">Gateway API Key</strong>
                <div class="page-sub">Stored as SHA-256 hash for Bearer auth on <code>/api/v1/chat</code></div>
              </div>
              <button id="rotate-key-btn" class="btn btn-outline" type="button">
                ${workspace.has_api_key ? "Rotate key" : "Generate key"}
              </button>
            </div>
            <div class="card mono" style="background:var(--surface-alt);padding:10px;font-size:12px">
              ${workspace.api_key_prefix ? `Active key: ${esc(workspace.api_key_prefix)}` : "No API key generated yet."}
            </div>
            ${
              state.newApiKey
                ? `<div class="alert alert-emerald" style="margin-top:10px">
                    <div style="font-size:11px;font-weight:600;margin-bottom:4px">Copy your new API key now (shown once):</div>
                    <div class="mono" style="font-size:12px;word-break:break-all">${esc(state.newApiKey)}</div>
                  </div>`
                : ""
            }
          </div>

          <div class="card">
            <strong style="font-size:14px;display:block;margin-bottom:10px">Environment Integrations</strong>
            <div style="display:flex;flex-direction:column;gap:8px;font-size:12px">
              <div class="row-between"><span>Supabase Auth &amp; Postgres</span><span class="pill ${capabilities.supabase_configured ? "pill-emerald" : "pill-amber"}">${capabilities.supabase_configured ? "Connected" : "Missing"}</span></div>
              <div class="row-between"><span>Supabase Service Role (Bearer auth)</span><span class="pill ${capabilities.service_role_configured ? "pill-emerald" : "pill-amber"}">${capabilities.service_role_configured ? "Connected" : "Missing"}</span></div>
              <div class="row-between"><span>Gemini API Key</span><span class="pill ${capabilities.gemini_configured ? "pill-emerald" : "pill-amber"}">${capabilities.gemini_configured ? "Connected" : "Missing"}</span></div>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <strong style="font-size:14px">Configurable Model Price Table (USD per 1M tokens)</strong>
        <p class="page-sub" style="margin-bottom:14px">Used by the gateway and Cost Optimizer.</p>
        <form id="price-form" style="display:grid;grid-template-columns:1fr 2fr 1fr 1fr auto;gap:8px;margin-bottom:14px">
          <input id="pr-provider" class="input" value="google" placeholder="provider" required />
          <input id="pr-model" class="input mono" placeholder="model_name" required />
          <input id="pr-in" type="number" step="0.0001" min="0" value="0.15" class="input mono" required />
          <input id="pr-out" type="number" step="0.0001" min="0" value="0.60" class="input mono" required />
          <button class="btn btn-primary" type="submit">Save</button>
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Provider</th><th>Model</th><th>Input / 1M</th><th>Output / 1M</th><th class="text-right">Action</th></tr></thead>
            <tbody>
              ${(model_prices || [])
                .map(
                  (p) => `<tr>
                    <td style="text-transform:capitalize">${esc(p.provider)}</td>
                    <td class="mono">${esc(p.model_name)}</td>
                    <td class="mono">$${Number(p.input_cost_per_1m).toFixed(4)}</td>
                    <td class="mono">$${Number(p.output_cost_per_1m).toFixed(4)}</td>
                    <td class="text-right"><button type="button" class="btn btn-outline del-price" data-id="${esc(p.id)}">Remove</button></td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>`;

    document.querySelectorAll("#policy-grid button").forEach((b) => {
      b.addEventListener("click", () => {
        selectedMode = b.dataset.mode;
        document.querySelectorAll("#policy-grid button").forEach((x) => {
          x.classList.toggle("active", x.dataset.mode === selectedMode);
        });
      });
    });

    const saveSettings = async (rotate) => {
      const errEl = document.getElementById("set-error");
      errEl.classList.add("hidden");
      const r = await api("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: document.getElementById("set-name").value,
          pii_mode: selectedMode,
          monthly_budget_usd: Number(document.getElementById("set-budget").value) || 100,
          rotate_api_key: rotate,
        }),
      });
      if (!r.ok) {
        errEl.textContent = r.data.error || "Failed to save settings";
        errEl.classList.remove("hidden");
        return;
      }
      if (r.data.new_api_key) state.newApiKey = r.data.new_api_key;
      await renderSettings();
      const okEl = document.getElementById("set-status");
      okEl.textContent = rotate ? "New API key generated." : "Settings saved.";
      okEl.classList.remove("hidden");
    };

    document.getElementById("save-policy-btn").addEventListener("click", () => void saveSettings(false));
    document.getElementById("rotate-key-btn").addEventListener("click", () => void saveSettings(true));

    document.getElementById("price-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      await api("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: document.getElementById("pr-provider").value,
          model_name: document.getElementById("pr-model").value,
          input_cost_per_1m: Number(document.getElementById("pr-in").value),
          output_cost_per_1m: Number(document.getElementById("pr-out").value),
        }),
      });
      await renderSettings();
    });

    document.querySelectorAll(".del-price").forEach((b) => {
      b.addEventListener("click", async () => {
        await api("/api/settings", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: b.dataset.id }),
        });
        await renderSettings();
      });
    });
  }

  async function renderCurrentRoute() {
    if (state.route === "/logs") return renderLogs();
    if (state.route === "/playground") return renderPlayground();
    if (state.route === "/insights") return renderInsights();
    if (state.route === "/settings") return renderSettings();
    return renderOverview();
  }

  // Wire global shell controls
  document.querySelectorAll("#sidebar-nav .nav-link").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.route));
  });

  document.getElementById("mobile-menu-btn").addEventListener("click", () => {
    sidebar.classList.toggle("open");
  });

  document.getElementById("theme-toggle").addEventListener("click", () => {
    const nextDark = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", nextDark);
    localStorage.setItem("tt_theme", nextDark ? "dark" : "light");
    syncThemeButton();
  });

  document.getElementById("cur-inr").addEventListener("click", () => {
    state.currency = "INR";
    localStorage.setItem("tt_currency", "INR");
    syncCurrencyButtons();
    void renderCurrentRoute();
  });

  document.getElementById("cur-usd").addEventListener("click", () => {
    state.currency = "USD";
    localStorage.setItem("tt_currency", "USD");
    syncCurrencyButtons();
    void renderCurrentRoute();
  });

  document.getElementById("logout-btn").addEventListener("click", async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  });

  window.addEventListener("popstate", () => {
    state.route = ROUTES[window.location.pathname] ? window.location.pathname : "/";
    syncNav();
    void renderCurrentRoute();
  });

  syncThemeButton();
  syncCurrencyButtons();
  syncNav();
  void loadShellInfo().then(() => renderCurrentRoute());
})();
