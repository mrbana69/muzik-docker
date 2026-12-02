import logging
import os
import re
import shutil
import subprocess
import time
import uuid
import json
from collections import defaultdict
from pathlib import Path
from threading import Lock
from urllib.parse import urlparse, quote

from fastapi import BackgroundTasks, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("muzik-downloader")

APP_PASSWORD = os.getenv("APP_PASSWORD", "")
ALLOWED_FORMATS = {"mp3", "flac", "m4a", "opus"}
DOWNLOAD_ROOT = Path("/tmp/downloads")

_auth_lock = Lock()
_auth_state: dict[str, dict] = defaultdict(lambda: {
    "fails": 0,
    "level": 0,
    "blocked_until": 0.0,
})
MAX_FAILS = 5
BASE_BAN_SECONDS = 60
MAX_BAN_SECONDS = 3600

app = FastAPI(title="muzik-downloader")


class UrlRequest(BaseModel):
    url: str = Field(min_length=1)


class DownloadRequest(BaseModel):
    url: str = Field(min_length=1)
    format: str


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def check_auth_allowed(ip: str) -> None:
    now = time.time()
    with _auth_lock:
        st = _auth_state[ip]
        if st["blocked_until"] > now:
            remaining = int(st["blocked_until"] - now) + 1
            raise HTTPException(
                status_code=429,
                detail=f"Troppi tentativi. Riprova tra {remaining}s",
                headers={"Retry-After": str(remaining)},
            )


def register_auth_failure(ip: str) -> None:
    now = time.time()
    with _auth_lock:
        st = _auth_state[ip]
        st["fails"] += 1
        if st["fails"] >= MAX_FAILS:
            ban = min(BASE_BAN_SECONDS * (2 ** st["level"]), MAX_BAN_SECONDS)
            st["blocked_until"] = now + ban
            st["level"] += 1
            st["fails"] = 0
            logger.warning("IP %s bloccato per %ss (level=%s)", ip, ban, st["level"])


def register_auth_success(ip: str) -> None:
    with _auth_lock:
        _auth_state.pop(ip, None)


def require_auth(request: Request, token: str | None) -> None:
    ip = client_ip(request)
    check_auth_allowed(ip)
    if not APP_PASSWORD or token != APP_PASSWORD:
        register_auth_failure(ip)
        raise HTTPException(status_code=401, detail="Password non valida")
    register_auth_success(ip)


def extract_and_validate_url(raw_url: str) -> str:
    match = re.search(r"https?://\S+", raw_url.strip())
    if not match:
        raise HTTPException(status_code=400, detail="URL non valida")
    clean_url = match.group(0).replace("music.youtube.com", "www.youtube.com")
    parsed = urlparse(clean_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(status_code=400, detail="URL non valida")
    return clean_url


def clean_filename(name: str) -> str:
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "-", name).strip(" .")
    name = re.sub(r"\s+", " ", name)
    return name[:180] if name else "Senza titolo"


def run_yt_dlp(args: list[str]) -> subprocess.CompletedProcess[str]:
    cookie_args = ["--cookies", "/app/cookies.txt"] if os.path.exists("/app/cookies.txt") else []
    try:
        return subprocess.run(
            ["yt-dlp", "--no-cache-dir", "--js-runtimes", "deno", *cookie_args, *args],
            capture_output=True,
            text=True,
            timeout=600,
            check=False,
        )
    except (subprocess.TimeoutExpired, OSError) as exc:
        logger.exception("Errore esecuzione subprocess yt-dlp")
        raise HTTPException(status_code=500, detail="yt-dlp non è riuscito a elaborare il media") from exc


def get_meta(url: str) -> dict:
    result = run_yt_dlp(["--dump-json", "--no-playlist", "--skip-download", url])
    if result.returncode != 0:
        err_msg = result.stderr.strip().splitlines()[-1] if result.stderr.strip() else "Errore sconosciuto"
        raise HTTPException(status_code=500, detail=f"Errore yt-dlp: {err_msg}")
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail="Risposta yt-dlp non valida") from exc


@app.post("/api/info")
def get_info(
    payload: UrlRequest,
    request: Request,
    token: str | None = Header(default=None, alias="X-Auth-Token"),
):
    require_auth(request, token)
    clean_url = extract_and_validate_url(payload.url)
    data = get_meta(clean_url)
    thumbnails = data.get("thumbnails") or []
    thumbnail = data.get("thumbnail") or (thumbnails[-1].get("url") if thumbnails else None)
    return {
        "title": data.get("track") or data.get("title") or "Senza titolo",
        "artist": data.get("artist") or data.get("creator") or data.get("uploader") or "Sconosciuto",
        "duration": data.get("duration"),
        "thumbnail": thumbnail,
    }


@app.post("/api/preview")
def preview_audio(
    payload: UrlRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    token: str | None = Header(default=None, alias="X-Auth-Token"),
):
    """Anteprima audio leggera (opus ~96k)."""
    require_auth(request, token)
    clean_url = extract_and_validate_url(payload.url)

    workdir = DOWNLOAD_ROOT / str(uuid.uuid4())
    workdir.mkdir(parents=True, exist_ok=True)

    try:
        output_path = workdir / "preview.%(ext)s"
        args = [
            "--no-playlist",
            "-f", "bestaudio/best",
            "--extract-audio",
            "--audio-format", "opus",
            "--audio-quality", "96K",
            "-o", str(output_path),
            clean_url,
        ]
        result = run_yt_dlp(args)
        if result.returncode != 0:
            err_msg = result.stderr.strip().splitlines()[-1] if result.stderr.strip() else "Errore sconosciuto"
            logger.error("yt-dlp /api/preview failed for %s: %s", clean_url, result.stderr)
            raise HTTPException(status_code=500, detail=f"Errore anteprima: {err_msg}")

        candidates = [
            p for p in workdir.iterdir()
            if p.is_file() and p.suffix.lower() in {".opus", ".webm", ".m4a", ".mp3"}
        ]
        if not candidates:
            raise HTTPException(status_code=500, detail="File anteprima non trovato")

        audio_file = max(candidates, key=lambda p: p.stat().st_mtime)
        background_tasks.add_task(shutil.rmtree, workdir, True)
        return FileResponse(
            path=audio_file,
            filename="preview.opus",
            media_type="audio/ogg",
        )
    except HTTPException:
        shutil.rmtree(workdir, ignore_errors=True)
        raise
    except Exception:
        logger.exception("Errore imprevisto durante preview")
        shutil.rmtree(workdir, ignore_errors=True)
        raise HTTPException(status_code=500, detail="Errore durante l'anteprima audio")


@app.post("/api/download")
def download_audio(
    payload: DownloadRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    token: str | None = Header(default=None, alias="X-Auth-Token"),
):
    require_auth(request, token)
    clean_url = extract_and_validate_url(payload.url)

    output_format = payload.format.lower()
    if output_format not in ALLOWED_FORMATS:
        raise HTTPException(status_code=400, detail="Formato non valido")

    data = get_meta(clean_url)
    artist = data.get("artist") or data.get("creator") or data.get("uploader") or "Unknown"
    title = data.get("track") or data.get("title") or "Senza titolo"
    download_name = clean_filename(f"{artist} - {title}")

    workdir = DOWNLOAD_ROOT / str(uuid.uuid4())
    workdir.mkdir(parents=True, exist_ok=True)

    try:
        output_path = workdir / "audio.%(ext)s"
        args = [
            "--no-playlist",
            "-f", "bestaudio/best",
            "--extract-audio",
            "--audio-format", output_format,
            "--audio-quality", "0",
            "--embed-thumbnail",
            "--add-metadata",
            "--convert-thumbnails", "jpg",
            "--parse-metadata", f"{title}:%(meta_title)s",
            "--parse-metadata", f"{artist}:%(meta_artist)s",
            "-o", str(output_path),
            clean_url,
        ]
        result = run_yt_dlp(args)
        if result.returncode != 0:
            err_msg = result.stderr.strip().splitlines()[-1] if result.stderr.strip() else "Errore sconosciuto"
            logger.error("yt-dlp /api/download failed for %s: %s", clean_url, result.stderr)
            raise HTTPException(status_code=500, detail=f"Errore conversione: {err_msg}")

        candidates = [p for p in workdir.iterdir() if p.is_file() and p.suffix.lower() == f".{output_format}"]
        if not candidates:
            raise HTTPException(status_code=500, detail="File audio non trovato dopo la conversione")

        audio_file = max(candidates, key=lambda p: p.stat().st_mtime)
        final_name = f"{download_name}.{output_format}"
        headers = {
            "Content-Disposition": (
                f'attachment; filename="{final_name}"; '
                f"filename*=UTF-8''{quote(final_name)}"
            )
        }

        background_tasks.add_task(shutil.rmtree, workdir, True)
        return FileResponse(
            path=audio_file,
            filename=final_name,
            media_type="application/octet-stream",
            headers=headers,
        )
    except HTTPException:
        shutil.rmtree(workdir, ignore_errors=True)
        raise
    except Exception:
        logger.exception("Errore imprevisto durante il download")
        shutil.rmtree(workdir, ignore_errors=True)
        raise HTTPException(status_code=500, detail="Errore durante la creazione del file audio")


static_dir = Path(__file__).resolve().parent.parent / "frontend" / "dist"
container_static = Path("/app/static")
if container_static.is_dir():
    static_dir = container_static

app.mount("/", StaticFiles(directory=static_dir, html=True), name="frontend")
