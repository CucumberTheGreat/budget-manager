# Ledger — Weekly & Monthly Budget Planner

A full-stack budgeting app that tells you exactly how much you can spend **today** based on what's left in your current budget period — recalculated automatically every time you log an expense or move money into savings.

## Why this exists

Most budget trackers just show you a running total. Ledger goes one step further: it divides what's left in your period by the days remaining, so the number that matters most — *"can I afford this today?"* — is always front and center.

## Features

- **Weekly or monthly budgets** — set a total amount and a start date, the app tracks the rest
- **Daily allowance** — automatically recalculated: `(budget − spent − saved) / days remaining`
- **Expense tracking** — log expenses by amount, category, date, and note; view and delete them in a running ledger
- **Category breakdown** — see where your money is actually going within the period
- **Savings goals** — set a target (e.g. "New Laptop"), transfer money into it from your active budget, and track progress
- **Include/exclude savings toggle** — view your total balance either with or without money you've set aside, so savings never get accidentally treated as spendable
- **Budget history** — past periods are kept and viewable, not overwritten
- **Switch views anytime** — move between the dashboard and the "start a new period" screen without losing your current budget

## Tech stack

- **Backend**: Python, Flask (REST API)
- **Database**: SQLite by default (PostgreSQL supported) via SQLAlchemy
- **Frontend**: HTML, CSS, vanilla JavaScript (no framework — calls the API directly with `fetch`)

## Project structure

```
backend/
  app.py            # Flask app + all REST routes
  models.py         # SQLAlchemy models: Budget, Expense, SavingsGoal, SavingsTransfer
  config.py         # database configuration
  requirements.txt
frontend/
  index.html
  css/style.css
  js/app.js
```

## How the daily allowance works

Every budget period has an `amount`, a `start_date`, and a calculated `end_date`. Each time the dashboard loads:

```
remaining = budget.amount − total_expenses − total_transferred_to_savings
daily_allowance = remaining / days_left_in_period
```

Money moved into a savings goal is treated as leaving the spendable pool immediately (like a special expense) — it's not spendable, but it's also not "lost": the **include savings toggle** lets you see it added back into your total balance when you want the full picture of what you have.

## Setup

1. Install the backend dependencies:
   ```bash
   cd backend
   pip install Flask Flask-SQLAlchemy
   ```
2. Run the app:
   ```bash
   python app.py
   ```
3. Open `http://localhost:5000`. The Flask app serves both the API and the frontend.

The app uses SQLite by default, so there's nothing else to install. The database file is created automatically at `backend/instance/budget.db` the first time you run it.

### Using PostgreSQL instead (optional)

Create a database named `budget_planner`, install `psycopg2-binary`, and set the connection string before running:

```bash
export DATABASE_URL="postgresql://username:password@localhost:5432/budget_planner"
```

On Windows PowerShell, use `$env:DATABASE_URL="..."` instead of `export`.

## API overview

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/budgets` | List all budget periods |
| GET | `/api/budgets/active` | Get the current active period |
| POST | `/api/budgets` | Start a new budget period |
| POST | `/api/budgets/<id>/end` | End a period early |
| GET/POST | `/api/budgets/<id>/expenses` | List or add expenses |
| DELETE | `/api/expenses/<id>` | Remove an expense |
| GET | `/api/budgets/<id>/summary` | Category breakdown for a period |
| GET/POST | `/api/savings-goals` | List or create savings goals |
| POST |