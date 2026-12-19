import hashlib
import hmac
import os

from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory, session
import psycopg2
from psycopg2.extras import RealDictCursor

load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("SECRET_KEY", "student-project-secret-key")

GUEST_BOOK_LIMIT = 12
GUEST_DETAIL_LIMIT = 3
ALLOWED_FILES = {"index.html", "login.html", "signup.html", "logout.html", "style.css", "script.js"}
ALLOWED_IMAGES = {
    "fiction.jpg",
    "mystery.jpg",
    "scifi.jpg",
    "science.jpg",
    "history.jpg",
    "biography.jpg",
    "design.jpg",
    "philosophy.jpg",
}


ALLOWED_ORIGINS = {
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "http://127.0.0.1:5000",
    "http://localhost:5000",
    "https://leafstoreweb.netlify.app",
}


@app.before_request
def handle_preflight():
    if request.method == "OPTIONS":
        return ("", 204)


@app.after_request
def add_cors_headers(response):
    origin = request.headers.get("Origin")
    if origin in ALLOWED_ORIGINS:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Vary"] = "Origin"
    return response


def get_db():
    url = os.getenv("DATABASE_URL", "").strip()
    if not url or "YOUR_PASSWORD" in url:
        raise RuntimeError("Please put your Supabase DATABASE_URL inside the .env file.")
    return psycopg2.connect(url, cursor_factory=RealDictCursor)


def hash_password(password):
    salt = os.urandom(16).hex()
    hashed = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 100000).hex()
    return salt, hashed


def check_password(password, salt, stored_hash):
    attempt = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 100000).hex()
    return hmac.compare_digest(attempt, stored_hash)


@app.route("/")
def home():
    return send_from_directory(".", "index.html")


@app.route("/<filename>")
def serve_file(filename):
    if filename in ALLOWED_FILES:
        return send_from_directory(".", filename)
    return jsonify({"error": "Not found"}), 404


@app.route("/images/<filename>")
def serve_image(filename):
    if filename in ALLOWED_IMAGES:
        return send_from_directory("images", filename)
    return jsonify({"error": "Not found"}), 404


@app.route("/api/me")
def me():
    if "user_id" in session:
        user = {"id": session["user_id"], "name": session["user_name"], "email": session["user_email"]}
        return jsonify({"user": user, "guest_viewed_count": 0})
    viewed = session.get("guest_viewed", [])
    return jsonify({"user": None, "guest_viewed_count": len(viewed)})


@app.route("/api/signup", methods=["POST"])
def signup():
    data = request.get_json() or {}
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if len(name) < 2 or "@" not in email or len(password) < 6:
        return jsonify({"error": "Please enter a valid name, email, and 6+ character password."}), 400

    salt, password_hash = hash_password(password)

    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("SELECT id FROM users WHERE email = %s", (email,))
        if cur.fetchone():
            conn.close()
            return jsonify({"error": "Email already registered. Please log in."}), 400

        cur.execute(
            "INSERT INTO users (name, email, salt, password_hash) VALUES (%s, %s, %s, %s) RETURNING id",
            (name, email, salt, password_hash),
        )
        user_id = cur.fetchone()["id"]
        conn.commit()
        conn.close()

        session.clear()
        session["user_id"] = user_id
        session["user_name"] = name
        session["user_email"] = email
        return jsonify({"message": "Account created!"}), 201
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/login", methods=["POST"])
def login():
    data = request.get_json() or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("SELECT * FROM users WHERE email = %s", (email,))
        user = cur.fetchone()
        conn.close()

        if not user or not check_password(password, user["salt"], user["password_hash"]):
            return jsonify({"error": "Wrong email or password."}), 401

        session.clear()
        session["user_id"] = user["id"]
        session["user_name"] = user["name"]
        session["user_email"] = user["email"]
        return jsonify({"message": "Logged in!"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/logout", methods=["POST"])
def logout():
    session.clear()
    return jsonify({"message": "Logged out!"})


@app.route("/api/genres")
def get_genres():
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("SELECT DISTINCT genre FROM books ORDER BY genre")
        genres = [row["genre"] for row in cur.fetchall()]
        conn.close()
        return jsonify({"genres": genres})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/books")
def get_books():
    is_logged_in = "user_id" in session
    search = (request.args.get("search") or "").strip()
    genre = (request.args.get("genre") or "All").strip()
    try:
        page = max(1, int(request.args.get("page", 1)))
    except ValueError:
        page = 1
    per_page = 24

    if not is_logged_in and page > 1:
        return jsonify({"error": "Please log in to view more than 12 books."}), 403

    try:
        conn = get_db()
        cur = conn.cursor()

        where = []
        params = []
        if search:
            where.append("(title ILIKE %s OR author ILIKE %s)")
            params.extend([f"%{search}%", f"%{search}%"])
        if genre != "All":
            where.append("genre = %s")
            params.append(genre)

        where_sql = ("WHERE " + " AND ".join(where)) if where else ""

        cur.execute(f"SELECT COUNT(*) AS count FROM books {where_sql}", params)
        total = cur.fetchone()["count"]

        limit = per_page if is_logged_in else GUEST_BOOK_LIMIT
        offset = (page - 1) * per_page if is_logged_in else 0

        cur.execute(
            f"SELECT * FROM books {where_sql} ORDER BY id ASC LIMIT %s OFFSET %s",
            params + [limit, offset],
        )
        books = cur.fetchall()
        conn.close()

        for b in books:
            b["price"] = float(b["price"])
            b["rating"] = float(b["rating"])

        return jsonify({
            "books": books,
            "total_books": total,
            "page": page,
            "has_more": is_logged_in and (offset + len(books) < total),
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/books/<int:book_id>")
def get_single_book(book_id):
    is_logged_in = "user_id" in session
    if not is_logged_in:
        viewed = session.get("guest_viewed", [])
        if book_id not in viewed and len(viewed) >= GUEST_DETAIL_LIMIT:
            return jsonify({"error": f"Guest limit reached ({GUEST_DETAIL_LIMIT} previews). Please log in!"}), 403

    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("SELECT * FROM books WHERE id = %s", (book_id,))
        book = cur.fetchone()
        conn.close()

        if not book:
            return jsonify({"error": "Book not found."}), 404

        if not is_logged_in:
            viewed = session.get("guest_viewed", [])
            if book_id not in viewed:
                viewed.append(book_id)
                session["guest_viewed"] = viewed

        book["price"] = float(book["price"])
        book["rating"] = float(book["rating"])
        return jsonify({
            "book": book,
            "guest_viewed_count": len(session.get("guest_viewed", [])),
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/checkout", methods=["POST"])
def checkout():
    if "user_id" not in session:
        return jsonify({"error": "Please log in first to buy books."}), 401

    data = request.get_json() or {}
    items = data.get("items") or []
    customer_name = (data.get("customer_name") or "").strip()
    address = (data.get("address") or "").strip()
    payment_method = data.get("payment_method") or ""

    if not items or not customer_name or not address:
        return jsonify({"error": "Please fill in your name, address, and cart items."}), 400
    if payment_method not in ("Cash", "Card", "Online Payment"):
        return jsonify({"error": "Invalid payment method."}), 400

    conn = None
    try:
        conn = get_db()
        cur = conn.cursor()
        total = 0
        summary_parts = []

        for item in items:
            book_id = int(item["id"])
            qty = int(item["quantity"])
            if qty <= 0:
                conn.rollback()
                return jsonify({"error": "Invalid quantity."}), 400

            cur.execute(
                """
                UPDATE books
                SET stock = stock - %s
                WHERE id = %s AND stock >= %s
                RETURNING title, price
                """,
                (qty, book_id, qty),
            )
            updated = cur.fetchone()
            if not updated:
                conn.rollback()
                return jsonify({"error": "One of the books is Sold Out or does not have enough stock."}), 409

            total += float(updated["price"]) * qty
            summary_parts.append(f"{updated['title']} x{qty}")

        cur.execute(
            """
            INSERT INTO orders (user_id, customer_name, address, payment_method, total_amount, items_summary)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (session["user_id"], customer_name, address, payment_method, total, ", ".join(summary_parts)),
        )
        order_id = cur.fetchone()["id"]
        conn.commit()
        return jsonify({"message": "Purchase successful!", "order_id": order_id, "total_amount": total}), 201
    except Exception as e:
        if conn:
            conn.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        if conn:
            conn.close()


if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    print(f"Pageleaf Bookstore running at http://127.0.0.1:{port}")
    app.run(host="0.0.0.0", port=port, debug=False)
