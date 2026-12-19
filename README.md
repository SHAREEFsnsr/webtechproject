# Pageleaf Bookstore

A responsive online bookstore built with **HTML, CSS, JavaScript (DOM Manipulation)**, **Python (Flask)**, and **Supabase PostgreSQL**.

## Files
- `index.html`, `login.html`, `signup.html`, `logout.html` — Website pages
- `style.css` — Responsive stylesheet (mobile, tablet, desktop)
- `script.js` — JavaScript DOM manipulation, pop-ups, cart, checkout & live updates
- `app.py` — Single Python Flask backend (auth with salting & hashing, guest limits, Supabase API, auto stock updates)
- `database.sql` — Supabase PostgreSQL tables (`users`, `books`, `orders`) and 150 books
- `images/` — 8 custom book cover illustrations (one per genre)

## How to Run
1. Make sure `database.sql` has been run in Supabase SQL Editor and `.env` contains your `DATABASE_URL`.
2. Start the backend server:
   ```bash
   python app.py
   ```
3. Open **http://127.0.0.1:5000** (or open `index.html` with VS Code Live Server on `:5500` while `python app.py` is running).
