import argparse
import base64
import binascii
from contextlib import contextmanager
import getpass
import hashlib
import hmac
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import mimetypes
from pathlib import Path
import re
import secrets
import sqlite3
import time
from urllib.parse import urlsplit
from unicodedata import normalize

from seed import seed, upgrade_demo_recipes


ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
KINDS = {"recipe", "book", "blog"}
SESSION_SECONDS = 12 * 60 * 60
PHOTO_BYTES = 5 * 1024 * 1024
ENTRY_PATH = re.compile(r"/api/(public|owner)/entries/([a-z0-9-]+)(?:/(publish|private))?")
PHOTO_PATH = re.compile(r"/media/([a-z0-9-]+)")
PAGE_PATH = re.compile(r"/(?:recipes|reviews|journal)(?:/[a-z0-9-]+)?")
STUDIO_PATH = "/owner-studio"


class APIError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


@contextmanager
def connect(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    try:
        db.execute("PRAGMA foreign_keys = ON")
        with db:
            yield db
    finally:
        db.close()


def password_digest(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 * 1024**2)


def token_hash(token):
    return hashlib.sha256(token.encode()).digest()


def string(data, key, limit, required=False):
    value = data.get(key, "")
    if not isinstance(value, str) or len(value) > limit:
        raise APIError(400, f"Enter a valid {key} (up to {limit:,} characters).")
    value = value.strip()
    if required and not value:
        raise APIError(400, f"Enter a {key}.")
    return value


def number(data, key, maximum):
    value = data.get(key)
    if value is None:
        return None
    if type(value) is not int or not 1 <= value <= maximum:
        raise APIError(400, f"{key.capitalize()} must be a whole number from 1 to {maximum}.")
    return value


def series_name(db, name):
    name = " ".join(name.split())
    key = normalize("NFKC", name).casefold()
    db.execute("INSERT OR IGNORE INTO book_series VALUES (?, ?)", (key, name))
    return db.execute("SELECT name FROM book_series WHERE name_key = ?", (key,)).fetchone()["name"]


def save_recipe_details(db, data, entry_id):
    servings = number(data, "servings", 1000)
    ingredients = data.get("ingredient_items", [])
    if not isinstance(ingredients, list) or len(ingredients) > 100:
        raise APIError(400, "A recipe can have up to 100 ingredients.")
    clean = []
    for item in ingredients:
        if not isinstance(item, dict):
            raise APIError(400, "Enter a valid ingredient.")
        name = " ".join(string(item, "name", 160, required=True).split())
        amount = item.get("amount")
        if amount is not None and (type(amount) not in (int, float) or not 0 < amount <= 1_000_000 or not math.isfinite(amount)):
            raise APIError(400, f"Enter a positive amount for {name}.")
        clean.append({
            "name": name, "amount": amount,
            "category": string(item, "category", 80) or "Other",
            "unit": string(item, "unit", 40), "note": string(item, "note", 160),
        })
    requirements = list(dict.fromkeys(
        " ".join(line.split()) for line in string(data, "requirements", 4000).splitlines() if line.strip()
    ))
    db.execute("""INSERT INTO recipe_details VALUES (?, ?, ?, ?)
                  ON CONFLICT(entry_id) DO UPDATE SET servings=excluded.servings,
                  ingredients_json=excluded.ingredients_json, requirements_json=excluded.requirements_json""",
               (entry_id, servings, json.dumps(clean), json.dumps(requirements)))


def image_type(data):
    if data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n") and data.endswith(b"IEND\xaeB`\x82"):
        return "image/png"
    if len(data) >= 16 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        if int.from_bytes(data[4:8], "little") + 8 == len(data):
            return "image/webp"
    raise APIError(400, "Upload a JPEG, PNG, or WebP photo.")


def entry_payload(db, row):
    entry = dict(row)
    entry["photos"] = [
        {"id": photo["id"], "alt": photo["alt_text"], "url": f"/media/{photo['id']}"}
        for photo in db.execute("SELECT id, alt_text FROM photos WHERE entry_id = ? ORDER BY position", (row["id"],))
    ]
    for kind, field in (("ingredient", "ingredients"), ("step", "steps")):
        entry[field] = [
            line["text"] for line in db.execute(
                "SELECT text FROM recipe_lines WHERE entry_id = ? AND kind = ? ORDER BY position", (row["id"], kind))
        ]
    if row["kind"] == "recipe":
        details = db.execute("SELECT * FROM recipe_details WHERE entry_id = ?", (row["id"],)).fetchone()
        entry["servings"] = details["servings"] if details else None
        entry["ingredient_items"] = json.loads(details["ingredients_json"]) if details else [
            {"name": line, "amount": None, "unit": "", "category": "Other", "note": ""}
            for line in entry["ingredients"]
        ]
        entry["requirements"] = json.loads(details["requirements_json"]) if details else []
    return entry


def save_entry(db, data, existing):
    kind = existing["kind"] if existing else data.get("kind")
    if not isinstance(kind, str) or kind not in KINDS:
        raise APIError(400, "Choose an entry type.")
    entry_id = existing["id"] if existing else secrets.token_hex(12)
    title = string(data, "title", 160, required=True)
    content = string(data, "content", 30000)
    category = string(data, "category", 80) or None if kind != "blog" else None
    author = string(data, "author", 160) or None if kind == "book" else None
    series = string(data, "series", 160) or None if kind == "book" else None
    if series:
        series = series_name(db, series)
    stars = number(data, "stars", 5) if kind == "book" else None
    minutes = number(data, "minutes", 14400) if kind == "recipe" else None
    db.execute(
        """INSERT INTO entries (id, kind, title, content, category, minutes, author, series, stars)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title=excluded.title, content=excluded.content,
             category=excluded.category, minutes=excluded.minutes, author=excluded.author,
             series=excluded.series, stars=excluded.stars, updated_at=CURRENT_TIMESTAMP""",
        (entry_id, kind, title, content, category, minutes, author, series, stars),
    )
    if kind == "recipe":
        structured = "ingredient_items" in data
        if structured:
            save_recipe_details(db, data, entry_id)
        db.execute("DELETE FROM recipe_lines WHERE entry_id = ? AND kind = 'step'", (entry_id,))
        if structured or "ingredients" in data:
            db.execute("DELETE FROM recipe_lines WHERE entry_id = ? AND kind = 'ingredient'", (entry_id,))
        fields = [("step", "steps")]
        if not structured and "ingredients" in data:
            fields.append(("ingredient", "ingredients"))
        for line_kind, field in fields:
            lines = string(data, field, 16000).splitlines()
            db.executemany("INSERT INTO recipe_lines VALUES (?, ?, ?, ?)", [
                (entry_id, line_kind, position, line.strip())
                for position, line in enumerate(lines) if line.strip()
            ])

    photos = data.get("photos", [])
    if not isinstance(photos, list) or len(photos) > (1 if kind == "book" else 6):
        raise APIError(400, "Choose up to one cover for a review or six photos for an entry.")
    existing_photos = {row["id"]: row for row in db.execute(
        "SELECT id, position FROM photos WHERE entry_id = ?", (entry_id,))}
    db.execute("UPDATE photos SET position = position + 10 WHERE entry_id = ?", (entry_id,))
    retained = set()
    for position, photo in enumerate(photos):
        if not isinstance(photo, dict):
            raise APIError(400, "Invalid photo.")
        alt = string(photo, "alt", 300)
        if "id" in photo:
            photo_id = string(photo, "id", 100, required=True)
            if photo_id not in existing_photos or photo_id in retained:
                raise APIError(400, "This photo is unavailable.")
            retained.add(photo_id)
            db.execute("UPDATE photos SET alt_text=?, position=? WHERE id=?", (alt, position, photo_id))
        else:
            encoded = string(photo, "data", 4 * ((PHOTO_BYTES + 2) // 3), required=True)
            try:
                image = base64.b64decode(encoded, validate=True)
            except binascii.Error:
                raise APIError(400, "The photo could not be read.") from None
            if len(image) > PHOTO_BYTES:
                raise APIError(400, "Each photo must be 5 MB or smaller.")
            mime = image_type(image)
            photo_id = secrets.token_hex(16)
            db.execute("INSERT INTO photos VALUES (?, ?, ?, ?, ?)", (photo_id, entry_id, photo_id, alt, position))
            db.execute("INSERT INTO photo_files VALUES (?, ?, ?)", (photo_id, mime, image))
    db.executemany("DELETE FROM photos WHERE id = ?", [(photo_id,) for photo_id in existing_photos.keys() - retained])
    row = db.execute("SELECT * FROM entries WHERE id = ?", (entry_id,)).fetchone()
    if row["published_at"]:
        check_publishable(db, row)
    return entry_payload(db, row)


def check_publishable(db, row):
    entry = entry_payload(db, row)
    required = {
        "recipe": (("category", "a category"), ("minutes", "a cooking time"),
                   ("servings", "the number of servings"), ("ingredient_items", "ingredients"), ("steps", "steps")),
        "book": (("author", "an author"), ("stars", "a star rating"),
                 ("category", "a category"), ("content", "a review")),
        "blog": (("content", "post content"),),
    }
    missing = [label for key, label in required[row["kind"]] if not entry[key]]
    if missing:
        raise APIError(400, "Add " + ", ".join(missing) + " before publishing.")


class ShelfHandler(BaseHTTPRequestHandler):
    timeout = 20

    def do_GET(self):
        self.handle_request("GET")

    def do_POST(self):
        self.handle_request("POST")

    def do_PUT(self):
        self.handle_request("PUT")

    def do_DELETE(self):
        self.handle_request("DELETE")

    def handle_request(self, method):
        try:
            if self.headers.get("Host") != self.server.authority:
                raise APIError(403, "Use the address shown when the app started.")
            if method != "GET" and self.headers.get("Origin") != self.server.origin:
                raise APIError(403, "This request must come from Sunset Shelf.")
            with connect(self.server.db_path) as db:
                if method == "GET":
                    db.execute("BEGIN")
                response = self.route(db, method, urlsplit(self.path).path)
            self.reply(*response)
        except APIError as error:
            self.reply({"error": error.message}, error.status)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except sqlite3.Error:
            self.log_error("Database operation failed.")
            self.reply({"error": "The data could not be saved or loaded. Try again."}, 500)

    def reply(self, body, status=200, mime="application/json", headers=None):
        payload = json.dumps(body).encode() if mime == "application/json" else body
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; img-src 'self' blob: data:; object-src 'none'; "
                         "connect-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(payload)

    def session(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", "")).get("shelf_session")
        except CookieError:
            return None
        return token_hash(cookie.value) if cookie else None

    def signed_in(self, db):
        token = self.session()
        return bool(token and db.execute(
            "SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?", (token, int(time.time()))
        ).fetchone())

    def read_json(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise APIError(400, "Invalid request length.") from None
        if size <= 0 or size > 42 * 1024**2:
            raise APIError(413, "This request is too large.")
        if self.headers.get_content_type() != "application/json":
            raise APIError(415, "Send JSON for this request.")
        try:
            data = json.loads(self.rfile.read(size))
            if isinstance(data, dict):
                return data
        except (UnicodeError, ValueError, RecursionError):
            pass
        raise APIError(400, "Invalid request data.")

    def login(self, db):
        data = self.read_json()
        password = data.get("password")
        if not isinstance(password, str) or not 1 <= len(password) <= 256:
            raise APIError(400, "Enter the owner password.")
        db.execute("BEGIN IMMEDIATE")
        owner = db.execute("SELECT salt, digest FROM owner WHERE id = 1").fetchone()
        if not owner:
            raise APIError(503, "Set an owner password with python server.py set-password.")
        now = int(time.time())
        attempt = db.execute("SELECT count, window_start FROM login_attempts WHERE id = 1").fetchone()
        count, start = tuple(attempt) if attempt and now - attempt["window_start"] < 300 else (0, now)
        if count >= 8:
            raise APIError(429, "Too many attempts. Try again in a few minutes.")
        if not hmac.compare_digest(password_digest(password, owner["salt"]), owner["digest"]):
            db.execute("INSERT OR REPLACE INTO login_attempts VALUES (1, ?, ?)", (count + 1, start))
            return {"error": "That password didn’t match."}, 401
        token = secrets.token_urlsafe(32)
        db.execute("DELETE FROM login_attempts")
        db.execute("DELETE FROM sessions WHERE expires_at <= ? OR token_hash = ?", (now, self.session()))
        db.execute("INSERT INTO sessions VALUES (?, ?)", (token_hash(token), now + SESSION_SECONDS))
        return {"signedIn": True}, 200, "application/json", self.session_cookie(token, SESSION_SECONDS)

    def session_cookie(self, token, age):
        return {"Set-Cookie": f"shelf_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}"}

    def route(self, db, method, path):
        if path == "/api/session" and method == "GET":
            return {"signedIn": self.signed_in(db), "configured": bool(db.execute("SELECT 1 FROM owner").fetchone())},
        if path == "/api/session" and method == "POST":
            return self.login(db)
        if path == "/api/session" and method == "DELETE":
            db.execute("DELETE FROM sessions WHERE token_hash = ?", (self.session(),))
            return {"signedIn": False}, 200, "application/json", self.session_cookie("", 0)

        if path.startswith("/api/owner/"):
            if method != "GET":
                db.execute("BEGIN IMMEDIATE")
            if not self.signed_in(db):
                raise APIError(401, "Sign in to open the studio.")
        if path == "/api/owner/series":
            if method == "GET":
                return [row["name"] for row in db.execute("SELECT name FROM book_series ORDER BY name COLLATE NOCASE")],
            if method == "POST":
                name = string(self.read_json(), "name", 160, required=True)
                return {"name": series_name(db, name)}, 201
        if path in ("/api/public/entries", "/api/owner/entries"):
            public = path == "/api/public/entries"
            if method == "GET":
                query = ("SELECT * FROM public_entries ORDER BY published_at DESC, id" if public else
                         "SELECT * FROM entries ORDER BY updated_at DESC, id")
                return [entry_payload(db, row) for row in db.execute(query)],
            if method == "POST" and not public:
                return save_entry(db, self.read_json(), None), 201

        match = ENTRY_PATH.fullmatch(path)
        if match:
            scope, entry_id, action = match.groups()
            owner = scope == "owner"
            row = db.execute(
                "SELECT * FROM entries WHERE id = ?" if owner else "SELECT * FROM public_entries WHERE id = ?",
                (entry_id,),
            ).fetchone()
            if row:
                if method == "GET" and not action:
                    return entry_payload(db, row),
                if owner and method == "PUT" and not action:
                    return save_entry(db, self.read_json(), row),
                if owner and method == "DELETE" and not action:
                    db.execute("DELETE FROM entries WHERE id = ?", (entry_id,))
                    return {"deleted": True},
                if owner and method == "POST" and action:
                    published = action == "publish"
                    if published:
                        check_publishable(db, row)
                    db.execute(
                        """UPDATE entries SET published_at = CASE WHEN ? THEN
                           COALESCE(published_at, CURRENT_TIMESTAMP) ELSE NULL END,
                           updated_at = CURRENT_TIMESTAMP WHERE id = ?""", (published, entry_id))
                    return entry_payload(db, db.execute("SELECT * FROM entries WHERE id = ?", (entry_id,)).fetchone()),

        if method == "GET":
            match = PHOTO_PATH.fullmatch(path)
            if match:
                table = "photos" if self.signed_in(db) else "public_photos"
                photo = db.execute(
                    f"SELECT mime_type, data FROM photo_files JOIN {table} ON {table}.id = photo_id WHERE photo_id = ?",
                    (match[1],),
                ).fetchone()
                if photo:
                    return photo["data"], 200, photo["mime_type"]
            if path == "/" or PAGE_PATH.fullmatch(path):
                return (WEB / "index.html").read_bytes(), 200, "text/html; charset=utf-8"
            if path == STUDIO_PATH:
                return (WEB / "index.html").read_bytes(), 200, "text/html; charset=utf-8", {"X-Robots-Tag": "noindex"}
            if path in ("/app.js", "/filters.js", "/recipes.js", "/style.css", "/assets/hero.jpg",
                        "/vendor/components.js", "/vendor/components.css"):
                file = WEB / path[1:]
                if file.is_file():
                    return file.read_bytes(), 200, mimetypes.guess_type(file)[0]
        raise APIError(404, "This page or entry is unavailable.")


def main():
    parser = argparse.ArgumentParser(description="Run Sunset Shelf locally.")
    parser.add_argument("command", nargs="?", default="serve", choices=["serve", "set-password"])
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "shelf.sqlite3")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--demo", action="store_true", help="Add example entries when initializing a new database.")
    args = parser.parse_args()
    args.db.parent.mkdir(parents=True, exist_ok=True)
    with connect(args.db) as db:
        db.executescript((ROOT / "db" / "schema.sql").read_text(encoding="utf-8"))
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM settings WHERE key='initialized'").fetchone():
            if args.demo:
                seed(db)
            db.execute("INSERT INTO settings VALUES ('initialized', '1')")
        if not db.execute("SELECT 1 FROM settings WHERE key='recipe-details-v1'").fetchone():
            upgrade_demo_recipes(db)
            for row in db.execute("SELECT DISTINCT series FROM entries WHERE kind='book' AND trim(series) <> ''").fetchall():
                canonical = series_name(db, row["series"])
                db.execute("UPDATE entries SET series=? WHERE kind='book' AND series=?", (canonical, row["series"]))
            db.execute("INSERT INTO settings VALUES ('recipe-details-v1', '1')")
    if args.command == "set-password":
        password = getpass.getpass("Owner password (12–256 characters): ")
        if not 12 <= len(password) <= 256 or password != getpass.getpass("Confirm password: "):
            parser.exit(1, "The passwords must match and contain 12–256 characters.\n")
        salt = secrets.token_bytes(16)
        with connect(args.db) as db:
            db.execute("INSERT OR REPLACE INTO owner VALUES (1, ?, ?)", (salt, password_digest(password, salt)))
            db.execute("DELETE FROM sessions")
            db.execute("DELETE FROM login_attempts")
        print("Owner password saved.")
        return
    with ThreadingHTTPServer(("127.0.0.1", args.port), ShelfHandler) as server:
        server.db_path = args.db
        server.authority = f"127.0.0.1:{server.server_port}"
        server.origin = f"http://{server.authority}"
        print(f"Sunset Shelf is running at {server.origin}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
