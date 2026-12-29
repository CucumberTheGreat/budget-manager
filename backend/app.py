import os
import secrets
from datetime import datetime, date, timedelta

from flask import Flask, request, jsonify, send_from_directory, Response

from dotenv import load_dotenv

load_dotenv(override=True)

from config import Config
from models import db, Budget, Expense, SavingsGoal, SavingsTransfer, Category

app = Flask(__name__, static_folder="../frontend", static_url_path="")
app.config.from_object(Config)
db.init_app(app)

APP_PASSWORD = os.environ.get("APP_PASSWORD")


@app.before_request
def require_password():
    auth = request.authorization
    if (APP_PASSWORD and auth and auth.password
            and secrets.compare_digest(auth.password.encode(), APP_PASSWORD.encode())):
        return None
    return Response("Password required", 401, {"WWW-Authenticate": 'Basic realm="Ledger"'})


def parse_date(value, default=None):
    if not value:
        return default
    return datetime.strptime(value, "%Y-%m-%d").date()


def ends_same_day_with_entries(budget):
    """True if closing this period would strand entries made on its first day."""
    return budget.start_date == date.today() and bool(budget.expenses or budget.savings_transfers)


def close_period(budget):
    """End an active period as of yesterday. One that started today is deleted instead,
    so we never store an end date that is before the start date."""
    if budget.start_date < date.today():
        budget.end_date = date.today() - timedelta(days=1)
    else:
        db.session.delete(budget)


SAME_DAY_ERROR = ("This period started today and already has expenses or savings. "
                  "Edit its amount, or wait until tomorrow to end it.")


# ---------------------------------------------------------
# Frontend
# ---------------------------------------------------------
@app.route("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


# ---------------------------------------------------------
# Budgets
# ---------------------------------------------------------
@app.route("/api/budgets", methods=["GET"])
def list_budgets():
    budgets = Budget.query.order_by(Budget.start_date.desc()).all()
    return jsonify([b.to_dict() for b in budgets])


@app.route("/api/budgets/active", methods=["GET"])
def get_active_budget():
    budgets = Budget.query.order_by(Budget.start_date.desc()).all()
    active = next((b for b in budgets if b.is_active()), None)
    if not active:
        return jsonify(None), 200
    return jsonify(active.to_dict())


@app.route("/api/budgets", methods=["POST"])
def create_budget():
    data = request.get_json()

    period_type = data.get("period_type")
    amount = data.get("amount")
    start_date = parse_date(data.get("start_date"), default=date.today())

    if period_type not in ("weekly", "monthly"):
        return jsonify({"error": "period_type must be 'weekly' or 'monthly'"}), 400
    if not amount or float(amount) <= 0:
        return jsonify({"error": "amount must be a positive number"}), 400

    end_date = Budget.calculate_end_date(period_type, start_date)

    if start_date <= date.today() <= end_date:
        # Starting now (or backdated): close whatever is active so only one runs at a time
        active = [b for b in Budget.query.all() if b.is_active()]
        if any(ends_same_day_with_entries(b) for b in active):
            return jsonify({"error": SAME_DAY_ERROR}), 400
        for old in active:
            close_period(old)
    else:
        # Future period: leave the current one alone, but don't allow overlaps
        for other in Budget.query.all():
            if other.start_date <= end_date and other.end_date >= start_date:
                return jsonify({
                    "error": f"That overlaps an existing period ({other.start_date} to {other.end_date})."
                }), 400

    budget = Budget(
        period_type=period_type,
        amount=amount,
        start_date=start_date,
        end_date=end_date,
    )
    db.session.add(budget)
    db.session.commit()
    return jsonify(budget.to_dict()), 201


@app.route("/api/budgets/<int:budget_id>", methods=["GET"])
def get_budget(budget_id):
    budget = Budget.query.get_or_404(budget_id)
    return jsonify(budget.to_dict())


@app.route("/api/budgets/<int:budget_id>", methods=["PUT"])
def update_budget(budget_id):
    budget = Budget.query.get_or_404(budget_id)
    data = request.get_json() or {}

    try:
        period_type = data.get("period_type", budget.period_type)
        start_date = parse_date(data.get("start_date"), default=budget.start_date)
        amount = float(data.get("amount", budget.amount))
    except (ValueError, TypeError):
        return jsonify({"error": "Invalid date or amount"}), 400

    if period_type not in ("weekly", "monthly"):
        return jsonify({"error": "period_type must be 'weekly' or 'monthly'"}), 400
    if amount <= 0:
        return jsonify({"error": "amount must be a positive number"}), 400

    # Only recalculate the end date (and check overlaps) if the type or start date changed.
    # Editing just the amount keeps the existing end date, e.g. for a period you ended early.
    if period_type != budget.period_type or start_date != budget.start_date:
        end_date = Budget.calculate_end_date(period_type, start_date)
        for other in Budget.query.filter(Budget.id != budget_id).all():
            if other.start_date <= end_date and other.end_date >= start_date:
                return jsonify({
                    "error": f"That overlaps an existing period ({other.start_date} to {other.end_date})."
                }), 400
        budget.period_type = period_type
        budget.start_date = start_date
        budget.end_date = end_date

    budget.amount = amount
    db.session.commit()
    return jsonify(budget.to_dict())

@app.route("/api/budgets/<int:budget_id>", methods=["DELETE"])
def delete_budget(budget_id):
    budget = Budget.query.get_or_404(budget_id)
    db.session.delete(budget)
    db.session.commit()
    return jsonify({"deleted": budget_id})


@app.route("/api/budgets/<int:budget_id>/end", methods=["POST"])
def end_budget_early(budget_id):
    """Close out a budget period early so a new one can be started right away."""
    budget = Budget.query.get_or_404(budget_id)
    if not budget.is_active():
        return jsonify({"error": "only a running period can be ended"}), 400
    if ends_same_day_with_entries(budget):
        return jsonify({"error": SAME_DAY_ERROR}), 400
    close_period(budget)
    db.session.commit()
    return jsonify({"ended": budget_id})


# ---------------------------------------------------------
# Expenses
# ---------------------------------------------------------
@app.route("/api/budgets/<int:budget_id>/expenses", methods=["GET"])
def list_expenses(budget_id):
    Budget.query.get_or_404(budget_id)
    expenses = (
        Expense.query.filter_by(budget_id=budget_id)
        .order_by(Expense.date.desc(), Expense.id.desc())
        .all()
    )
    return jsonify([e.to_dict() for e in expenses])


@app.route("/api/budgets/<int:budget_id>/expenses", methods=["POST"])
def add_expense(budget_id):
    budget = Budget.query.get_or_404(budget_id)
    data = request.get_json()

    amount = data.get("amount")
    category = data.get("category")
    expense_date = parse_date(data.get("date"), default=date.today())
    note = data.get("note", "")

    if not amount or float(amount) <= 0:
        return jsonify({"error": "amount must be a positive number"}), 400
    if not category:
        return jsonify({"error": "category is required"}), 400

    if not budget.start_date <= expense_date <= budget.end_date:
        return jsonify({"error": "date must be inside the budget period"}), 400

    expense = Expense(
        budget_id=budget_id,
        amount=amount,
        category=category,
        date=expense_date,
        note=note,
    )
    db.session.add(expense)
    db.session.commit()
    return jsonify(expense.to_dict()), 201


@app.route("/api/expenses/<int:expense_id>", methods=["DELETE"])
def delete_expense(expense_id):
    expense = Expense.query.get_or_404(expense_id)
    db.session.delete(expense)
    db.session.commit()
    return jsonify({"deleted": expense_id})


# ---------------------------------------------------------
# Budget summary (category breakdown)
# ---------------------------------------------------------
@app.route("/api/budgets/<int:budget_id>/summary", methods=["GET"])
def budget_summary(budget_id):
    budget = Budget.query.get_or_404(budget_id)

    category_totals = {}
    for expense in budget.expenses:
        category_totals[expense.category] = category_totals.get(expense.category, 0) + float(expense.amount)

    return jsonify({
        "budget": budget.to_dict(),
        "category_breakdown": [
            {"category": cat, "total": total} for cat, total in category_totals.items()
        ],
    })


# ---------------------------------------------------------
# Savings goals
# ---------------------------------------------------------
@app.route("/api/savings-goals", methods=["GET"])
def list_savings_goals():
    goals = SavingsGoal.query.order_by(SavingsGoal.created_at.asc()).all()
    return jsonify([g.to_dict() for g in goals])


@app.route("/api/savings-goals", methods=["POST"])
def create_savings_goal():
    data = request.get_json()
    name = data.get("name")
    target_amount = data.get("target_amount")

    if not name:
        return jsonify({"error": "name is required"}), 400
    if not target_amount or float(target_amount) <= 0:
        return jsonify({"error": "target_amount must be a positive number"}), 400

    goal = SavingsGoal(name=name, target_amount=target_amount)
    db.session.add(goal)
    db.session.commit()
    return jsonify(goal.to_dict()), 201


@app.route("/api/savings-goals/<int:goal_id>", methods=["DELETE"])
def delete_savings_goal(goal_id):
    goal = SavingsGoal.query.get_or_404(goal_id)
    db.session.delete(goal)
    db.session.commit()
    return jsonify({"deleted": goal_id})


@app.route("/api/savings-goals/<int:goal_id>/transfer", methods=["POST"])
def transfer_to_savings(goal_id):
    """Move money from an active budget's spendable pool into a savings goal."""
    goal = SavingsGoal.query.get_or_404(goal_id)
    data = request.get_json()

    budget_id = data.get("budget_id")
    amount = data.get("amount")

    if not budget_id:
        return jsonify({"error": "budget_id is required"}), 400
    if not amount or float(amount) <= 0:
        return jsonify({"error": "amount must be a positive number"}), 400

    budget = Budget.query.get_or_404(budget_id)

    if float(amount) > budget.remaining_amount():
        return jsonify({"error": "amount exceeds the budget's remaining balance"}), 400

    transfer = SavingsTransfer(budget_id=budget_id, goal_id=goal_id, amount=amount)
    db.session.add(transfer)
    db.session.commit()
    return jsonify(transfer.to_dict()), 201


@app.route("/api/savings/total", methods=["GET"])
def total_savings():
    goals = SavingsGoal.query.all()
    total = sum((float(g.saved_amount()) for g in goals), 0)
    return jsonify({"total_saved": total})

def category_error(name, current_id=None):
    if not name or len(name) > 50:
        return "name must be 1 to 50 characters"
    for c in Category.query.all():
        if c.id != current_id and c.name.lower() == name.lower():
            return "that category already exists"


@app.route("/api/categories", methods=["GET"])
def list_categories():
    if Category.query.count() == 0:
        for name in ["Food", "Transport", "Bills", "Entertainment", "Shopping", "Other"]:
            db.session.add(Category(name=name))
        db.session.commit()
    return jsonify([c.to_dict() for c in Category.query.order_by(Category.id).all()])


@app.route("/api/categories", methods=["POST"])
def create_category():
    name = request.get_json().get("name", "").strip()
    error = category_error(name)
    if error:
        return jsonify({"error": error}), 400
    category = Category(name=name)
    db.session.add(category)
    db.session.commit()
    return jsonify(category.to_dict()), 201


@app.route("/api/categories/<int:category_id>", methods=["PUT"])
def rename_category(category_id):
    category = Category.query.get_or_404(category_id)
    name = request.get_json().get("name", "").strip()
    error = category_error(name, category_id)
    if error:
        return jsonify({"error": error}), 400
    Expense.query.filter_by(category=category.name).update({"category": name})
    category.name = name
    db.session.commit()
    return jsonify(category.to_dict())


@app.route("/api/categories/<int:category_id>", methods=["DELETE"])
def delete_category(category_id):
    category = Category.query.get_or_404(category_id)
    if Category.query.count() == 1:
        return jsonify({"error": "keep at least one category"}), 400
    db.session.delete(category)
    db.session.commit()
    return jsonify({"deleted": category_id})

with app.app_context():
    db.create_all()

if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG") == "1", port=5000)