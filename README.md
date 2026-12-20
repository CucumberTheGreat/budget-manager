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

## Tech stack

- **Backend**: Python, Flask (REST API)
- **Database**: PostgreSQL via SQLAlchemy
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

1. Install PostgreSQL and create a database:
   ```sql
   CREATE DATABASE budget_planner;
   ```
2. Install backend dependencies:
   ```bash
   cd backend
   pip install -r requirements.txt
   ```
3. Set your database connection (or edit the default in `config.py`):
   ```bash
   export DATABASE_URL="postgresql://username:password@localhost:5432/budget_planner"
   ```
4. Run the app:
   ```bash
   python app.py
   ```
5. Open `http://localhost:5000` — the Flask app serves both the API and the frontend.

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
| POST | `/api/savings-goals/<id>/transfer` | Move money into a goal |
| GET | `/api/savings/total` | Total saved across all goals |

## Next steps

- User accounts / authentication (currently single-user, local use)
- A React frontend as a v2, once I've learned the framework
- Recurring/scheduled expenses (e.g. rent, subscriptions)
- Charts for spending trends across periods
