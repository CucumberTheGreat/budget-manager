from datetime import date, timedelta
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


class Budget(db.Model):
    """A single budget period: either a week or a month, with a total amount."""
    __tablename__ = "budgets"

    id = db.Column(db.Integer, primary_key=True)
    period_type = db.Column(db.String(10), nullable=False)  # "weekly" or "monthly"
    amount = db.Column(db.Numeric(10, 2), nullable=False)
    start_date = db.Column(db.Date, nullable=False, default=date.today)
    end_date = db.Column(db.Date, nullable=False)
    created_at = db.Column(db.DateTime, server_default=db.func.now())

    expenses = db.relationship("Expense", backref="budget", cascade="all, delete-orphan")
    savings_transfers = db.relationship("SavingsTransfer", backref="budget", cascade="all, delete-orphan")

    @staticmethod
    def calculate_end_date(period_type, start_date):
        if period_type == "weekly":
            return start_date + timedelta(days=6)
        elif period_type == "monthly":
            # roughly a month out; keeps things simple without a calendar library
            next_month = start_date.month % 12 + 1
            year = start_date.year + (1 if start_date.month == 12 else 0)
            try:
                return date(year, next_month, start_date.day) - timedelta(days=1)
            except ValueError:
                # e.g. Jan 31 -> Feb doesn't have 31 days, fall back to last day of month
                if next_month == 12:
                    return date(year + 1, 1, 1) - timedelta(days=1)
                return date(year, next_month + 1, 1) - timedelta(days=1)
        raise ValueError("period_type must be 'weekly' or 'monthly'")

    def total_spent(self):
        return sum((e.amount for e in self.expenses), start=0)

    def total_saved_from_budget(self):
        return sum((t.amount for t in self.savings_transfers), start=0)

    def status(self):
        """'upcoming' (hasn't started), 'active' (running now) or 'past' (finished)."""
        today = date.today()
        if today < self.start_date:
            return "upcoming"
        if today > self.end_date:
            return "past"
        return "active"

    def days_remaining(self):
        today = date.today()
        if today > self.end_date:
            return 0
        if today < self.start_date:
            # not started yet: the whole period is still ahead
            return (self.end_date - self.start_date).days + 1
        return (self.end_date - today).days + 1  # inclusive of today

    def remaining_amount(self):
        return float(self.amount) - float(self.total_spent()) - float(self.total_saved_from_budget())

    def daily_allowance(self):
        remaining_days = self.days_remaining()
        if remaining_days <= 0:
            return 0
        return round(self.remaining_amount() / remaining_days, 2)

    def is_active(self):
        return self.status() == "active"

    def to_dict(self):
        return {
            "id": self.id,
            "period_type": self.period_type,
            "amount": float(self.amount),
            "start_date": self.start_date.isoformat(),
            "end_date": self.end_date.isoformat(),
            "total_spent": float(self.total_spent()),
            "total_saved": float(self.total_saved_from_budget()),
            "remaining_amount": self.remaining_amount(),
            "days_remaining": self.days_remaining(),
            "daily_allowance": self.daily_allowance(),
            "is_active": self.is_active(),
            "status": self.status(),
        }


class Expense(db.Model):
    """A single expense entry tied to a budget period."""
    __tablename__ = "expenses"

    id = db.Column(db.Integer, primary_key=True)
    budget_id = db.Column(db.Integer, db.ForeignKey("budgets.id"), nullable=False)
    amount = db.Column(db.Numeric(10, 2), nullable=False)
    category = db.Column(db.String(50), nullable=False)
    date = db.Column(db.Date, nullable=False, default=date.today)
    note = db.Column(db.String(255))
    created_at = db.Column(db.DateTime, server_default=db.func.now())

    def to_dict(self):
        return {
            "id": self.id,
            "budget_id": self.budget_id,
            "amount": float(self.amount),
            "category": self.category,
            "date": self.date.isoformat(),
            "note": self.note,
        }


class SavingsGoal(db.Model):
    """A savings goal, e.g. 'New Laptop', with a target amount."""
    __tablename__ = "savings_goals"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    target_amount = db.Column(db.Numeric(10, 2), nullable=False)
    created_at = db.Column(db.DateTime, server_default=db.func.now())

    transfers = db.relationship("SavingsTransfer", backref="goal", cascade="all, delete-orphan")

    def saved_amount(self):
        return sum((t.amount for t in self.transfers), start=0)

    def to_dict(self):
        saved = float(self.saved_amount())
        target = float(self.target_amount)
        return {
            "id": self.id,
            "name": self.name,
            "target_amount": target,
            "saved_amount": saved,
            "progress_percent": round(min(saved / target * 100, 100), 1) if target > 0 else 0,
        }


class SavingsTransfer(db.Model):
    """A transfer of money from a budget's spendable pool into a savings goal."""
    __tablename__ = "savings_transfers"

    id = db.Column(db.Integer, primary_key=True)
    budget_id = db.Column(db.Integer, db.ForeignKey("budgets.id"), nullable=False)
    goal_id = db.Column(db.Integer, db.ForeignKey("savings_goals.id"), nullable=False)
    amount = db.Column(db.Numeric(10, 2), nullable=False)
    date = db.Column(db.Date, nullable=False, default=date.today)
    created_at = db.Column(db.DateTime, server_default=db.func.now())

    def to_dict(self):
        return {
            "id": self.id,
            "budget_id": self.budget_id,
            "goal_id": self.goal_id,
            "amount": float(self.amount),
            "date": self.date.isoformat(),
        }
    
class Category(db.Model):
    __tablename__ = "categories"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(50), nullable=False, unique=True)

    def to_dict(self):
        return {"id": self.id, "name": self.name}