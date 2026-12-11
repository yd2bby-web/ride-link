from __future__ import annotations

import os
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Generator

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, UploadFile, File, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BASE_DIR / ".env")
from database import USE_POSTGRES, connect as open_database, postgres_schema_sql

DB_PATH = Path(os.getenv("RIDE_LINK_DATABASE", str(BASE_DIR / "data" / "ride_link.db")))
ADMIN_KEY = os.getenv("RIDE_LINK_ADMIN_KEY", "")
# CORS untuk development LAN: PC/Lenovo dan HP boleh mengakses Vite dari port 5173.
# Nilai dari backend/.env tetap dihormati dan digabung dengan origin lokal standar.
_CONFIGURED_CORS_ORIGINS = [
    x.strip()
    for x in os.getenv("RIDE_LINK_CORS_ORIGINS", "").split(",")
    if x.strip()
]
CORS_ORIGINS = list(dict.fromkeys([
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://192.168.18.15:5173",
    *_CONFIGURED_CORS_ORIGINS,
])
)
# Izinkan alamat IPv4 private LAN dan Tailscale pada port Vite, sehingga
# perubahan IP lokal tidak langsung memutus akses HP saat development.
CORS_ORIGIN_REGEX = (
    r"^https?://(?:localhost|127\.0\.0\.1|"
    r"192\.168\.\d{1,3}\.\d{1,3}|"
    r"10\.\d{1,3}\.\d{1,3}\.\d{1,3}|"
    r"172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|"
    r"100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})"
    r":5173$"
)

app = FastAPI(title="RIDE LINK API", version="0.2.0", description="Backend Sprint 2 - touring theme and member entry")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Admin-Key", "Authorization"],
)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


OFFICER_ROLES = {"road_captain", "sweeper", "marshal", "officer"}

def allocate_member_number(db: sqlite3.Connection, group_id: int, role: str, exclude_id: int | None = None) -> str:
    prefix, start, end = ("OF", 1, 14) if role in OFFICER_ROLES else ("ME", 15, 50)
    query = "SELECT member_number FROM group_members WHERE group_id = ? AND member_number IS NOT NULL"
    params: list[object] = [group_id]
    if exclude_id is not None:
        query += " AND id != ?"
        params.append(exclude_id)
    used = {row["member_number"] for row in db.execute(query, params).fetchall()}
    for number in range(start, end + 1):
        candidate = f"{prefix}{number:02d}"
        if candidate not in used:
            return candidate
    label = "Officer OF01-OF14" if prefix == "OF" else "Member ME15-ME50"
    raise HTTPException(status_code=409, detail=f"Kuota ID {label} pada grup ini sudah penuh.")


def ensure_member_id_schema(db: sqlite3.Connection) -> None:
    if USE_POSTGRES:
        columns = db.table_columns("group_members")
    else:
        columns = {row["name"] for row in db.execute("PRAGMA table_info(group_members)").fetchall()}
    if "member_number" not in columns:
        db.execute("ALTER TABLE group_members ADD COLUMN member_number TEXT")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_group_member_number ON group_members(group_id, member_number) WHERE member_number IS NOT NULL")
    # Backfill ID untuk roster lama tanpa mengubah nama dan role yang sudah ada.
    groups = db.execute("SELECT id FROM touring_groups ORDER BY id").fetchall()
    for group in groups:
        rows = db.execute("SELECT id, role FROM group_members WHERE group_id = ? AND member_number IS NULL ORDER BY id", (group["id"],)).fetchall()
        for row in rows:
            try:
                number = allocate_member_number(db, group["id"], row["role"])
            except HTTPException:
                continue
            db.execute("UPDATE group_members SET member_number = ? WHERE id = ?", (number, row["id"]))
    # Konversi referensi sesi/undangan lama dari nama ke ID agar tetap terbaca.
    old_memberships = db.execute("SELECT id, group_id, member_name, invited_by FROM room_memberships").fetchall()
    for row in old_memberships:
        target = db.execute("SELECT member_number FROM group_members WHERE group_id = ? AND member_name = ?", (row["group_id"], row["member_name"])).fetchone()
        inviter = db.execute("SELECT member_number FROM group_members WHERE group_id = ? AND member_name = ?", (row["group_id"], row["invited_by"])).fetchone() if row["invited_by"] else None
        if target and target["member_number"]:
            db.execute("UPDATE room_memberships SET member_name = ?, invited_by = ? WHERE id = ?", (target["member_number"], inviter["member_number"] if inviter and inviter["member_number"] else row["invited_by"], row["id"]))
    old_sessions = db.execute("SELECT member_name, group_id FROM active_room_sessions").fetchall()
    for row in old_sessions:
        current = row["member_name"]
        if not current.startswith(f"{row['group_id']}:"):
            member = db.execute("SELECT member_number FROM group_members WHERE group_id = ? AND member_name = ?", (row["group_id"], current)).fetchone()
            if member and member["member_number"]:
                db.execute("UPDATE active_room_sessions SET member_name = ? WHERE member_name = ?", (f"{row['group_id']}:{member['member_number']}", current))


@contextmanager
def db_connection() -> Generator[sqlite3.Connection, None, None]:
    with open_database(DB_PATH) as connection:
        yield connection


def ensure_member_session_schema(db) -> None:
    if USE_POSTGRES:
        columns = db.table_columns("member_sessions")
        if "group_id" not in columns:
            db.execute("ALTER TABLE member_sessions ADD COLUMN group_id BIGINT")
        if "member_number" not in columns:
            db.execute("ALTER TABLE member_sessions ADD COLUMN member_number TEXT")
    else:
        columns = {row["name"] for row in db.execute("PRAGMA table_info(member_sessions)").fetchall()}
        if "group_id" not in columns:
            db.execute("ALTER TABLE member_sessions ADD COLUMN group_id INTEGER")
        if "member_number" not in columns:
            db.execute("ALTER TABLE member_sessions ADD COLUMN member_number TEXT")


def initialize_database() -> None:
    with db_connection() as db:
        if USE_POSTGRES:
            db.executescript(postgres_schema_sql())
        else:
            db.executescript(
                """
            CREATE TABLE IF NOT EXISTS touring_themes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS member_sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                member_name TEXT NOT NULL,
                theme_id INTEGER NOT NULL,
                session_token TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL,
                FOREIGN KEY(theme_id) REFERENCES touring_themes(id)
            );
            CREATE TABLE IF NOT EXISTS club_profile (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                club_name TEXT NOT NULL DEFAULT 'RIDE LINK CLUB',
                logo_path TEXT,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS touring_groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                theme_id INTEGER,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY(theme_id) REFERENCES touring_themes(id)
            );
            CREATE TABLE IF NOT EXISTS group_members (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                group_id INTEGER NOT NULL,
                member_name TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'member',
                status TEXT NOT NULL DEFAULT 'active',
                created_at TEXT NOT NULL,
                UNIQUE(group_id, member_name),
                FOREIGN KEY(group_id) REFERENCES touring_groups(id)
            );
            CREATE TABLE IF NOT EXISTS room_memberships (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                group_id INTEGER NOT NULL,
                member_name TEXT NOT NULL,
                room_type TEXT NOT NULL,
                invited_by TEXT,
                accepted INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY(group_id) REFERENCES touring_groups(id)
            );
            CREATE TABLE IF NOT EXISTS active_room_sessions (
                member_name TEXT PRIMARY KEY,
                group_id INTEGER NOT NULL,
                room_type TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY(group_id) REFERENCES touring_groups(id)
            );
            """
        )
        ensure_member_session_schema(db)
        ensure_member_id_schema(db)
        db.execute("INSERT OR IGNORE INTO club_profile(id, club_name, updated_at) VALUES (1, 'RIDE LINK CLUB', ?)", (utc_now(),))
        count = db.execute("SELECT COUNT(*) AS total FROM touring_themes").fetchone()["total"]
        if count == 0:
            now = utc_now()
            db.execute(
                "INSERT INTO touring_themes(name, is_active, created_at, updated_at) VALUES (?, 1, ?, ?)",
                ("TOURING WONOGIRI – BROMO 2026", now, now),
            )


@app.on_event("startup")
def startup() -> None:
    initialize_database()


class ThemeCreate(BaseModel):
    name: str = Field(min_length=3, max_length=70)


class ThemeUpdate(BaseModel):
    name: str = Field(min_length=3, max_length=70)


class MemberLogin(BaseModel):
    member_name: str | None = Field(default=None, min_length=1, max_length=60)
    member_number: str | None = Field(default=None, pattern="^(OF(0[1-9]|1[0-4])|ME(1[5-9]|[2-4][0-9]|50))$")
    group_id: int | None = None
    theme_id: int | None = None


class ClubProfileUpdate(BaseModel):
    club_name: str = Field(min_length=2, max_length=80)


class GroupCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    theme_id: int | None = None


class GroupMemberCreate(BaseModel):
    member_name: str = Field(min_length=1, max_length=60)
    role: str = Field(default="member", pattern="^(road_captain|sweeper|marshal|officer|member)$")


class RoomSwitchRequest(BaseModel):
    room_type: str = Field(pattern="^(general|officer|private)$")


def require_admin(x_admin_key: str | None = Header(default=None, alias="X-Admin-Key")) -> None:
    if not ADMIN_KEY or ADMIN_KEY == "CHANGE_THIS_TO_A_LONG_RANDOM_SECRET":
        raise HTTPException(status_code=503, detail="Admin belum dikonfigurasi. Isi RIDE_LINK_ADMIN_KEY pada file backend/.env.")
    if not x_admin_key or not secrets.compare_digest(x_admin_key, ADMIN_KEY):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Kunci Admin tidak valid.")


def require_member(authorization: str | None = Header(default=None, alias="Authorization")) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Sesi anggota diperlukan. Silakan login kembali.")
    token = authorization[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Token sesi tidak valid.")
    with db_connection() as db:
        row = db.execute(
            """SELECT ms.member_name, ms.group_id, ms.member_number, gm.role, gm.status,
                      g.is_active AS group_active
               FROM member_sessions ms
               JOIN group_members gm
                 ON gm.group_id = ms.group_id AND gm.member_number = ms.member_number
               JOIN touring_groups g ON g.id = ms.group_id
               WHERE ms.session_token = ?""",
            (token,),
        ).fetchone()
    if row is None or not row["group_id"] or not row["member_number"]:
        raise HTTPException(status_code=401, detail="Sesi anggota tidak ditemukan atau sudah tidak berlaku.")
    if row["status"] != "active" or not bool(row["group_active"]):
        raise HTTPException(status_code=403, detail="Keanggotaan sudah tidak aktif.")
    return {
        "member_name": row["member_name"],
        "member_number": row["member_number"],
        "group_id": row["group_id"],
        "role": row["role"],
    }


def theme_dict(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "is_active": bool(row["is_active"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "service": "ride-link-api", "version": "0.2.0"}


@app.get("/api/themes")
def list_public_themes() -> dict:
    """Tema yang boleh dilihat anggota pada halaman login."""
    with db_connection() as db:
        rows = db.execute("SELECT * FROM touring_themes ORDER BY is_active DESC, updated_at DESC, id DESC").fetchall()
    return {"themes": [theme_dict(row) for row in rows]}


@app.get("/api/themes/active")
def get_active_theme() -> dict:
    with db_connection() as db:
        row = db.execute("SELECT * FROM touring_themes WHERE is_active = 1 LIMIT 1").fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Belum ada tema touring aktif.")
    return {"theme": theme_dict(row)}


@app.get("/api/admin/themes", dependencies=[Depends(require_admin)])
def admin_list_themes() -> dict:
    with db_connection() as db:
        rows = db.execute("SELECT * FROM touring_themes ORDER BY updated_at DESC, id DESC").fetchall()
    return {"themes": [theme_dict(row) for row in rows]}


@app.post("/api/admin/themes", status_code=201, dependencies=[Depends(require_admin)])
def create_theme(payload: ThemeCreate) -> dict:
    name = payload.name.strip()
    if len(name) < 3:
        raise HTTPException(status_code=422, detail="Nama tema minimal 3 karakter.")
    now = utc_now()
    with db_connection() as db:
        cursor = db.execute(
            "INSERT INTO touring_themes(name, is_active, created_at, updated_at) VALUES (?, 0, ?, ?)",
            (name, now, now),
        )
        row = db.execute("SELECT * FROM touring_themes WHERE id = ?", (cursor.lastrowid,)).fetchone()
    return {"theme": theme_dict(row)}


@app.patch("/api/admin/themes/{theme_id}", dependencies=[Depends(require_admin)])
def update_theme(theme_id: int, payload: ThemeUpdate) -> dict:
    name = payload.name.strip()
    if len(name) < 3:
        raise HTTPException(status_code=422, detail="Nama tema minimal 3 karakter.")
    with db_connection() as db:
        existing = db.execute("SELECT id FROM touring_themes WHERE id = ?", (theme_id,)).fetchone()
        if existing is None:
            raise HTTPException(status_code=404, detail="Tema tidak ditemukan.")
        db.execute("UPDATE touring_themes SET name = ?, updated_at = ? WHERE id = ?", (name, utc_now(), theme_id))
        row = db.execute("SELECT * FROM touring_themes WHERE id = ?", (theme_id,)).fetchone()
    return {"theme": theme_dict(row)}


@app.post("/api/admin/themes/{theme_id}/activate", dependencies=[Depends(require_admin)])
def activate_theme(theme_id: int) -> dict:
    with db_connection() as db:
        row = db.execute("SELECT id FROM touring_themes WHERE id = ?", (theme_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Tema tidak ditemukan.")
        db.execute("UPDATE touring_themes SET is_active = 0")
        db.execute("UPDATE touring_themes SET is_active = 1, updated_at = ? WHERE id = ?", (utc_now(), theme_id))
        active = db.execute("SELECT * FROM touring_themes WHERE id = ?", (theme_id,)).fetchone()
    return {"message": "Tema touring berhasil diaktifkan.", "theme": theme_dict(active)}


@app.post("/api/member/login", status_code=201)
def member_login(payload: MemberLogin) -> dict:
    with db_connection() as db:
        if payload.theme_id is None:
            theme = db.execute("SELECT * FROM touring_themes WHERE is_active = 1 LIMIT 1").fetchone()
        else:
            theme = db.execute("SELECT * FROM touring_themes WHERE id = ?", (payload.theme_id,)).fetchone()
        if theme is None or not theme["is_active"]:
            raise HTTPException(status_code=404, detail="Tema touring tidak ditemukan atau belum aktif.")
        if payload.member_number and payload.group_id:
            member = db.execute(
                """SELECT gm.*, g.name AS group_name FROM group_members gm
                   JOIN touring_groups g ON g.id = gm.group_id
                   WHERE gm.group_id = ? AND gm.member_number = ? AND gm.status = 'active' AND g.is_active = 1""",
                (payload.group_id, payload.member_number.strip().upper()),
            ).fetchone()
            if member is None:
                raise HTTPException(status_code=403, detail="ID anggota tidak ditemukan atau tidak aktif pada grup touring ini.")
            member_name = member["member_name"]
        else:
            raise HTTPException(status_code=422, detail="Login wajib menggunakan ID anggota dan grup touring.")
        token = secrets.token_urlsafe(32)
        db.execute(
            "INSERT INTO member_sessions(member_name, theme_id, session_token, created_at, group_id, member_number) VALUES (?, ?, ?, ?, ?, ?)",
            (member_name, theme["id"], token, utc_now(), payload.group_id, payload.member_number.strip().upper() if payload.member_number else None),
        )
    return {
        "message": f"Selamat datang, {member_name}.",
        "member": {"name": member_name, "member_number": payload.member_number.upper() if payload.member_number else None, "group_id": payload.group_id},
        "theme": theme_dict(theme),
        "session_token": token,
        "note": "Sesi anggota terikat pada ID dan grup touring yang dipilih.",
    }


# Sprint 3: club identity, touring groups, roles, and room access foundation.
ALLOWED_LOGO_TYPES = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}
MAX_LOGO_BYTES = 2 * 1024 * 1024


def group_dict(row: sqlite3.Row) -> dict:
    return {"id": row["id"], "name": row["name"], "theme_id": row["theme_id"], "is_active": bool(row["is_active"]), "created_at": row["created_at"]}


@app.get("/api/club")
def get_club_profile() -> dict:
    with db_connection() as db:
        row = db.execute("SELECT * FROM club_profile WHERE id = 1").fetchone()
    return {"club_name": row["club_name"], "logo_url": row["logo_path"], "updated_at": row["updated_at"]}


@app.patch("/api/admin/club", dependencies=[Depends(require_admin)])
def update_club_profile(payload: ClubProfileUpdate) -> dict:
    with db_connection() as db:
        db.execute("UPDATE club_profile SET club_name = ?, updated_at = ? WHERE id = 1", (payload.club_name.strip(), utc_now()))
        row = db.execute("SELECT * FROM club_profile WHERE id = 1").fetchone()
    return {"club_name": row["club_name"], "logo_url": row["logo_path"], "updated_at": row["updated_at"]}


@app.post("/api/admin/club/logo", dependencies=[Depends(require_admin)])
async def upload_club_logo(file: UploadFile = File(...)) -> dict:
    extension = ALLOWED_LOGO_TYPES.get(file.content_type or "")
    if not extension:
        raise HTTPException(status_code=415, detail="Format logo harus PNG, JPG, atau WebP.")
    content = await file.read(MAX_LOGO_BYTES + 1)
    if len(content) > MAX_LOGO_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran logo maksimal 2 MB.")
    # Verify file signature instead of trusting the browser MIME type.
    signatures = {".png": b"\x89PNG\r\n\x1a\n", ".jpg": b"\xff\xd8\xff", ".webp": b"RIFF"}
    if not content.startswith(signatures[extension]) or (extension == ".webp" and content[8:12] != b"WEBP"):
        raise HTTPException(status_code=415, detail="Isi file tidak cocok dengan format gambar.")
    logo_dir = BASE_DIR / "data" / "club_assets"
    logo_dir.mkdir(parents=True, exist_ok=True)
    filename = f"club-logo{extension}"
    target = logo_dir / filename
    target.write_bytes(content)
    relative = f"/club-assets/{filename}"
    with db_connection() as db:
        db.execute("UPDATE club_profile SET logo_path = ?, updated_at = ? WHERE id = 1", (relative, utc_now()))
    return {"message": "Logo klub berhasil disimpan.", "logo_url": relative}


from fastapi.staticfiles import StaticFiles
assets_dir = BASE_DIR / "data" / "club_assets"
assets_dir.mkdir(parents=True, exist_ok=True)
app.mount("/club-assets", StaticFiles(directory=assets_dir), name="club-assets")


@app.get("/api/groups")
def list_groups() -> dict:
    with db_connection() as db:
        rows = db.execute("SELECT * FROM touring_groups WHERE is_active = 1 ORDER BY id DESC").fetchall()
    return {"groups": [group_dict(row) for row in rows]}


@app.post("/api/admin/groups", status_code=201, dependencies=[Depends(require_admin)])
def create_group(payload: GroupCreate) -> dict:
    name = payload.name.strip()
    with db_connection() as db:
        if payload.theme_id is not None and db.execute("SELECT id FROM touring_themes WHERE id = ?", (payload.theme_id,)).fetchone() is None:
            raise HTTPException(status_code=404, detail="Tema touring tidak ditemukan.")
        now = utc_now()
        cursor = db.execute("INSERT INTO touring_groups(name, theme_id, created_at, updated_at) VALUES (?, ?, ?, ?)", (name, payload.theme_id, now, now))
        row = db.execute("SELECT * FROM touring_groups WHERE id = ?", (cursor.lastrowid,)).fetchone()
    return {"group": group_dict(row)}


@app.get("/api/admin/groups", dependencies=[Depends(require_admin)])
def admin_list_groups() -> dict:
    with db_connection() as db:
        rows = db.execute("SELECT * FROM touring_groups ORDER BY id DESC").fetchall()
    return {"groups": [group_dict(row) for row in rows]}


@app.post("/api/admin/groups/{group_id}/members", status_code=201, dependencies=[Depends(require_admin)])
def add_group_member(group_id: int, payload: GroupMemberCreate) -> dict:
    with db_connection() as db:
        if db.execute("SELECT id FROM touring_groups WHERE id = ?", (group_id,)).fetchone() is None:
            raise HTTPException(status_code=404, detail="Grup tidak ditemukan.")
        member_number = allocate_member_number(db, group_id, payload.role)
        try:
            cursor = db.execute("INSERT INTO group_members(group_id, member_name, role, status, created_at, member_number) VALUES (?, ?, ?, 'active', ?, ?)", (group_id, payload.member_name.strip(), payload.role, utc_now(), member_number))
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=409, detail="Nama anggota sudah terdaftar di grup ini.")
        row = db.execute("SELECT * FROM group_members WHERE id = ?", (cursor.lastrowid,)).fetchone()
    return {"member": {"id": row["id"], "group_id": row["group_id"], "member_number": row["member_number"], "member_name": row["member_name"], "role": row["role"], "status": row["status"]}}


@app.get("/api/admin/groups/{group_id}/members", dependencies=[Depends(require_admin)])
def list_group_members(group_id: int) -> dict:
    with db_connection() as db:
        rows = db.execute("SELECT * FROM group_members WHERE group_id = ? ORDER BY member_name", (group_id,)).fetchall()
    return {"members": [{"id": r["id"], "member_number": r["member_number"], "member_name": r["member_name"], "role": r["role"], "status": r["status"]} for r in rows]}


@app.post("/api/groups/{group_id}/rooms/switch")
def switch_room(group_id: int, payload: RoomSwitchRequest, current: dict = Depends(require_member)) -> dict:
    if group_id != current["group_id"]:
        raise HTTPException(status_code=403, detail="Sesi ini tidak memiliki akses ke grup tersebut.")
    member_number = current["member_number"]
    session_key = f"{group_id}:{member_number}"
    with db_connection() as db:
        if payload.room_type == "officer" and current["role"] not in OFFICER_ROLES:
            raise HTTPException(status_code=403, detail="Officer Room khusus petugas touring.")
        if payload.room_type == "private":
            accepted = db.execute(
                "SELECT id FROM room_memberships WHERE group_id = ? AND member_name = ? AND room_type = 'private' AND accepted = 1",
                (group_id, member_number),
            ).fetchone()
            if accepted is None:
                raise HTTPException(status_code=403, detail="Private Room memerlukan undangan dan persetujuan.")
        db.execute(
            "INSERT INTO active_room_sessions(member_name, group_id, room_type, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(member_name) DO UPDATE SET group_id=excluded.group_id, room_type=excluded.room_type, updated_at=excluded.updated_at",
            (session_key, group_id, payload.room_type, utc_now()),
        )
    return {"message": "Ruang aktif berhasil diganti.", "member_number": member_number, "group_id": group_id, "active_room": payload.room_type}


# Sprint 4: group administration, member roles/status, and private-room invitations.

class GroupUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    theme_id: int | None = None


class GroupMemberUpdate(BaseModel):
    role: str = Field(pattern="^(road_captain|sweeper|marshal|officer|member)$")
    status: str = Field(default="active", pattern="^(active|inactive)$")


class PrivateRoomInvite(BaseModel):
    invitee_id: str = Field(pattern="^(OF(0[1-9]|1[0-4])|ME(1[5-9]|[2-4][0-9]|50))$")


class PrivateRoomResponse(BaseModel):
    accepted: bool


@app.patch("/api/admin/groups/{group_id}", dependencies=[Depends(require_admin)])
def update_group(group_id: int, payload: GroupUpdate) -> dict:
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=422, detail="Nama grup minimal 2 karakter.")
    with db_connection() as db:
        if db.execute("SELECT id FROM touring_groups WHERE id = ?", (group_id,)).fetchone() is None:
            raise HTTPException(status_code=404, detail="Grup tidak ditemukan.")
        if payload.theme_id is not None and db.execute(
            "SELECT id FROM touring_themes WHERE id = ?", (payload.theme_id,)
        ).fetchone() is None:
            raise HTTPException(status_code=404, detail="Tema touring tidak ditemukan.")
        db.execute(
            "UPDATE touring_groups SET name = ?, theme_id = ?, updated_at = ? WHERE id = ?",
            (name, payload.theme_id, utc_now(), group_id),
        )
        row = db.execute("SELECT * FROM touring_groups WHERE id = ?", (group_id,)).fetchone()
    return {"group": group_dict(row)}


@app.post("/api/admin/groups/{group_id}/deactivate", dependencies=[Depends(require_admin)])
def deactivate_group(group_id: int) -> dict:
    with db_connection() as db:
        row = db.execute("SELECT id FROM touring_groups WHERE id = ?", (group_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Grup tidak ditemukan.")
        db.execute(
            "UPDATE touring_groups SET is_active = 0, updated_at = ? WHERE id = ?",
            (utc_now(), group_id),
        )
    return {"message": "Grup berhasil dinonaktifkan.", "group_id": group_id}


@app.patch("/api/admin/groups/{group_id}/members/{member_id}", dependencies=[Depends(require_admin)])
def update_group_member(group_id: int, member_id: int, payload: GroupMemberUpdate) -> dict:
    with db_connection() as db:
        row = db.execute(
            "SELECT id FROM group_members WHERE id = ? AND group_id = ?",
            (member_id, group_id),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Anggota grup tidak ditemukan.")
        current = db.execute("SELECT member_number FROM group_members WHERE id = ? AND group_id = ?", (member_id, group_id)).fetchone()
        current_number = current["member_number"] if current else None
        desired_prefix = "OF" if payload.role in OFFICER_ROLES else "ME"
        if not current_number or not current_number.startswith(desired_prefix):
            new_number = allocate_member_number(db, group_id, payload.role, exclude_id=member_id)
            db.execute("UPDATE group_members SET member_number = ?, role = ?, status = ? WHERE id = ? AND group_id = ?", (new_number, payload.role, payload.status, member_id, group_id))
        else:
            db.execute("UPDATE group_members SET role = ?, status = ? WHERE id = ? AND group_id = ?", (payload.role, payload.status, member_id, group_id))
        updated = db.execute(
            "SELECT id, group_id, member_number, member_name, role, status FROM group_members WHERE id = ?",
            (member_id,),
        ).fetchone()
    return {"member": dict(updated)}


@app.get("/api/member/groups")
def member_groups(current: dict = Depends(require_member)) -> dict:
    with db_connection() as db:
        rows = db.execute(
            """SELECT g.id, g.name, g.theme_id, gm.role, gm.status, gm.member_number, gm.member_name
               FROM group_members gm JOIN touring_groups g ON g.id = gm.group_id
               WHERE gm.group_id = ? AND gm.member_number = ?
                 AND gm.status = 'active' AND g.is_active = 1
               ORDER BY g.id DESC""",
            (current["group_id"], current["member_number"]),
        ).fetchall()
    return {"groups": [dict(row) for row in rows]}


@app.post("/api/groups/{group_id}/rooms/private/invite", status_code=201)
def invite_private_room_member(group_id: int, payload: PrivateRoomInvite, current: dict = Depends(require_member)) -> dict:
    if group_id != current["group_id"]:
        raise HTTPException(status_code=403, detail="Sesi ini tidak memiliki akses ke grup tersebut.")
    inviter = current["member_number"]
    invitee = payload.invitee_id.strip().upper()
    if inviter == invitee:
        raise HTTPException(status_code=422, detail="Undangan Private Room harus ditujukan kepada anggota lain.")
    with db_connection() as db:
        group = db.execute("SELECT id FROM touring_groups WHERE id = ? AND is_active = 1", (group_id,)).fetchone()
        if group is None:
            raise HTTPException(status_code=404, detail="Grup aktif tidak ditemukan.")
        member = db.execute(
            "SELECT id FROM group_members WHERE group_id = ? AND member_number = ? AND status = 'active'",
            (group_id, invitee),
        ).fetchone()
        if member is None:
            raise HTTPException(status_code=403, detail="ID tujuan bukan anggota aktif grup ini.")
        existing = db.execute(
            """SELECT id, accepted FROM room_memberships WHERE group_id = ? AND member_name = ?
               AND room_type = 'private' AND invited_by = ? ORDER BY id DESC LIMIT 1""",
            (group_id, invitee, inviter),
        ).fetchone()
        if existing and existing["accepted"] == 1:
            return {"message": "Undangan Private Room ini sudah disetujui.", "invitation_id": existing["id"], "accepted": True}
        if existing:
            db.execute("DELETE FROM room_memberships WHERE id = ?", (existing["id"],))
        cursor = db.execute(
            "INSERT INTO room_memberships(group_id, member_name, room_type, invited_by, accepted, created_at) VALUES (?, ?, 'private', ?, 0, ?)",
            (group_id, invitee, inviter, utc_now()),
        )
        invitation_id = cursor.lastrowid
    return {"message": f"Undangan Private Room ke {invitee} berhasil dikirim.", "invitation_id": invitation_id, "accepted": False}


@app.get("/api/groups/{group_id}/rooms/private/invitations")
def list_private_room_invitations(group_id: int, current: dict = Depends(require_member)) -> dict:
    if group_id != current["group_id"]:
        raise HTTPException(status_code=403, detail="Sesi ini tidak memiliki akses ke grup tersebut.")
    number = current["member_number"]
    with db_connection() as db:
        rows = db.execute(
            """SELECT rm.id, rm.group_id, rm.member_name AS member_number, rm.invited_by AS invited_by_id,
                      rm.accepted, rm.created_at,
                      target.member_name AS member_name, inviter.member_name AS invited_by
               FROM room_memberships rm
               LEFT JOIN group_members target ON target.group_id = rm.group_id AND target.member_number = rm.member_name
               LEFT JOIN group_members inviter ON inviter.group_id = rm.group_id AND inviter.member_number = rm.invited_by
               WHERE rm.group_id = ? AND rm.member_name = ? AND rm.room_type = 'private'
               ORDER BY rm.id DESC""",
            (group_id, number),
        ).fetchall()
    return {"invitations": [dict(row) for row in rows]}


@app.post("/api/groups/{group_id}/rooms/private/invitations/{invitation_id}/respond")
def respond_private_room_invitation(
    group_id: int, invitation_id: int, payload: PrivateRoomResponse,
    current: dict = Depends(require_member),
) -> dict:
    if group_id != current["group_id"]:
        raise HTTPException(status_code=403, detail="Sesi ini tidak memiliki akses ke grup tersebut.")
    number = current["member_number"]
    with db_connection() as db:
        row = db.execute(
            "SELECT id, invited_by FROM room_memberships WHERE id = ? AND group_id = ? AND member_name = ? AND room_type = 'private'",
            (invitation_id, group_id, number),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Undangan tidak ditemukan untuk sesi anggota ini.")
        inviter = (row["invited_by"] or "").strip().upper()
        if payload.accepted:
            inviter_member = db.execute(
                "SELECT id FROM group_members WHERE group_id = ? AND member_number = ? AND status = 'active'",
                (group_id, inviter),
            ).fetchone()
            if not inviter or inviter_member is None:
                raise HTTPException(status_code=403, detail="Pengundang bukan anggota aktif grup ini.")
            db.execute("UPDATE room_memberships SET accepted = 1 WHERE id = ?", (invitation_id,))
            reciprocal = db.execute(
                "SELECT id FROM room_memberships WHERE group_id = ? AND member_name = ? AND invited_by = ? AND room_type = 'private' ORDER BY id DESC LIMIT 1",
                (group_id, inviter, number),
            ).fetchone()
            if reciprocal:
                db.execute("UPDATE room_memberships SET accepted = 1 WHERE id = ?", (reciprocal["id"],))
            else:
                db.execute(
                    "INSERT INTO room_memberships(group_id, member_name, room_type, invited_by, accepted, created_at) VALUES (?, ?, 'private', ?, 1, ?)",
                    (group_id, inviter, number, utc_now()),
                )
        else:
            db.execute("DELETE FROM room_memberships WHERE id = ?", (invitation_id,))
    return {"message": "Undangan Private Room disetujui oleh kedua peserta." if payload.accepted else "Undangan Private Room ditolak.", "invitation_id": invitation_id, "accepted": payload.accepted}


@app.get("/api/groups/{group_id}/rooms/active")
def get_member_active_room(group_id: int, current: dict = Depends(require_member)) -> dict:
    if group_id != current["group_id"]:
        raise HTTPException(status_code=403, detail="Sesi ini tidak memiliki akses ke grup tersebut.")
    number = current["member_number"]
    session_key = f"{group_id}:{number}"
    with db_connection() as db:
        row = db.execute(
            "SELECT group_id, member_name, room_type, updated_at FROM active_room_sessions WHERE group_id = ? AND member_name = ?",
            (group_id, session_key),
        ).fetchone()
    if row is None:
        return {"active_room": None, "member_number": number, "group_id": group_id}
    return {"active_room": row["room_type"], "member_number": number, "group_id": group_id, "updated_at": row["updated_at"]}


# Sprint 7: LiveKit token endpoint. API secret remains server-side.
class VoiceTokenRequest(BaseModel):
    room_type: str = Field(pattern="^(general|officer|private)$")


@app.post("/api/voice/token")
def create_voice_token(payload: VoiceTokenRequest, current: dict = Depends(require_member)) -> dict:
    livekit_url = os.getenv("LIVEKIT_URL", "").strip()
    livekit_api_key = os.getenv("LIVEKIT_API_KEY", "").strip()
    livekit_api_secret = os.getenv("LIVEKIT_API_SECRET", "").strip()
    if not (livekit_url and livekit_api_key and livekit_api_secret):
        raise HTTPException(status_code=503, detail="Konfigurasi LiveKit belum lengkap di backend/.env.")

    member_number = current["member_number"]
    group_id = current["group_id"]
    room_type = payload.room_type
    with db_connection() as db:
        active = db.execute(
            "SELECT room_type FROM active_room_sessions WHERE member_name = ? AND group_id = ?",
            (f"{group_id}:{member_number}", group_id),
        ).fetchone()
        if active is None or active["room_type"] != room_type:
            raise HTTPException(status_code=409, detail="Pilih ruang komunikasi terlebih dahulu.")
        if room_type == "officer" and current["role"] not in OFFICER_ROLES:
            raise HTTPException(status_code=403, detail="Officer Room khusus petugas touring.")
        if room_type == "private":
            accepted_rows = db.execute(
                """SELECT invited_by FROM room_memberships
                   WHERE group_id = ? AND member_name = ? AND room_type = 'private' AND accepted = 1""",
                (group_id, member_number),
            ).fetchall()
            partners = sorted({(r["invited_by"] or "").strip().upper() for r in accepted_rows if (r["invited_by"] or "").strip()})
            if not partners:
                raise HTTPException(status_code=403, detail="Private Room memerlukan undangan yang sudah disetujui.")
            if len(partners) != 1:
                raise HTTPException(status_code=409, detail="Terdapat lebih dari satu pasangan Private Room. Hubungi Admin untuk merapikan undangan.")
            pair = sorted([member_number, partners[0]])
            room_name = f"g{group_id}-private-{pair[0]}-{pair[1]}"
        else:
            room_name = f"g{group_id}-{room_type}"

    try:
        from livekit import api
        token = (
            api.AccessToken(livekit_api_key, livekit_api_secret)
            .with_identity(f"g{group_id}-{member_number}")
            .with_name(member_number)
            .with_grants(api.VideoGrants(
                room_join=True, room=room_name,
                can_publish=True, can_subscribe=True, can_publish_data=False,
            ))
            .to_jwt()
        )
    except ImportError:
        raise HTTPException(status_code=503, detail="SDK LiveKit belum terpasang. Jalankan: pip install livekit-api")
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"Gagal membuat token LiveKit: {error}")
    return {"server_url": livekit_url, "token": token, "room_name": room_name}
