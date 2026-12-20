const API = "/api";

let activeBudget = null;
let includeSavings = false;

// ---------------------------------------------------------
// Helpers
// ---------------------------------------------------------
function money(n) {
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function todayISO() {
  return new Date().toISOString().split("T")[0];
}
function showView(view) {
  document.getElementById("no-budget-state").classList.toggle("hidden", view !== "start");
  document.getElementById("dashboard").classList.toggle("hidden", view !== "dashboard");
  document.getElementById("back-to-dashboard-btn").classList.toggle("hidden", !(view === "start" && activeBudget));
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
async function init() {
  document.getElementById("expense-date").value = todayISO();
  document.getElementById("period-start").value = todayISO();

  activeBudget = await api("/budgets/active");

    if (!activeBudget) {
    showView("start");
  } else {
    showView("dashboard");
    await renderDashboard();
  }

  await renderHistory();
}

async function renderDashboard() {
  activeBudget = await api(`/budgets/${activeBudget.id}`);

  document.getElementById("period-pill").textContent =
    `${activeBudget.period_type} · ${activeBudget.start_date} → ${activeBudget.end_date}`;

  document.getElementById("stat-budget").textContent = `$${money(activeBudget.amount)}`;
  document.getElementById("stat-spent").textContent = `$${money(activeBudget.total_spent)}`;
  document.getElementById("stat-saved").textContent = `$${money(activeBudget.total_saved)}`;
  document.getElementById("stat-remaining").textContent = `$${money(activeBudget.remaining_amount)}`;

  const allowanceEl = document.getElementById("daily-allowance");
  allowanceEl.textContent = money(activeBudget.daily_allowance);

  const heroNumber = allowanceEl.closest(".hero-number");
  heroNumber.classList.remove("positive", "warning");
  heroNumber.classList.add(activeBudget.daily_allowance >= 0 ? "positive" : "warning");

  const daysText = activeBudget.days_remaining === 1
    ? "1 day left in this period"
    : `${activeBudget.days_remaining} days left in this period`;
  document.getElementById("days-remaining-text").textContent = daysText;

  await renderTotalBalance();
  await renderExpenses();
  await renderCategoryBreakdown();
  await renderGoals();
}

async function renderTotalBalance() {
  const savingsData = await api("/savings/total");
  const total = includeSavings
    ? activeBudget.remaining_amount + savingsData.total_saved
    : activeBudget.remaining_amount;
  document.getElementById("total-balance").textContent = `$${money(total)}`;
}

async function renderExpenses() {
  const expenses = await api(`/budgets/${activeBudget.id}/expenses`);
  const tbody = document.getElementById("expense-rows");

  if (expenses.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-row">No expenses yet in this period.</td></tr>`;
    return;
  }

  tbody.innerHTML = expenses.map(e => `
    <tr>
      <td>${e.date}</td>
      <td>${e.category}</td>
      <td>${e.note || "—"}</td>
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
  const summary = await api(`/budgets/${activeBudget.id}/summary`);
  const container = document.getElementById("category-breakdown");
  const chart = document.getElementById("category-chart");
  const breakdown = summary.category_breakdown;

  chart.innerHTML = buildCategoryChart(breakdown, activeBudget.amount, activeBudget.total_spent);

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

async function renderHistory() {
  const budgets = await api("/budgets");
  const past = budgets.filter(b => !b.is_active());
  const tbody = document.getElementById("history-rows");

  if (past.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-row">No past periods yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = past.map(b => `
    <tr>
      <td>${b.period_type}</td>
      <td>${b.start_date} → ${b.end_date}</td>
      <td class="num">$${money(b.amount)}</td>
      <td class="num">$${money(b.total_spent)}</td>
      <td class="num">$${money(b.remaining_amount)}</td>
    </tr>
  `).join("");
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
    await api("/budgets", {
      method: "POST",
      body: JSON.stringify({
        period_type: document.getElementById("period-type").value,
        start_date: document.getElementById("period-start").value,
        amount: document.getElementById("period-amount").value,
      }),
    });
    await init();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("expense-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api(`/budgets/${activeBudget.id}/expenses`, {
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
        budget_id: activeBudget.id,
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

document.getElementById("include-savings-toggle").addEventListener("change", async (e) => {
  includeSavings = e.target.checked;
  await renderTotalBalance();
});

document.getElementById("end-period-btn").addEventListener("click", async () => {
  if (confirm("End this period now? It will move to your history and you can start a new one.")) {
    await api(`/budgets/${activeBudget.id}/end`, { method: "POST" });
    await init();
  }
});

document.getElementById("new-period-btn").addEventListener("click", () => showView("start"));
document.getElementById("back-to-dashboard-btn").addEventListener("click", () => showView("dashboard"));
init();
