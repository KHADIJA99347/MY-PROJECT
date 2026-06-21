const page = document.body.dataset.page;
const THEME_KEY = "smart-waste-theme";

const appState = {
    charts: new Map(),
};

const shared = {
    apiIndicator: document.getElementById("apiIndicator"),
    apiStatusText: document.getElementById("apiStatusText"),
    lastUpdatedText: document.getElementById("lastUpdatedText"),
    notice: document.getElementById("notice"),
    themeToggle: document.getElementById("themeToggle"),
    themeToggleLabel: document.getElementById("themeToggleLabel"),
};

document.addEventListener("DOMContentLoaded", () => {
    applyTheme(getStoredTheme());
    bindThemeToggle();
    initializePage().catch((error) => {
        setApiStatus(false);
        showNotice(error.message || "Unable to load the page.", true);
    });
});

async function initializePage() {
    switch (page) {
        case "dashboard":
            await initDashboardPage();
            break;
        case "bins":
            await initBinsPage();
            break;
        case "routes":
            await initRoutesPage();
            break;
        case "analytics":
            await initAnalyticsPage();
            break;
        case "reports":
            await initReportsPage();
            break;
        case "settings":
            await initSettingsPage();
            break;
        default:
            break;
    }
}

async function initDashboardPage() {
    const dashboard = await apiGet("/api/dashboard");
    setApiStatus(true);
    setLastUpdated(dashboard.meta.generated_at);

    document.getElementById("cityName").textContent = dashboard.city_name;
    document.getElementById("nextRouteTitle").textContent = dashboard.next_route
        ? `${dashboard.next_route.id} - ${dashboard.next_route.route_name}`
        : "No upcoming route";
    document.getElementById("nextRouteMeta").textContent = dashboard.next_route
        ? `${dashboard.next_route.truck_id} | ${dashboard.next_route.date} ${dashboard.next_route.start_time} | ${dashboard.next_route.status}`
        : "Create a connected route to begin dispatch.";

    renderStatCards(document.getElementById("dashboardStats"), [
        ["Total Bins", dashboard.stats.total_bins, "Active smart bins registered in the city."],
        ["Overflow Alerts", dashboard.stats.overflow_alerts, `${dashboard.stats.warning_bins} more bins are in warning state.`],
        ["Active Routes", dashboard.stats.active_routes, `${dashboard.stats.completed_routes} completed collection routes.`],
        ["Average Fill", `${dashboard.stats.average_fill}%`, "Average live capacity across all bins."],
        ["Route Completion", `${dashboard.stats.average_completion}%`, "Mean progress across current route plans."],
        ["Coverage", `${dashboard.stats.coverage_rate}%`, "Bins already attached to route planning."],
    ]);

    renderAlerts(document.getElementById("dashboardAlerts"), dashboard.alerts);
    renderRouteCards(document.getElementById("dashboardRoutes"), dashboard.routes.slice(0, 3));
    renderBinsTable(document.getElementById("dashboardBinsTable"), dashboard.critical_bins);
    drawBarChart(document.getElementById("fillChart"), dashboard.analytics.fill_levels);
}

async function initBinsPage() {
    const dashboard = await apiGet("/api/dashboard");
    setApiStatus(true);
    setLastUpdated(dashboard.meta.generated_at);

    renderBinsTable(document.getElementById("binsTableBody"), dashboard.bins);
    renderWatchList(document.getElementById("binWatchList"), dashboard.critical_bins);

    const form = document.getElementById("binForm");
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const payload = Object.fromEntries(new FormData(form).entries());
        payload.capacity = Number(payload.capacity);

        try {
            const response = await apiPost("/api/bins", payload);
            renderBinsTable(document.getElementById("binsTableBody"), response.dashboard.bins);
            renderWatchList(document.getElementById("binWatchList"), response.dashboard.critical_bins);
            setLastUpdated(response.dashboard.meta.generated_at);
            form.reset();
            showNotice(response.message);
        } catch (error) {
            showNotice(error.message || "Unable to register bin.", true);
        }
    });
}

async function initRoutesPage() {
    const [dashboard, routes] = await Promise.all([apiGet("/api/dashboard"), apiGet("/api/routes")]);
    setApiStatus(true);
    setLastUpdated(dashboard.meta.generated_at);
    setRouteDefaults();

    renderRouteCards(document.getElementById("routesList"), routes);
    renderRouteBinHints(document.getElementById("routeBinHints"), dashboard.bins);

    const form = document.getElementById("routeForm");
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const payload = Object.fromEntries(new FormData(form).entries());
        payload.distance_km = Number(payload.distance_km);
        payload.completion = Number(payload.completion);

        try {
            const response = await apiPost("/api/routes", payload);
            renderRouteCards(document.getElementById("routesList"), response.dashboard.routes);
            renderRouteBinHints(document.getElementById("routeBinHints"), response.dashboard.bins);
            setLastUpdated(response.dashboard.meta.generated_at);
            form.reset();
            setRouteDefaults();
            showNotice(response.message);
        } catch (error) {
            showNotice(error.message || "Unable to create route.", true);
        }
    });
}

async function initAnalyticsPage() {
    const dashboard = await apiGet("/api/dashboard");
    setApiStatus(true);
    setLastUpdated(dashboard.meta.generated_at);

    drawBarChart(document.getElementById("analyticsFillChart"), dashboard.analytics.fill_levels);
    renderMetricBars(document.getElementById("routeStatusChart"), dashboard.analytics.route_status_mix);
    renderMetricBars(document.getElementById("wasteMixChart"), dashboard.analytics.waste_mix);
    renderMetricBars(document.getElementById("routeProgressChart"), dashboard.analytics.route_progress, true);
}

async function initReportsPage() {
    const reports = await apiGet("/api/reports");
    setApiStatus(true);
    setLastUpdated(reports.generated_at);

    renderStatCards(document.getElementById("reportSummary"), [
        ["Total Bins", reports.summary.total_bins, "All monitored bins in the system."],
        ["Overflow", reports.summary.overflow_alerts, "Bins that need immediate collection."],
        ["Active Routes", reports.summary.active_routes, "Routes planned or in progress."],
        ["Completed Routes", reports.summary.completed_routes, "Routes closed successfully."],
    ]);
    renderMetricBars(document.getElementById("binHealthChart"), reports.bin_health);
    document.getElementById("reportGeneratedAt").innerHTML = `<strong>${escapeHtml(reports.generated_at)}</strong><p class="empty-state">Latest computed reporting snapshot from the Flask backend.</p>`;

    document.getElementById("reportTableBody").innerHTML = reports.route_table.length
        ? reports.route_table.map((route) => `
            <tr>
                <td>${escapeHtml(route.id)}<br><span class="empty-state">${escapeHtml(route.name)}</span></td>
                <td>${escapeHtml(route.truck_id)}</td>
                <td>${escapeHtml(route.date)}</td>
                <td>${escapeHtml(String(route.stops))}</td>
                <td>${escapeHtml(String(route.distance_km))} km</td>
                <td>${escapeHtml(String(route.completion))}%</td>
                <td>${renderBadge(route.status)}</td>
                <td>${renderBadge(route.priority)}</td>
            </tr>
        `).join("")
        : `<tr><td colspan="8" class="empty-state">No route records available.</td></tr>`;
}

async function initSettingsPage() {
    const [settings, dashboard] = await Promise.all([apiGet("/api/settings"), apiGet("/api/dashboard")]);
    setApiStatus(true);
    setLastUpdated(dashboard.meta.generated_at);

    fillForm(document.getElementById("settingsForm"), settings);
    renderSettingsPreview(document.getElementById("settingsPreview"), settings, dashboard);

    const form = document.getElementById("settingsForm");
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const payload = Object.fromEntries(new FormData(form).entries());
        payload.warning_threshold = Number(payload.warning_threshold);
        payload.overflow_threshold = Number(payload.overflow_threshold);

        try {
            const response = await apiPost("/api/settings", payload);
            fillForm(form, response.settings);
            renderSettingsPreview(document.getElementById("settingsPreview"), response.settings, response.dashboard);
            setLastUpdated(response.dashboard.meta.generated_at);
            showNotice(response.message);
        } catch (error) {
            showNotice(error.message || "Unable to save settings.", true);
        }
    });
}

async function apiGet(url) {
    const response = await fetch(url);
    const body = await response.json();
    if (!response.ok) {
        throw new Error(body.error || "Request failed.");
    }
    return body;
}

async function apiPost(url, payload) {
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    const body = await response.json();
    if (!response.ok) {
        throw new Error(body.error || "Request failed.");
    }
    return body;
}

function renderStatCards(container, cards) {
    container.innerHTML = cards.map(([title, value, note]) => `
        <article class="stat-card">
            <h3>${escapeHtml(title)}</h3>
            <strong>${escapeHtml(String(value))}</strong>
            <p>${escapeHtml(note)}</p>
        </article>
    `).join("");
}

function renderAlerts(container, alerts) {
    if (!alerts.length) {
        container.innerHTML = `<div class="stack-item normal"><strong>All clear</strong><span class="empty-state">No critical bin alerts right now.</span></div>`;
        return;
    }

    container.innerHTML = alerts.map((alert) => `
        <div class="stack-item ${alert.status.toLowerCase()}">
            <strong>${escapeHtml(alert.title)}</strong>
            <span>${escapeHtml(alert.detail)}</span>
        </div>
    `).join("");
}

function renderWatchList(container, bins) {
    if (!bins.length) {
        container.innerHTML = `<div class="stack-item normal"><strong>Healthy network</strong><span class="empty-state">No warning or overflow bins.</span></div>`;
        return;
    }

    container.innerHTML = bins.map((bin) => `
        <div class="stack-item ${bin.status.toLowerCase()}">
            <strong>${escapeHtml(bin.id)} - ${escapeHtml(bin.location)}</strong>
            <span>${escapeHtml(bin.waste_type)} waste at ${escapeHtml(String(bin.capacity))}% capacity.</span>
        </div>
    `).join("");
}

function renderBinsTable(container, bins) {
    const fullTable = container.id === "binsTableBody";
    const colspan = fullTable ? 6 : 5;

    if (!bins.length) {
        container.innerHTML = `<tr><td colspan="${colspan}" class="empty-state">No bins found.</td></tr>`;
        return;
    }

    container.innerHTML = bins.map((bin) => `
        <tr>
            <td>${escapeHtml(bin.id)}</td>
            <td>${escapeHtml(bin.location)}</td>
            <td>${escapeHtml(bin.waste_type)}</td>
            <td>${escapeHtml(String(bin.capacity))}%</td>
            <td>${renderBadge(bin.status)}</td>
            ${fullTable ? `<td>${escapeHtml(bin.last_updated)}</td>` : ""}
        </tr>
    `).join("");
}

function renderRouteCards(container, routes) {
    if (!routes.length) {
        container.innerHTML = `<div class="route-card"><strong>No routes yet</strong><p class="empty-state">Create the first connected route for your truck fleet.</p></div>`;
        return;
    }

    container.innerHTML = routes.map((route) => `
        <article class="route-card">
            <div class="route-top">
                <div>
                    <strong>${escapeHtml(route.id)} - ${escapeHtml(route.route_name)}</strong>
                    <span class="empty-state">${escapeHtml(route.truck_id)} driven by ${escapeHtml(route.driver)}</span>
                </div>
                <div>${renderBadge(route.status)} ${renderBadge(route.priority)}</div>
            </div>
            <div class="route-meta">
                <span>${escapeHtml(route.date)} ${escapeHtml(route.start_time)}</span>
                <span>${escapeHtml(String(route.distance_km))} km</span>
                <span>${escapeHtml(String(route.stop_count))} stops</span>
            </div>
            <div class="route-path">
                ${route.path.map((node, index) => `
                    <span class="route-node">${escapeHtml(node)}</span>${index < route.path.length - 1 ? '<span class="route-line"></span>' : ""}
                `).join("")}
            </div>
            <p class="route-notes">${escapeHtml(route.notes || "No special route notes added.")}</p>
            <div class="route-footer">
                <div>
                    <strong>Linked bins</strong>
                    <span class="empty-state">${escapeHtml(route.linked_bins.join(", ") || "None linked")}</span>
                </div>
                <div style="min-width: 180px;">
                    <div class="progress"><span style="width:${route.completion}%;"></span></div>
                    <div class="empty-state">${escapeHtml(String(route.completion))}% complete</div>
                </div>
            </div>
        </article>
    `).join("");
}

function renderRouteBinHints(container, bins) {
    const critical = bins.filter((bin) => bin.status !== "Normal");
    const source = critical.length ? critical : bins.slice(0, 5);

    container.innerHTML = source.map((bin) => `
        <div class="stack-item ${bin.status.toLowerCase()}">
            <strong>${escapeHtml(bin.id)}</strong>
            <span>${escapeHtml(bin.location)} | ${escapeHtml(bin.waste_type)} | ${escapeHtml(String(bin.capacity))}%</span>
        </div>
    `).join("");
}

function renderMetricBars(container, items, percentMode = false) {
    if (!items.length) {
        container.innerHTML = `<div class="metric-item"><strong>No data</strong><span class="empty-state">No metrics available yet.</span></div>`;
        return;
    }

    const maxValue = Math.max(...items.map((item) => Number(item.value)), 1);
    container.innerHTML = items.map((item) => {
        const rawValue = Number(item.value);
        const width = percentMode ? Math.max(4, rawValue) : Math.max(4, (rawValue / maxValue) * 100);
        return `
            <div class="metric-item">
                <header>
                    <strong>${escapeHtml(item.label)}</strong>
                    <span>${escapeHtml(String(rawValue))}${percentMode ? "%" : ""}</span>
                </header>
                <div class="metric-bar"><span style="width:${width}%;"></span></div>
            </div>
        `;
    }).join("");
}

function renderSettingsPreview(container, settings, dashboard) {
    container.innerHTML = `
        <div class="stack-item normal">
            <strong>${escapeHtml(settings.city_name)}</strong>
            <span>Warning begins at ${escapeHtml(String(settings.warning_threshold))}% and overflow begins at ${escapeHtml(String(settings.overflow_threshold))}%.</span>
        </div>
        <div class="stack-item warning">
            <strong>Dispatch Window</strong>
            <span>${escapeHtml(settings.dispatch_window)} | Auto dispatch: ${escapeHtml(settings.auto_dispatch)}</span>
        </div>
        <div class="stack-item overflow">
            <strong>Current Load</strong>
            <span>${escapeHtml(String(dashboard.stats.overflow_alerts))} overflow bins and ${escapeHtml(String(dashboard.stats.warning_bins))} warning bins respond to these thresholds.</span>
        </div>
    `;
}

function fillForm(form, values) {
    Object.entries(values).forEach(([key, value]) => {
        const field = form.elements.namedItem(key);
        if (field) {
            field.value = value;
        }
    });
}

function setRouteDefaults() {
    const form = document.getElementById("routeForm");
    if (!form) {
        return;
    }

    const dateField = form.elements.namedItem("date");
    const timeField = form.elements.namedItem("start_time");
    dateField.value = new Date().toISOString().split("T")[0];
    timeField.value = "08:00";
    form.elements.namedItem("status").value = "Planned";
    form.elements.namedItem("priority").value = "High";
    form.elements.namedItem("completion").value = "0";
}

function drawBarChart(canvas, points) {
    if (!canvas) {
        return;
    }

    appState.charts.set(canvas.id, { canvas, points });

    const context = canvas.getContext("2d");
    const width = canvas.clientWidth || 760;
    const height = 320;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const isLightTheme = document.body.dataset.theme === "light";
    const textColor = isLightTheme ? "rgba(17, 37, 56, 0.78)" : "rgba(238, 246, 251, 0.72)";
    const secondaryTextColor = isLightTheme ? "rgba(17, 37, 56, 0.62)" : "rgba(238, 246, 251, 0.68)";
    const gridColor = isLightTheme ? "rgba(17, 37, 56, 0.1)" : "rgba(255, 255, 255, 0.08)";

    context.fillStyle = textColor;
    context.font = "14px Bahnschrift";

    if (!points.length) {
        context.fillText("No data available.", 28, 42);
        return;
    }

    const padding = { top: 28, right: 24, bottom: 58, left: 38 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;
    const slotWidth = chartWidth / points.length;
    const barWidth = Math.min(52, slotWidth * 0.56);

    context.strokeStyle = gridColor;
    for (let step = 0; step <= 4; step += 1) {
        const y = padding.top + (chartHeight / 4) * step;
        context.beginPath();
        context.moveTo(padding.left, y);
        context.lineTo(width - padding.right, y);
        context.stroke();
    }

    points.forEach((point, index) => {
        const x = padding.left + slotWidth * index + (slotWidth - barWidth) / 2;
        const barHeight = (Number(point.value) / 100) * chartHeight;
        const y = padding.top + chartHeight - barHeight;
        const gradient = context.createLinearGradient(0, y, 0, y + barHeight);
        gradient.addColorStop(0, Number(point.value) >= 90 ? "#fb7185" : Number(point.value) >= 70 ? "#ffb84d" : "#4ade80");
        gradient.addColorStop(1, "#4cc9f0");

        context.fillStyle = gradient;
        roundRect(context, x, y, barWidth, barHeight, 12);
        context.fill();
        context.fillStyle = textColor;
        context.fillText(`${point.value}%`, x + 4, y - 10);
        context.fillStyle = secondaryTextColor;
        context.fillText(point.label, x + 2, height - 18);
    });
}

function roundRect(context, x, y, width, height, radius) {
    context.beginPath();
    context.moveTo(x + radius, y);
    context.lineTo(x + width - radius, y);
    context.quadraticCurveTo(x + width, y, x + width, y + radius);
    context.lineTo(x + width, y + height - radius);
    context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    context.lineTo(x + radius, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - radius);
    context.lineTo(x, y + radius);
    context.quadraticCurveTo(x, y, x + radius, y);
    context.closePath();
}

function renderBadge(value) {
    const normalized = String(value).toLowerCase();
    let className = "badge-info";

    if (normalized === "normal" || normalized === "low") {
        className = "badge-normal";
    } else if (normalized === "warning" || normalized === "medium" || normalized === "planned" || normalized === "in progress") {
        className = normalized === "in progress" ? "badge-progress" : "badge-warning";
    } else if (normalized === "overflow" || normalized === "high" || normalized === "delayed") {
        className = normalized === "high" ? "badge-high" : "badge-overflow";
    } else if (normalized === "completed") {
        className = "badge-completed";
    }

    return `<span class="badge ${className}">${escapeHtml(String(value))}</span>`;
}

function setApiStatus(isLive) {
    shared.apiIndicator.classList.toggle("is-live", isLive);
    shared.apiStatusText.textContent = isLive ? "Flask backend connected" : "Backend unavailable";
}

function bindThemeToggle() {
    if (!shared.themeToggle) {
        return;
    }

    shared.themeToggle.addEventListener("click", () => {
        const nextTheme = document.body.dataset.theme === "light" ? "dark" : "light";
        applyTheme(nextTheme);
        localStorage.setItem(THEME_KEY, nextTheme);
    });
}

function getStoredTheme() {
    const stored = localStorage.getItem(THEME_KEY);
    return stored === "light" ? "light" : "dark";
}

function applyTheme(theme) {
    document.body.dataset.theme = theme;
    if (shared.themeToggleLabel) {
        shared.themeToggleLabel.textContent = theme === "light" ? "Dark Mode" : "Light Mode";
    }
    redrawCharts();
}

function redrawCharts() {
    appState.charts.forEach(({ canvas, points }) => {
        drawBarChart(canvas, points);
    });
}

function setLastUpdated(text) {
    shared.lastUpdatedText.textContent = `Last synced: ${text}`;
}

let noticeTimer;

function showNotice(message, isError = false) {
    shared.notice.textContent = message;
    shared.notice.classList.add("show");
    shared.notice.classList.toggle("error", isError);

    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
        shared.notice.classList.remove("show");
    }, 3200);
}

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}
