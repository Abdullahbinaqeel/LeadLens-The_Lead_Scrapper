# LeadLens

Finds local businesses on Google Maps, checks their websites, and drafts outreach based on what was measured.
Final year project, BS Artificial Intelligence, SZABIST University Karachi.

## Start

First get the files: on GitHub choose **Code**, then **Download ZIP**, and extract it.

1. Double-click **install.cmd** once on each PC. It needs Windows and the internet, and can take ten minutes or more.
2. Double-click **start.cmd** whenever you want to use LeadLens. The browser opens http://127.0.0.1:8420 when it is ready.
   The first visit asks you to create the administrator account.

What install.cmd adds, skipping anything already there:

- Python 3.11, Node.js LTS and Google Chrome, through winget. It asks before installing these.
- The Python packages in `backend/requirements.txt`, into `%LOCALAPPDATA%\LeadLens\venv`.
- The Playwright package that `maps_scraper.js` needs.
- The built web pages, if `web/dist` is missing.
- `backend/.env`, copied from the example. An existing one is never changed.

Good to know:

- Keep the start.cmd window open while you work. Close it to stop LeadLens.
- If something breaks, run install.cmd again. It repairs what is missing and does not touch your leads.
- After changing anything in `web/src`, delete `web/dist` and run start.cmd to rebuild the pages.

Optional: open `backend/.env` and add a Groq key (AI suggestions) and a PageSpeed key (speed measurements), then restart.

## How it fits together

| Part | Where | Notes |
|---|---|---|
| Web app | `web/` | React, TypeScript, Vite. The built version is in `web/dist` and is served by the API |
| Landing page | `web/src/story/` | The 3D scroll story, made with three.js. `models.ts` holds the models and `world.ts` holds the steps (`KEYS`) |
| API and worker | `backend/app/` | FastAPI and SQLAlchemy, in the package layout of SDS 2.5 |
| Discovery | `maps_scraper.js` | Unchanged. Started by `adapters/maps_discovery.py`, which reads its `@@ROW` output |
| Data | `backend/data/` | SQLite file. Back up this folder to keep your leads |

Pipeline: discover, normalize and remove duplicates, detect website, extract signals, run checks, AI interpretation,
classify, report, draft.

## Differences from the SDS

| SDS | Here | Why |
|---|---|---|
| PostgreSQL | SQLite by default. `DATABASE_URL` switches to PostgreSQL (not tested yet) | Nothing to install |
| Redis and RQ | The database is the job queue, with a worker inside the API process | Nothing to install, and jobs survive a restart |
| Business-data API (TBD-003) | `maps_scraper.js` | The supplied script |
| LLM (TBD-004) | Groq, `openai/gpt-oss-120b` | Team decision. To change it, edit `adapters/llm_client.py` |
| Local Lighthouse fallback | Speed is "Not measured" without a PageSpeed key | Avoids a heavy dependency |
| CHK-01 to CHK-10 | Also CHK-11 to CHK-14 | The SDS names Content and Design ratings but gives them no checks |
| LEAD table | Also stores latitude and longitude | For the lead chart |
| Outreach needs a VALIDATED report | Also uses reports with measured checks only | Drafts still work without an AI key. AI text never enters a draft |

## Security

- Listens on 127.0.0.1 only, so other devices cannot reach it.
- Passwords use Argon2. Sessions are HttpOnly cookies, stored hashed. Five wrong passwords lock an account for 15 minutes.
- Website addresses from listings are untrusted: private network addresses are refused on every connection and redirect.
- The scraper runs without a shell, with validated input, and never receives API keys.
- robots.txt is followed. Logins and verification pages are not bypassed.
- Exports neutralise spreadsheet formulas.

Before hosting it online: use HTTPS, set `COOKIE_SECURE=true` and `ALLOWED_HOSTS`, and create the administrator account first.

## Develop

```
cd web && npm install && npm run build      # rebuild the web app
npm run dev                                 # or live reload on http://127.0.0.1:5183
%LOCALAPPDATA%\LeadLens\venv\Scripts\python -m pytest backend/tests
```

Tests use a stand-in scraper and local test sites. They never contact Google. On a USB drive, `npm install` is very
slow, so copy the project to an internal disk first.

## Know before you use it

Automated access to Google Maps is against Google's terms of service. Keep searches small and for study.
