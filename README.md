# FinTrack - Smart Money Manager

FinTrack is a Flask and SQLite personal finance dashboard with authentication,
persistent financial records, budget planning, expense tracking, savings
history, goals, recommendations and CSV exports.

## Live app

https://smanojk25.pythonanywhere.com/

## Local setup

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python main.py
```

Open http://127.0.0.1:5000.

## Deployment

Install dependencies and run the production WSGI server:

```sh
pip install -r requirements.txt
gunicorn --bind 0.0.0.0:$PORT main:app
```

Set `FLASK_SECRET_KEY` to a long, random value in the hosting provider's
environment settings. Set `FINTRACK_DB_PATH` to a writable path on persistent
storage so financial data survives restarts and redeploys. The app creates its
SQLite tables on startup and starts with no sample financial records.

Do not commit `fintrack.db`, secret values, or environment files.
