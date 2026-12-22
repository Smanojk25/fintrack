from flask import Flask, jsonify, request, session, send_file
from werkzeug.security import generate_password_hash, check_password_hash
import sqlite3
import csv
import io
import json
import os
import secrets
from datetime import date, datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("FINTRACK_DB_PATH") or BASE_DIR / "fintrack.db")

app = Flask(__name__)
app.secret_key = os.environ.get("FLASK_SECRET_KEY") or secrets.token_hex(32)

CATEGORIES = [
    ("Health Insurance", 1 / 30),
    ("Rent", 7 / 30),
    ("Food", 1 / 6),
    ("Transport", 1 / 12),
    ("Bills", 1 / 20),
    ("Entertainment", 1 / 12),
    ("Travel / Other Goals", 1 / 20),
    ("Emergency Fund", 1 / 10),
    ("Savings", 1 / 5),
]


def db():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    return con


def init_db():
    con = db()
    con.executescript("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS salaries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        month TEXT NOT NULL,
        salary REAL NOT NULL,
        UNIQUE(user_id, month),
        FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS budgets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        month TEXT NOT NULL,
        category TEXT NOT NULL,
        planned REAL NOT NULL,
        UNIQUE(user_id, month, category),
        FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        amount REAL NOT NULL,
        category TEXT NOT NULL,
        tx_date TEXT NOT NULL,
        payment_method TEXT NOT NULL,
        description TEXT DEFAULT '',
        recurring INTEGER DEFAULT 0,
        essential INTEGER DEFAULT 0,
        FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS savings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        month TEXT NOT NULL,
        savings_deposit REAL DEFAULT 0,
        savings_withdrawal REAL DEFAULT 0,
        emergency_deposit REAL DEFAULT 0,
        emergency_withdrawal REAL DEFAULT 0,
        UNIQUE(user_id, month),
        FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS manual_actuals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        month TEXT NOT NULL,
        category TEXT NOT NULL,
        amount REAL NOT NULL,
        UNIQUE(user_id, month, category),
        FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        target REAL NOT NULL,
        saved REAL DEFAULT 0,
        target_date TEXT,
        monthly_contribution REAL DEFAULT 0,
        FOREIGN KEY(user_id) REFERENCES users(id)
    );
    """)
    con.commit()
    con.commit()
    con.close()


def current_user():
    uid = session.get("user_id")
    if not uid:
        return None
    con = db()
    user = con.execute("SELECT id,name,email FROM users WHERE id=?", (uid,)).fetchone()
    con.close()
    return user


def login_required_json():
    user = current_user()
    if not user:
        return None, (jsonify(error="Authentication required"), 401)
    return user, None


@app.route("/")
def index():
    return app.send_static_file("index.html")


@app.post("/api/auth/register")
def register():
    data = request.get_json(silent=True) or {}
    name, email = (data.get("name") or "").strip(), (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    if not name or not email or len(password) < 6:
        return jsonify(error="Name, valid email and a password of at least 6 characters are required"), 400
    con = db()
    try:
        cur = con.execute("INSERT INTO users(name,email,password_hash,created_at) VALUES(?,?,?,?)",
                          (name, email, generate_password_hash(password), date.today().isoformat()))
        uid = cur.lastrowid
        con.commit()
        session["user_id"] = uid
        return jsonify(message="Account created", user={"id": uid, "name": name, "email": email})
    except sqlite3.IntegrityError:
        return jsonify(error="An account with this email already exists"), 409
    finally:
        con.close()


@app.post("/api/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    con = db()
    user = con.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    con.close()
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify(error="Invalid email or password"), 401
    session["user_id"] = user["id"]
    return jsonify(user={"id": user["id"], "name": user["name"], "email": user["email"]})


@app.post("/api/auth/guest")
def guest_login():
    con = db()
    email = "local-" + secrets.token_hex(12) + "@fintrack.invalid"
    cur = con.execute(
        "INSERT INTO users(name,email,password_hash,created_at) VALUES(?,?,?,?)",
        ("Personal workspace", email, generate_password_hash(secrets.token_urlsafe(32)),
         date.today().isoformat()),
    )
    con.commit()
    session["user_id"] = cur.lastrowid
    con.close()
    return jsonify(message="Fresh personal workspace ready")


@app.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify(message="Logged out")


@app.get("/api/auth/me")
def me():
    user = current_user()
    return jsonify(user=dict(user) if user else None)


@app.get("/api/dashboard")
def dashboard():
    user, error = login_required_json()
    if error:
        return error
    uid = user["id"]
    month = request.args.get("month", date.today().strftime("%Y-%m"))
    con = db()
    salary_row = con.execute("SELECT salary FROM salaries WHERE user_id=? AND month=?", (uid, month)).fetchone()
    salary = salary_row["salary"] if salary_row else 0.0
    budget_rows = con.execute(
        "SELECT category,planned FROM budgets WHERE user_id=? AND month=?", (uid, month)
    ).fetchall()
    planned = {row["category"]: row["planned"] for row in budget_rows}
    tx_rows = con.execute(
        "SELECT category,SUM(amount) total FROM transactions WHERE user_id=? AND substr(tx_date,1,7)=? GROUP BY category",
        (uid, month),
    ).fetchall()
    actual = {row["category"]: row["total"] for row in tx_rows}
    manual_rows = con.execute(
        "SELECT category,amount FROM manual_actuals WHERE user_id=? AND month=?",
        (uid, month),
    ).fetchall()
    for row in manual_rows:
        actual[row["category"]] = row["amount"]
    savings_row = con.execute(
        "SELECT * FROM savings WHERE user_id=? AND month=?", (uid, month)
    ).fetchone()
    savings = dict(savings_row) if savings_row else {
        "savings_deposit": 0, "savings_withdrawal": 0,
        "emergency_deposit": 0, "emergency_withdrawal": 0,
    }
    actual["Savings"] = max(savings["savings_deposit"] - savings["savings_withdrawal"], 0)
    actual["Emergency Fund"] = max(savings["emergency_deposit"] - savings["emergency_withdrawal"], 0)
    all_savings = con.execute(
        "SELECT COALESCE(SUM(savings_deposit-savings_withdrawal),0) s,"
        "COALESCE(SUM(emergency_deposit-emergency_withdrawal),0) e FROM savings WHERE user_id=?",
        (uid,),
    ).fetchone()
    history = con.execute(
        "SELECT month,salary FROM salaries WHERE user_id=? ORDER BY month", (uid,)
    ).fetchall()
    con.close()

    has_data = bool(salary_row or budget_rows or tx_rows or manual_rows or savings_row)
    recommended = {name: salary * ratio for name, ratio in CATEGORIES}
    if not planned:
        planned = recommended
    total_planned = sum(planned.values())
    total_actual = sum(actual.get(category, 0) for category, _ in CATEGORIES
                      if category not in ("Savings", "Emergency Fund"))
    net_savings = savings["savings_deposit"] - savings["savings_withdrawal"]
    emergency_balance = all_savings["e"]
    savings_rate = (net_savings / salary * 100) if salary else 0
    overspend = sum(max(actual.get(c, 0) - planned.get(c, 0), 0)
                    for c in planned if c not in ("Savings", "Emergency Fund"))
    health = max(0, min(100, round(
        min(net_savings / max(recommended["Savings"], 1), 1) * 30 +
        (1 - min(overspend / max(total_planned, 1), 1)) * 25 +
        min(emergency_balance / max(salary * 6, 1), 1) * 20 +
        max(0, 1 - total_actual / max(salary, 1)) * 15 +
        (1 if net_savings >= 0 else 0) * 10
    ))) if has_data else None
    categories = []
    for name, ratio in CATEGORIES:
        rec = recommended[name]
        plan = planned.get(name, 0)
        act = actual.get(name, 0)
        utilisation = act / plan * 100 if plan else (100 if act else 0)
        if not has_data:
            status = "grey"
        elif name in ("Savings", "Emergency Fund"):
            status = "green" if act >= plan else ("amber" if act > 0 else "red")
        else:
            status = "grey" if act == 0 else ("red" if act > plan else ("amber" if utilisation >= 80 else "green"))
        categories.append({
            "category": name, "recommended": rec, "percentage": ratio * 100,
            "planned": plan, "actual": act, "utilisation": utilisation,
            "remaining": plan - act, "status": status,
        })

    months = [row["month"] for row in history[-12:]]
    return jsonify({
        "month": month, "salary": salary,
        "hasData": has_data,
        "recommended": recommended, "planned": planned, "actual": actual,
        "categories": categories, "totalPlanned": total_planned,
        "totalActual": total_actual, "available": salary - total_actual - net_savings - savings["emergency_deposit"],
        "netSavings": net_savings, "emergencyBalance": emergency_balance,
        "savingsRate": savings_rate, "overspend": overspend,
        "totalAccumulatedSavings": all_savings["s"],
        "healthScore": health, "months": months,
    })


@app.get("/api/annual")
def annual_analysis():
    user, error = login_required_json()
    if error:
        return error
    try:
        year = int(request.args.get("year", date.today().year))
    except (TypeError, ValueError):
        return jsonify(error="Year must be a whole number"), 400
    current_year = date.today().year
    if year < current_year - 100 or year > current_year + 100:
        return jsonify(error=f"Year must be between {current_year - 100} and {current_year + 100}"), 400

    uid = user["id"]
    year_prefix = f"{year:04d}-"
    con = db()
    salary_rows = con.execute(
        "SELECT month,salary FROM salaries WHERE user_id=? AND month LIKE ? ORDER BY month",
        (uid, year_prefix + "%"),
    ).fetchall()
    budget_rows = con.execute(
        "SELECT month,category,planned FROM budgets WHERE user_id=? AND month LIKE ?",
        (uid, year_prefix + "%"),
    ).fetchall()
    transaction_rows = con.execute(
        "SELECT substr(tx_date,1,7) month,category,SUM(amount) amount "
        "FROM transactions WHERE user_id=? AND substr(tx_date,1,4)=? GROUP BY month,category",
        (uid, f"{year:04d}"),
    ).fetchall()
    manual_rows = con.execute(
        "SELECT month,category,amount FROM manual_actuals WHERE user_id=? AND month LIKE ?",
        (uid, year_prefix + "%"),
    ).fetchall()
    savings_rows = con.execute(
        "SELECT month,savings_deposit,savings_withdrawal,emergency_deposit,emergency_withdrawal "
        "FROM savings WHERE user_id=? AND month LIKE ?",
        (uid, year_prefix + "%"),
    ).fetchall()
    con.close()

    salaries = {row["month"]: row["salary"] for row in salary_rows}
    budgets = {}
    for row in budget_rows:
        budgets.setdefault(row["month"], {})[row["category"]] = row["planned"]
    transactions = {}
    for row in transaction_rows:
        transactions.setdefault(row["month"], {})[row["category"]] = row["amount"]
    manual_actuals = {}
    for row in manual_rows:
        manual_actuals.setdefault(row["month"], {})[row["category"]] = row["amount"]
    savings_by_month = {row["month"]: dict(row) for row in savings_rows}

    monthly = []
    category_totals = {
        category: {"recommended": 0.0, "planned": 0.0, "actual": 0.0}
        for category, _ in CATEGORIES
    }
    total_income = total_expenses = total_recommended_savings = 0.0
    total_net_savings = total_emergency_net = total_withdrawals = 0.0
    total_overspend = 0.0
    for month_number in range(1, 13):
        month = f"{year:04d}-{month_number:02d}"
        income = salaries.get(month, 0.0)
        recommended = {category: income * ratio for category, ratio in CATEGORIES}
        month_budget = budgets.get(month, {})
        month_actual = dict(transactions.get(month, {}))
        month_actual.update(manual_actuals.get(month, {}))
        savings = savings_by_month.get(month, {})
        savings_net = savings.get("savings_deposit", 0) - savings.get("savings_withdrawal", 0)
        emergency_net = savings.get("emergency_deposit", 0) - savings.get("emergency_withdrawal", 0)
        month_actual["Savings"] = max(savings_net, 0)
        month_actual["Emergency Fund"] = max(emergency_net, 0)
        expense_total = 0.0
        month_overspend = 0.0
        for category, _ in CATEGORIES:
            rec = recommended[category]
            planned = month_budget.get(category, rec if not month_budget else 0.0)
            actual = month_actual.get(category, 0.0)
            category_totals[category]["recommended"] += rec
            category_totals[category]["planned"] += planned
            category_totals[category]["actual"] += actual
            if category not in ("Savings", "Emergency Fund"):
                expense_total += actual
                month_overspend += max(actual - planned, 0.0)

        is_recorded = bool(
            month in salaries or month in budgets or month in transactions
            or month in manual_actuals or month in savings_by_month
        )
        total_income += income
        total_expenses += expense_total
        total_recommended_savings += recommended["Savings"]
        total_net_savings += savings_net
        total_emergency_net += emergency_net
        total_withdrawals += (
            savings.get("savings_withdrawal", 0)
            + savings.get("emergency_withdrawal", 0)
        )
        total_overspend += month_overspend
        monthly.append({
            "month": month,
            "income": income,
            "expenses": expense_total,
            "savings": savings_net,
            "emergency": emergency_net,
            "recorded": is_recorded,
        })

    recorded_months = sum(1 for month in monthly if month["recorded"])
    has_data = recorded_months > 0
    expense_categories = [
        item for item in category_totals.items()
        if item[0] not in ("Savings", "Emergency Fund")
    ]
    highest_category = max(expense_categories, key=lambda item: item[1]["actual"], default=(None, {}))
    recorded_monthly = [item for item in monthly if item["recorded"]]
    highest_month = max(recorded_monthly, key=lambda item: item["expenses"], default={})
    savings_rate = total_net_savings / total_income * 100 if total_income else 0
    avg_expenses = total_expenses / recorded_months if recorded_months else 0
    avg_savings = total_net_savings / recorded_months if recorded_months else 0

    projection = None
    if year == current_year and recorded_months:
        projection = {
            "income": total_income / recorded_months * 12,
            "expenses": total_expenses / recorded_months * 12,
            "savings": total_net_savings / recorded_months * 12,
        }

    return jsonify({
        "year": year,
        "hasData": has_data,
        "recordedMonths": recorded_months,
        "income": total_income,
        "expenses": total_expenses,
        "recommendedSavings": total_recommended_savings,
        "actualSavings": total_net_savings,
        "emergencyNet": total_emergency_net,
        "withdrawals": total_withdrawals,
        "savingsRate": savings_rate,
        "averageExpenses": avg_expenses,
        "averageSavings": avg_savings,
        "overspending": total_overspend,
        "highestCategory": highest_category[0],
        "highestCategoryAmount": highest_category[1].get("actual", 0),
        "highestSpendingMonth": highest_month.get("month") if highest_month else None,
        "monthly": monthly,
        "categories": [
            {"category": category, **values}
            for category, values in category_totals.items()
        ],
        "projection": projection,
    })


@app.put("/api/salary")
def update_salary():
    user, error = login_required_json()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    month, salary = data.get("month"), float(data.get("salary", 0))
    if not month or salary < 0:
        return jsonify(error="Valid month and non-negative salary are required"), 400
    con = db()
    con.execute("INSERT INTO salaries(user_id,month,salary) VALUES(?,?,?) "
                "ON CONFLICT(user_id,month) DO UPDATE SET salary=excluded.salary",
                (user["id"], month, salary))
    con.commit()
    con.close()
    return jsonify(message="Salary updated")


@app.put("/api/budgets")
def update_budgets():
    user, error = login_required_json()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    month, budgets = data.get("month"), data.get("budgets") or {}
    manual_actuals = data.get("manualActuals") or {}
    if not month:
        return jsonify(error="Month is required"), 400
    con = db()
    for category, amount in budgets.items():
        value = float(amount)
        if value < 0:
            con.close()
            return jsonify(error="Budget amounts cannot be negative"), 400
        con.execute("INSERT INTO budgets(user_id,month,category,planned) VALUES(?,?,?,?) "
                    "ON CONFLICT(user_id,month,category) DO UPDATE SET planned=excluded.planned",
                    (user["id"], month, category, value))
    con.commit()
    for category, amount in manual_actuals.items():
        value = float(amount)
        if value < 0:
            con.close()
            return jsonify(error="Actual amounts cannot be negative"), 400
        con.execute("INSERT INTO manual_actuals(user_id,month,category,amount) VALUES(?,?,?,?) "
                    "ON CONFLICT(user_id,month,category) DO UPDATE SET amount=excluded.amount",
                    (user["id"], month, category, value))
    con.commit()
    con.close()
    return jsonify(message="Budgets updated")


@app.get("/api/transactions")
def list_transactions():
    user, error = login_required_json()
    if error:
        return error
    con = db()
    rows = con.execute(
        "SELECT * FROM transactions WHERE user_id=? ORDER BY tx_date DESC,id DESC",
        (user["id"],),
    ).fetchall()
    con.close()
    return jsonify([dict(row) for row in rows])


@app.post("/api/transactions")
def add_transaction():
    user, error = login_required_json()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    try:
        amount = float(data["amount"])
        if amount <= 0:
            raise ValueError
    except (KeyError, ValueError, TypeError):
        return jsonify(error="A positive amount is required"), 400
    required = ["title", "category", "tx_date"]
    if any(not data.get(field) for field in required):
        return jsonify(error="Title, category and date are required"), 400
    con = db()
    cur = con.execute(
        "INSERT INTO transactions(user_id,title,amount,category,tx_date,payment_method,description,recurring,essential) "
        "VALUES(?,?,?,?,?,?,?,?,?)",
        (user["id"], data["title"], amount, data["category"], data["tx_date"],
         data.get("payment_method", "UPI"), data.get("description", ""),
         int(bool(data.get("recurring"))), int(bool(data.get("essential")))),
    )
    con.commit()
    tx_id = cur.lastrowid
    con.close()
    return jsonify(id=tx_id, message="Transaction added")


@app.delete("/api/transactions/<int:tx_id>")
def delete_transaction(tx_id):
    user, error = login_required_json()
    if error:
        return error
    con = db()
    con.execute("DELETE FROM transactions WHERE id=? AND user_id=?", (tx_id, user["id"]))
    con.commit()
    con.close()
    return jsonify(message="Transaction deleted")


@app.get("/api/savings")
def savings_history():
    user, error = login_required_json()
    if error:
        return error
    con = db()
    rows = con.execute(
        "SELECT s.*,c.salary FROM savings s "
        "LEFT JOIN salaries c ON c.user_id=s.user_id AND c.month=s.month "
        "WHERE s.user_id=? ORDER BY s.month DESC", (user["id"],)
    ).fetchall()
    con.close()
    result = []
    cumulative = 0
    for row in sorted(rows, key=lambda r: r["month"]):
        cumulative += row["savings_deposit"] - row["savings_withdrawal"]
        result.append({
            "month": row["month"], "salary": row["salary"] or 0,
            "savingsDeposit": row["savings_deposit"],
            "savingsWithdrawal": row["savings_withdrawal"],
            "emergencyDeposit": row["emergency_deposit"],
            "emergencyWithdrawal": row["emergency_withdrawal"],
            "netSavings": row["savings_deposit"] - row["savings_withdrawal"],
            "cumulativeSavings": cumulative,
        })
    return jsonify(list(reversed(result)))


@app.get("/api/goals")
def goals():
    user, error = login_required_json()
    if error:
        return error
    con = db()
    rows = con.execute("SELECT * FROM goals WHERE user_id=? ORDER BY id", (user["id"],)).fetchall()
    con.close()
    return jsonify([dict(row) for row in rows])


@app.post("/api/goals")
def add_goal():
    user, error = login_required_json()
    if error:
        return error
    data = request.get_json(silent=True) or {}
    target = float(data.get("target", 0))
    if not data.get("name") or target <= 0:
        return jsonify(error="Goal name and positive target are required"), 400
    con = db()
    cur = con.execute(
        "INSERT INTO goals(user_id,name,target,saved,target_date,monthly_contribution) VALUES(?,?,?,?,?,?)",
        (user["id"], data["name"], target, float(data.get("saved", 0)),
         data.get("target_date", ""), float(data.get("monthly_contribution", 0))),
    )
    con.commit()
    con.close()
    return jsonify(id=cur.lastrowid, message="Goal created")


@app.get("/api/recommendations")
def recommendations():
    user, error = login_required_json()
    if error:
        return error
    month = request.args.get("month", date.today().strftime("%Y-%m"))
    con = db()
    salary_row = con.execute("SELECT salary FROM salaries WHERE user_id=? AND month=?", (user["id"], month)).fetchone()
    salary = salary_row["salary"] if salary_row else 0
    rows = con.execute(
        "SELECT category,SUM(amount) total FROM transactions "
        "WHERE user_id=? AND substr(tx_date,1,7)=? GROUP BY category",
        (user["id"], month),
    ).fetchall()
    con.close()
    actual = {row["category"]: row["total"] for row in rows}
    if not salary_row and not rows:
        return jsonify([{
            "title": "Start by recording your monthly income.",
            "calculation": "There are no income or expense records for this month yet.",
            "improvement": "Add your take-home salary and transactions to get personalised insights.",
            "monthly": 0, "annual": 0, "priority": "Getting started",
        }])
    output = []
    for name, ratio in CATEGORIES[:7]:
        recommended = salary * ratio
        amount = actual.get(name, 0)
        if amount > recommended:
            excess = amount - recommended
            output.append({
                "title": f"{name} spending exceeds the recommended budget.",
                "calculation": f"Recorded {inr(amount)} versus a recommendation of {inr(recommended)}.",
                "improvement": f"Reduce discretionary {name.lower()} spending by {inr(excess)} this month.",
                "monthly": excess, "annual": excess * 12, "priority": "High",
            })
    if not output:
        output.append({
            "title": "Your spending is within recommended allocations.",
            "calculation": "No overspending was detected in the current month.",
            "improvement": "Continue your current plan and redirect unused budget towards savings.",
            "monthly": 0, "annual": 0, "priority": "Low",
        })
    return jsonify(output)


@app.get("/api/export.json")
def export_json():
    user, error = login_required_json()
    if error:
        return error
    con = db()
    payload = {
        "salaries": [dict(row) for row in con.execute(
            "SELECT month,salary FROM salaries WHERE user_id=? ORDER BY month", (user["id"],)).fetchall()],
        "budgets": [dict(row) for row in con.execute(
            "SELECT month,category,planned FROM budgets WHERE user_id=? ORDER BY month,category", (user["id"],)).fetchall()],
        "transactions": [dict(row) for row in con.execute(
            "SELECT title,amount,category,tx_date,payment_method,description,recurring,essential FROM transactions WHERE user_id=? ORDER BY tx_date",
            (user["id"],)).fetchall()],
        "savings": [dict(row) for row in con.execute(
            "SELECT month,savings_deposit,savings_withdrawal,emergency_deposit,emergency_withdrawal FROM savings WHERE user_id=? ORDER BY month",
            (user["id"],)).fetchall()],
        "goals": [dict(row) for row in con.execute(
            "SELECT name,target,saved,target_date,monthly_contribution FROM goals WHERE user_id=?",
            (user["id"],)).fetchall()],
    }
    con.close()
    output = io.BytesIO(json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8"))
    output.seek(0)
    return send_file(output, mimetype="application/json", as_attachment=True,
                     download_name="fintrack-full-backup.json")


@app.delete("/api/personal-data")
def clear_personal_data():
    user, error = login_required_json()
    if error:
        return error
    con = db()
    uid = user["id"]
    for table in ("manual_actuals", "transactions", "savings", "budgets", "salaries", "goals"):
        con.execute(f"DELETE FROM {table} WHERE user_id=?", (uid,))
    con.commit()
    con.close()
    return jsonify(message="Personal records cleared")


@app.get("/api/export.csv")
def export_csv():
    user, error = login_required_json()
    if error:
        return error
    month = request.args.get("month", date.today().strftime("%Y-%m"))
    con = db()
    rows = con.execute(
        "SELECT title,amount,category,tx_date,payment_method,description FROM transactions "
        "WHERE user_id=? AND substr(tx_date,1,7)=? ORDER BY tx_date",
        (user["id"], month),
    ).fetchall()
    con.close()
    stream = io.StringIO()
    writer = csv.writer(stream)
    writer.writerow(["Title", "Amount", "Category", "Date", "Payment Method", "Description"])
    for row in rows:
        writer.writerow([row["title"], row["amount"], row["category"], row["tx_date"], row["payment_method"], row["description"]])
    output = io.BytesIO(stream.getvalue().encode("utf-8-sig"))
    output.seek(0)
    return send_file(output, mimetype="text/csv", as_attachment=True,
                     download_name=f"fintrack-transactions-{month}.csv")


def inr(value):
    value = round(float(value), 2)
    s = f"{abs(value):,.2f}"
    parts = s.split(".")
    whole = parts[0].replace(",", "")
    if len(whole) > 3:
        last = whole[-3:]
        rest = whole[:-3]
        groups = []
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        whole = ",".join(groups + [last])
    result = whole + "." + parts[1]
    return ("-₹" if value < 0 else "₹") + result


init_db()

if __name__ == "__main__":
    app.run(
        debug=False,
        host=os.environ.get("HOST", "127.0.0.1"),
        port=int(os.environ.get("PORT", "5000")),
    )
