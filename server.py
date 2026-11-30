from flask import Flask, jsonify, request, send_from_directory
import re
import sqlite3
from datetime import datetime
from pathlib import Path

app = Flask(__name__)
BASE = Path(__file__).resolve().parent
DB = BASE / "bookings.db"
ROOMS = [
    {"id": "a2", "name": "Αίθουσα Α2", "floor": "1ος όροφος", "capacity": 4},
    {"id": "b1", "name": "Αίθουσα Β1", "floor": "2ος όροφος", "capacity": 8},
    {"id": "a3", "name": "Αίθουσα Α3", "floor": "1ος όροφος", "capacity": 4},
]
ALLOWED = {"index.html", "kratisi.html", "style.css", "app.js", "library-study.png", "study-room.png"}


def database():
    conn = sqlite3.connect(DB, timeout=10)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with database() as conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            room TEXT NOT NULL,
            date TEXT NOT NULL,
            time TEXT NOT NULL,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            end_time TEXT
        )""")
        cols = {row[1] for row in conn.execute("PRAGMA table_info(bookings)")}
        if "end_time" not in cols:
            conn.execute("ALTER TABLE bookings ADD COLUMN end_time TEXT")


def valid_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%d")
        return True
    except ValueError:
        return False


def valid_time(value):
    if not isinstance(value, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value):
        return False
    try:
        datetime.strptime(value, "%H:%M")
        return True
    except ValueError:
        return False


def overlap(conn, room, date, start, end):
    # Legacy rows without end_time represent the booked start minute only.
    row = conn.execute("""SELECT 1 FROM bookings
        WHERE room = ? AND date = ? AND time < ?
          AND COALESCE(end_time, time) >= ? LIMIT 1""", (room, date, end, start)).fetchone()
    # Check rows with actual intervals, using exclusive end bound.
    normal = conn.execute("""SELECT 1 FROM bookings
        WHERE room = ? AND date = ? AND end_time IS NOT NULL
          AND time < ? AND end_time > ? LIMIT 1""", (room, date, end, start)).fetchone()
    # Existing legacy bookings block requests that include their exact minute.
    legacy = conn.execute("""SELECT 1 FROM bookings
        WHERE room = ? AND date = ? AND end_time IS NULL
          AND time >= ? AND time < ? LIMIT 1""", (room, date, start, end)).fetchone()
    return bool(normal or legacy)


@app.get("/")
def home():
    return send_from_directory(BASE, "index.html")


@app.get("/<path:filename>")
def files(filename):
    if filename not in ALLOWED:
        return jsonify(error="Το αρχείο δεν βρέθηκε."), 404
    return send_from_directory(BASE, filename)


@app.get("/api/rooms")
def get_rooms():
    date = request.args.get("date", "")
    start = request.args.get("time", "")
    end = request.args.get("end", "") or start
    if not valid_date(date) or not valid_time(start) or not valid_time(end):
        return jsonify(error="Μη έγκυρη ημερομηνία ή ώρα."), 400
    if end < start:
        return jsonify(error="Η ώρα λήξης πρέπει να είναι μετά την έναρξη."), 400
    with database() as conn:
        if end == start:
            occupied = {r["room"] for r in conn.execute(
                """SELECT room FROM bookings WHERE date = ? AND time <= ?
                   AND (end_time > ? OR (end_time IS NULL AND time = ?))""",
                (date, start, start, start))}
            return jsonify([{**r, "free": r["id"] not in occupied} for r in ROOMS])
        return jsonify([{**r, "free": not overlap(conn, r["id"], date, start, end)} for r in ROOMS])


@app.get("/api/bookings")
def get_bookings():
    with database() as conn:
        rows = conn.execute("SELECT id, room, date, time, end_time, name FROM bookings ORDER BY id").fetchall()
    return jsonify([dict(r) for r in rows])


@app.post("/api/bookings")
def create_booking():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="Απαιτούνται δεδομένα JSON."), 400
    room, date, start = data.get("room"), data.get("date"), data.get("time")
    end = data.get("end")
    name, email = data.get("name"), data.get("email")
    if room not in {r["id"] for r in ROOMS}:
        return jsonify(error="Μη έγκυρη αίθουσα."), 400
    if not valid_date(date) or not valid_time(start) or (end is not None and (not valid_time(end) or end <= start)):
        return jsonify(error="Μη έγκυρη ημερομηνία ή χρονικό διάστημα."), 400
    if not isinstance(name, str) or not name.strip():
        return jsonify(error="Το ονοματεπώνυμο είναι υποχρεωτικό."), 400
    if not isinstance(email, str) or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return jsonify(error="Μη έγκυρο email."), 400
    effective_end = end or start
    try:
        with database() as conn:
            conn.execute("BEGIN IMMEDIATE")
            if effective_end != start:
                taken = overlap(conn, room, date, start, effective_end)
            else:
                taken = conn.execute("""SELECT 1 FROM bookings WHERE room = ? AND date = ?
                    AND time <= ? AND (end_time > ? OR (end_time IS NULL AND time = ?)) LIMIT 1""",
                    (room, date, start, start, start)).fetchone() is not None
            if taken:
                return jsonify(error="Η αίθουσα είναι ήδη κρατημένη."), 409
            cursor = conn.execute("""INSERT INTO bookings(room, date, time, end_time, name, email)
                VALUES (?, ?, ?, ?, ?, ?)""", (room, date, start, end, name.strip(), email))
            booking_id = cursor.lastrowid
    except sqlite3.IntegrityError:
        return jsonify(error="Η κράτηση δεν αποθηκεύτηκε."), 409
    return jsonify(message="Η κράτηση ολοκληρώθηκε.", booking_id=booking_id), 201


init_db()
if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)
