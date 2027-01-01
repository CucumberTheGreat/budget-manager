const API = "/api";

let currentBudget = null;   // the period shown on the dashboard (current, upcoming or past)
let allBudgets = [];        // every period, used by the "All periods" table
let includeSavings = false;

// ---------------------------------------------------------
// Helpers
// ---------------------------------------------------------
function money(n) {
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function todayISO() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dateRange(b) {
  // A period ended on its own start day has an end date before its start date
  if (b.end_date < b.start_date) return `${b.start_date} (ended same day)`;
  return `${b.start_date} → ${b.end_date}`;
}

function isDashboardVisible() {
  return !document.getElementById("dashboard").classList.contains("hidden");
}

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Something went wrong");
  }
  if (res.status === 204) return null;
  return res.json();
}

// ---------------------------------------------------------
// Switching between the start screen and the dashboard
// ---------------------------------------------------------
function applyView(view) {
  document.getElementById("no-budget-state").classList.toggle("hidden", view !== "start");
  document.getElementById("dashboard").classList.toggle("hidden", view !== "dashboard");
  document.getElementById("back-to-dashboard-btn").classList.toggle("hidden", !(view === "start" && currentBudget));
  drawHistory();
}

// html2canvas takes a picture of the current screen, which becomes the curtain
const snapshotScript = document.createElement("script");
snapshotScript.src = "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
document.head.append(snapshotScript);
let curtainBusy = false;

// t goes from 0 (the untouched screen) to 1 (fully open)
function drawCurtain(ctx, picture, w, h, t, scale) {
  const folds = 9;
  const lag = 0.35; // how far the bottom trails behind the top
  const row = 4;
  const fold = w / 2 / folds;
  const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
  ctx.clearRect(0, 0, w, h);

  for (const right of [false, true]) {
    const mirror = (x) => (right ? w - x : x);
    // distance of fold line n from the side of the screen, at height y
    const foldX = (n, y) => {
      const p = ease(Math.min(1, Math.max(0, (t - lag * (y / h)) / (1 - lag))));
      const sway = Math.sin(y / 110 + n * 1.3 + t * 8) * 12 * Math.sin(Math.PI * t) * (y / h);
      return n === 0 ? 0 : fold * n * (1 - p) + sway;
    };

    // squeeze each piece of the old screen into its new place, row by row
    for (let n = 0; n < folds; n++) {
      const from = right ? w - fold * (n + 1) : fold * n;
      for (let y = 0; y < h; y += row) {
        const a = mirror(foldX(n, y));
        const b = mirror(foldX(n + 1, y));
        const width = Math.abs(b - a);
        if (width < 0.1) continue;
        ctx.drawImage(picture, from * scale, y * scale, fold * scale, row * scale,
          Math.min(a, b), y, width + 0.7, row + 0.5);
      }
    }

    // soft shadows and highlights that appear as the fabric gathers
    ctx.globalAlpha = Math.min(1, t * 4);
    for (let n = 0; n < folds; n++) {
      const band = (start, end, color) => {
        ctx.beginPath();
        for (let y = 0; y < h + 10; y += 10) ctx.lineTo(mirror(foldX(n + start, y)), y);
        for (let y = Math.ceil(h / 10) * 10; y >= 0; y -= 10) ctx.lineTo(mirror(foldX(n + end, y)), y);
        ctx.fillStyle = color;
        ctx.fill();
      };
      for (const size of [0.35, 0.22, 0.1]) {
        band(1 - size, 1, "rgba(34, 40, 31, 0.08)");
        band(0.45 - size / 2, 0.45 + size / 2, "rgba(255, 255, 255, 0.07)");
      }
    }
    ctx.globalAlpha = 1;
  }
}

async function showView(view) {
  const changing = isDashboardVisible() !== (view === "dashboard");
  const onScreen = document.querySelector("#dashboard:not(.hidden), #no-budget-state:not(.hidden)");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!changing || !onScreen || reduceMotion || curtainBusy || !window.html2canvas) {
    applyView(view);
    return;
  }

  curtainBusy = true;
  const w = document.documentElement.clientWidth;
  const h = window.innerHeight;
  const scale = window.devicePixelRatio || 1;
  let picture;
  try {
    picture = await html2canvas(document.body, {
      x: window.scrollX, y: window.scrollY, width: w, height: h,
      scale, backgroundColor: "#EAE5D8", logging: false,
    });
  } catch {
    curtainBusy = false;
    applyView(view);
    return;
  }

  const canvas = document.createElement("canvas");
  canvas.className = "curtain";
  canvas.width = w * scale;
  canvas.height = h * scale;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  drawCurtain(ctx, picture, w, h, 0, scale);
  document.body.append(canvas);
  applyView(view); // the new screen is now waiting behind the curtain

  const began = performance.now();
  const frame = (now) => {
    const t = Math.min(1, Math.max(0, (now - began) / 1400));
    drawCurtain(ctx, picture, w, h, t, scale);
    if (t < 1) {
      requestAnimationFrame(frame);
    } else {
      canvas.remove();
      curtainBusy = false;
    }
  };
  requestAnimationFrame(frame);
}

async function openBudget(id) {
  currentBudget = { id };
  showView("dashboard");
  await renderDashboard();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------------------------------------------------------
// Category colors
// ---------------------------------------------------------
// Mirrors the --chart-1..8 tokens in style.css
const CATEGORY_PALETTE = [
  "#4B6B4F", "#33556F", "#A24328", "#C9A227",
  "#7B4B6B", "#4B7B7A", "#8B5E3C", "#5E5B8B",
];
const DEFAULT_CATEGORY_COLORS = {
  Food: CATEGORY_PALETTE[0],
  Transport: CATEGORY_PALETTE[1],
  Bills: CATEGORY_PALETTE[2],
  Entertainment: CATEGORY_PALETTE[3],
  Shopping: CATEGORY_PALETTE[4],
  Other: CATEGORY_PALETTE[5],
};

function categoryColor(category) {
  if (DEFAULT_CATEGORY_COLORS[category]) return DEFAULT_CATEGORY_COLORS[category];
  // Deterministic fallback for custom categories so a name always gets the same color.
  let hash = 0;
  for (let i = 0; i < category.length; i++) hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  return CATEGORY_PALETTE[hash % CATEGORY_PALETTE.length];
}

// ---------------------------------------------------------
// Donut chart: starts as one full "unspent" ring, then fills
// in a colored wedge per category as you log expenses.
// ---------------------------------------------------------
function buildCategoryChart(breakdown, budgetAmount, totalSpent) {
  const r = 15.9155; // circumference ≈ 100, so percentages map directly to dash lengths
  const cx = 18, cy = 18;

  const basisTotal = budgetAmount > 0 ? budgetAmount : (totalSpent || 1);
  const sorted = [...breakdown].sort((a, b) => b.total - a.total);

  let cumulative = 0;
  const segments = sorted.map(c => {
    const pct = Math.max(0, Math.min(100, (c.total / basisTotal) * 100));
    const seg = `
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
        stroke="${categoryColor(c.category)}" stroke-width="4"
        stroke-dasharray="${pct} ${100 - pct}"
        stroke-dashoffset="${25 - cumulative}" />`;
    cumulative += pct;
    return seg;
  }).join("");

  const spentPct = basisTotal > 0 ? Math.round((totalSpent / basisTotal) * 100) : 0;

  return `
    <svg viewBox="0 0 36 36">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--paper-raised)" stroke-width="4" />
      ${segments}
      <text x="18" y="17" text-anchor="middle" class="category-chart-center">${spentPct}%</text>
      <text x="18" y="23" text-anchor="middle" class="category-chart-center">spent</text>
    </svg>`;
}

// ---------------------------------------------------------
// Load + render everything
// ---------------------------------------------------------
async function init(preferId = null) {
  document.getElementById("expense-date").value = todayISO();
  document.getElementById("period-start").value = todayISO();

  const budgets = await api("/budgets"); // newest start date first
  allBudgets = budgets;

  const preferred = preferId ? budgets.find(b => b.id === preferId) : null;
  const active = budgets.find(b => b.status === "active");
  const nextUpcoming = budgets
    .filter(b => b.status === "upcoming")
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0];

  // Which period does the dashboard show? The one asked for, else the active one,
  // else the next upcoming one, else the most recent past one (if any).
  currentBudget = preferred || active || nextUpcoming || budgets[0] || null;

  if (preferred || active || nextUpcoming) {
    showView("dashboard");
    await renderDashboard();
  } else {
    // Nothing running or coming up: land on the start form.
    // The "Back to dashboard" link still lets you view the latest past period.
    showView("start");
  }
}

async function refreshHistory() {
  allBudgets = await api("/budgets");
  drawHistory();
}

async function renderDashboard() {

  currentBudget = await api(`/budgets/${currentBudget.id}`);
  const b = currentBudget;
  const status = b.status;

      const dateInput = document.getElementById("expense-date");
  dateInput.min = b.start_date;
  dateInput.max = b.end_date;
  if (dateInput.value < b.start_date || dateInput.value > b.end_date) {
    const today = todayISO();
    dateInput.value = today >= b.start_date && today <= b.end_date ? today : b.start_date;
  }

  document.getElementById("period-heading").textContent =
    { active: "Current period", upcoming: "Upcoming period", past: "Past period" }[status];
  document.getElementById("period-pill").textContent = `${b.period_type} · ${dateRange(b)}`;

  document.getElementById("stat-budget").textContent = `$${money(b.amount)}`;
  document.getElementById("stat-spent").textContent = `$${money(b.total_spent)}`;
  document.getElementById("stat-saved").textContent = `$${money(b.total_saved)}`;
  document.getElementById("stat-remaining").textContent = `$${money(b.remaining_amount)}`;

  // Only a running period can be ended early
  document.getElementById("end-period-btn").classList.toggle("hidden", status !== "active");

  // Headline number depends on where the period is in time
  const heroValue = status === "past" ? b.remaining_amount : b.daily_allowance;
  document.getElementById("hero-label").textContent =
    status === "past" ? "Left over when this period ended"
    : status === "upcoming" ? `Daily allowance once it starts on ${b.start_date}`
    : "You can spend today";

  const allowanceEl = document.getElementById("daily-allowance");
  allowanceEl.textContent = money(heroValue);

  const heroNumber = allowanceEl.closest(".hero-number");
  heroNumber.classList.remove("positive", "warning");
  heroNumber.classList.add(heroValue >= 0 ? "positive" : "warning");

  let daysText;
  if (status === "past") {
    daysText = "This period has ended";
  } else if (status === "upcoming") {
    daysText = `Starts ${b.start_date} · ${b.days_remaining} days long`;
  } else {
    daysText = b.days_remaining === 1
      ? "1 day left in this period"
      : `${b.days_remaining} days left in this period`;
  }
  document.getElementById("days-remaining-text").textContent = daysText;

  await renderTotalBalance();
  await renderExpenses();
  await renderCategoryBreakdown();
  await renderGoals();
  await refreshHistory();
}

async function renderTotalBalance() {
  const savingsData = await api("/savings/total");
  const total = includeSavings
    ? currentBudget.remaining_amount + savingsData.total_saved
    : currentBudget.remaining_amount;
  document.getElementById("total-balance").textContent = `$${money(total)}`;
}

async function renderExpenses() {
  const expenses = await api(`/budgets/${currentBudget.id}/expenses`);
  const tbody = document.getElementById("expense-rows");

  if (expenses.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-row">No expenses yet in this period.</td></tr>`;
    return;
  }

  tbody.innerHTML = expenses.map(e => `
    <tr>
      <td>${e.date}</td>
      <td>${escapeHtml(e.category)}</td>
      <td>${escapeHtml(e.note || "—")}</td>
      <td class="num">$${money(e.amount)}</td>
      <td><button class="row-delete" data-id="${e.id}">Remove</button></td>
    </tr>
  `).join("");

  tbody.querySelectorAll(".row-delete").forEach(btn => {
    btn.addEventListener("click", async () => {
      await api(`/expenses/${btn.dataset.id}`, { method: "DELETE" });
      await renderDashboard();
    });
  });
}

async function renderCategoryBreakdown() {
  const summary = await api(`/budgets/${currentBudget.id}/summary`);
  const container = document.getElementById("category-breakdown");
  const chart = document.getElementById("category-chart");
  const breakdown = summary.category_breakdown;

  chart.innerHTML = buildCategoryChart(breakdown, currentBudget.amount, currentBudget.total_spent);

  if (breakdown.length === 0) {
    container.innerHTML = `<p class="empty-row">Nothing to break down yet.</p>`;
    return;
  }

  container.innerHTML = breakdown
    .sort((a, b) => b.total - a.total)
    .map(c => `
      <div class="category-row">
        <span class="cat-label">
          <span class="cat-swatch" style="background:${categoryColor(c.category)}"></span>
          ${c.category}
        </span>
        <span class="cat-amount">$${money(c.total)}</span>
      </div>
    `).join("");
}

async function renderGoals() {
  const goals = await api("/savings-goals");
  const container = document.getElementById("goals-list");

  if (goals.length === 0) {
    container.innerHTML = `<p class="empty-row">No savings goals yet. Create one above.</p>`;
    return;
  }

  container.innerHTML = goals.map(g => `
    <div class="goal-card">
      <div class="goal-top">
        <span class="goal-name">${g.name}</span>
        <span class="goal-amounts">$${money(g.saved_amount)} / $${money(g.target_amount)}</span>
      </div>
      <div class="goal-bar-track">
        <div class="goal-bar-fill" style="width: ${g.progress_percent}%"></div>
      </div>
      <div class="goal-actions">
        <button class="btn-text" data-transfer="${g.id}" data-name="${g.name}">Add money →</button>
        <button class="row-delete" data-delete-goal="${g.id}">Delete</button>
      </div>
    </div>
  `).join("");

  container.querySelectorAll("[data-transfer]").forEach(btn => {
    btn.addEventListener("click", () => openTransferModal(btn.dataset.transfer, btn.dataset.name));
  });
  container.querySelectorAll("[data-delete-goal]").forEach(btn => {
    btn.addEventListener("click", async () => {
      await api(`/savings-goals/${btn.dataset.deleteGoal}`, { method: "DELETE" });
      await renderDashboard();
    });
  });
}

// ---------------------------------------------------------
// "All periods" table: View / Edit / Delete on every row
// ---------------------------------------------------------
function drawHistory() {
  const tbody = document.getElementById("history-rows");

  if (allBudgets.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-row">No periods yet.</td></tr>`;
    return;
  }

  const dashboardVisible = isDashboardVisible();

  tbody.innerHTML = allBudgets.map(b => {
    const viewing = dashboardVisible && currentBudget && currentBudget.id === b.id;
    const viewPart = viewing
      ? `<span class="muted">Viewing</span>`
      : `<button class="btn-text" data-view="${b.id}">View</button>`;
    const statusText = b.status.charAt(0).toUpperCase() + b.status.slice(1);
    return `
      <tr>
        <td>${b.period_type}</td>
        <td>${dateRange(b)}</td>
        <td class="num">$${money(b.amount)}</td>
        <td class="num">$${money(b.total_spent)}</td>
        <td class="num">$${money(b.remaining_amount)}</td>
        <td>${statusText}</td>
        <td>
          <div class="row-actions">
            ${viewPart}
            <button class="btn-text" data-edit-period="${b.id}">Edit</button>
            <button class="row-delete" data-delete-period="${b.id}">Delete</button>
          </div>
        </td>
      </tr>`;
  }).join("");

  tbody.querySelectorAll("[data-view]").forEach(btn => {
    btn.addEventListener("click", () => openBudget(Number(btn.dataset.view)));
  });
  tbody.querySelectorAll("[data-edit-period]").forEach(btn => {
    btn.addEventListener("click", () => openEditModal(Number(btn.dataset.editPeriod)));
  });
  tbody.querySelectorAll("[data-delete-period]").forEach(btn => {
    btn.addEventListener("click", () => deletePeriod(Number(btn.dataset.deletePeriod)));
  });
}

function askConfirm(title, message, warning, okLabel) {
  const modal = document.getElementById("confirm-modal");
  const okBtn = document.getElementById("confirm-ok");
  const cancelBtn = document.getElementById("confirm-cancel");

  document.getElementById("confirm-title").textContent = title;
  document.getElementById("confirm-message").textContent = message;
  document.getElementById("confirm-warning").textContent = warning;
  okBtn.textContent = okLabel;
  modal.classList.remove("hidden");
  cancelBtn.focus();

  return new Promise(resolve => {
    const close = answer => {
      modal.classList.add("hidden");
      resolve(answer);
    };
    okBtn.onclick = () => close(true);
    cancelBtn.onclick = () => close(false);
  });
}

async function deletePeriod(id) {
  const b = allBudgets.find(x => x.id === id);
  if (!b) return;

  const type = b.period_type === "weekly" ? "Weekly" : "Monthly";
  const ok = await askConfirm(
    "Delete period?",
    `${type} period\n${dateRange(b)}`,
    "Its expenses and savings transfers will also be deleted.\nThis can't be undone.",
    "Delete"
  );
  if (!ok) return;

  try {
    await api(`/budgets/${id}`, { method: "DELETE" });
    const wasCurrent = currentBudget && currentBudget.id === id;

    if (isDashboardVisible()) {
      if (wasCurrent) {
        await init();            // pick another period (or the start screen)
      } else {
        await renderDashboard(); // stay where you are, just refresh the numbers
      }
    } else {
      // On the start screen: stay here, just refresh the table
      await refreshHistory();
      if (wasCurrent) {
        currentBudget = allBudgets[0] ? { id: allBudgets[0].id } : null;
      }
      showView("start");
    }
  } catch (err) {
    alert(err.message);
  }
}

// ---------------------------------------------------------
// Edit period modal
// ---------------------------------------------------------
let editingId = null;

function openEditModal(id) {
  const b = allBudgets.find(x => x.id === id);
  if (!b) return;
  editingId = id;
  document.getElementById("edit-period-type").value = b.period_type;
  document.getElementById("edit-start").value = b.start_date;
  document.getElementById("edit-amount").value = b.amount;
  document.getElementById("edit-modal").classList.remove("hidden");
}

function closeEditModal() {
  document.getElementById("edit-modal").classList.add("hidden");
  editingId = null;
}

// ---------------------------------------------------------
// Transfer modal
// ---------------------------------------------------------
let transferGoalId = null;

function openTransferModal(goalId, goalName) {
  transferGoalId = goalId;
  document.getElementById("transfer-goal-name").textContent = goalName;
  document.getElementById("transfer-amount").value = "";
  document.getElementById("transfer-modal").classList.remove("hidden");
}

function closeTransferModal() {
  document.getElementById("transfer-modal").classList.add("hidden");
  transferGoalId = null;
}

// ---------------------------------------------------------
// Event listeners
// ---------------------------------------------------------
document.getElementById("new-budget-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const created = await api("/budgets", {
      method: "POST",
      body: JSON.stringify({
        period_type: document.getElementById("period-type").value,
        start_date: document.getElementById("period-start").value,
        amount: document.getElementById("period-amount").value,
      }),
    });
    e.target.reset();
    await init(created.id); // jump straight to the period you just made
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("expense-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api(`/budgets/${currentBudget.id}/expenses`, {
      method: "POST",
      body: JSON.stringify({
        amount: document.getElementById("expense-amount").value,
        category: document.getElementById("expense-category").value,
        date: document.getElementById("expense-date").value,
        note: document.getElementById("expense-note").value,
      }),
    });
    e.target.reset();
    document.getElementById("expense-date").value = todayISO();
    await renderDashboard();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("goal-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/savings-goals", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("goal-name").value,
        target_amount: document.getElementById("goal-target").value,
      }),
    });
    e.target.reset();
    await renderGoals();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("transfer-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api(`/savings-goals/${transferGoalId}/transfer`, {
      method: "POST",
      body: JSON.stringify({
        budget_id: currentBudget.id,
        amount: document.getElementById("transfer-amount").value,
      }),
    });
    closeTransferModal();
    await renderDashboard();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("transfer-cancel").addEventListener("click", closeTransferModal);

document.getElementById("edit-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api(`/budgets/${editingId}`, {
      method: "PUT",
      body: JSON.stringify({
        period_type: document.getElementById("edit-period-type").value,
        start_date: document.getElementById("edit-start").value,
        amount: document.getElementById("edit-amount").value,
      }),
    });
    closeEditModal();
    if (isDashboardVisible()) {
      await renderDashboard();
    } else {
      await refreshHistory();
    }
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("edit-cancel").addEventListener("click", closeEditModal);

document.getElementById("include-savings-toggle").addEventListener("change", async (e) => {
  includeSavings = e.target.checked;
  await renderTotalBalance();
});

document.getElementById("end-period-btn").addEventListener("click", async () => {
  if (confirm("End this period now? It will move to your history, or be removed if it started today and is empty.")) {
    try {
      await api(`/budgets/${currentBudget.id}/end`, { method: "POST" });
      await init();
    } catch (err) {
      alert(err.message);
    }
  }
});

document.getElementById("new-period-btn").addEventListener("click", () => showView("start"));

document.getElementById("back-to-dashboard-btn").addEventListener("click", async () => {
  showView("dashboard");
  await renderDashboard();
});

let categories = [];

async function loadCategories() {
  categories = await api("/categories");
  const select = document.getElementById("expense-category");
  const chosen = select.value;
  select.innerHTML = categories.map(c => `<option>${escapeHtml(c.name)}</option>`).join("");
  if (categories.some(c => c.name === chosen)) select.value = chosen;

  document.getElementById("categories-list").innerHTML = categories.map(c => `
    <div class="category-edit-row">
      <input type="text" value="${escapeHtml(c.name)}" maxlength="50">
      <button type="button" class="btn-text" data-save="${c.id}">Save</button>
      <button type="button" class="row-delete" data-remove="${c.id}">Delete</button>
    </div>`).join("");
}

document.getElementById("categories-list").addEventListener("click", async (e) => {
  const { save, remove } = e.target.dataset;
  if (!save && !remove) return;
  try {
    if (save) {
      const name = e.target.parentElement.querySelector("input").value;
      await api(`/categories/${save}`, { method: "PUT", body: JSON.stringify({ name }) });
    } else {
      const category = categories.find(c => c.id === Number(remove));
      const ok = await askConfirm("Delete category?", category.name, "Past expenses will keep this name.", "Delete");
      if (!ok) return;
      await api(`/categories/${remove}`, { method: "DELETE" });
    }
    await loadCategories();
    if (save && isDashboardVisible()) await renderDashboard();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("category-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const name = document.getElementById("category-name").value;
    await api("/categories", { method: "POST", body: JSON.stringify({ name }) });
    e.target.reset();
    await loadCategories();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("manage-categories-btn").addEventListener("click", () =>
  document.getElementById("categories-modal").classList.remove("hidden"));
document.getElementById("categories-close").addEventListener("click", () =>
  document.getElementById("categories-modal").classList.add("hidden"));

loadCategories();

init();