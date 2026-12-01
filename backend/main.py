import logging
import os
import re
import shutil
import subprocess
import uuid
import json
from pathlib import PurePath, Path
from urllib.parse import urlparse, quote

from fastapi import BackgroundTasks, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("muzik-downloader")

APP_PASSWORD = os.getenv("APP_PASSWORD", "")
ALLOWED_FORMATS = {"mp3", "flac", "m4a", "opus"}
DOWNLOAD_ROOT = Path("/tmp/downloads")

app = FastAPI(title="muzik-downloader")


class UrlRequest(BaseModel):
    url: str = Field(min_length=1)


class DownloadRequest(BaseModel):
    url: str = Field(min_length=1)
    format: str


def extract_and_validate_url(raw_url: str) -> str:
    match = re.search(r"https?://\S+", raw_url.strip())
    if not match:
        raise HTTPException(status_code=400, detail="URL non valida")
    clean_url = match.group(0).replace("music.youtube.com", "www.youtube.com")
    parsed = urlparse(clean_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(status_code=400, detail="URL non valida")
    return clean_url


def require_auth(token: str | None = Header(default=None, alias="X-Auth-Token")) -> None:
    if not APP_PASSWORD or token != APP_PASSWORD:
        raise HTTPException(status_code=401, detail="Password non valida")


def clean_filename(name: str) -> str:
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "-", name).strip(" .")
    name = re.sub(r"\s+", " ", name)
    return (name[:180] if name else "Senza titolo")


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
def get_info(payload: UrlRequest, token: str | None = Header(default=None, alias="X-Auth-Token")):
    require_auth(token)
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


@app.post("/api/download")
def download_audio(
    payload: DownloadRequest,
    background_tasks: BackgroundTasks,
    token: str | None = Header(default=None, alias="X-Auth-Token"),
):
    require_auth(token)
    clean_url = extract_and_validate_url(payload.url)

    output_format = payload.format.lower()
    if output_format not in ALLOWED_FORMATS:
        raise HTTPException(status_code=400, detail="Formato non valido")

    # Prendi titolo/artista PRIMA del download
    data = get_meta(clean_url)
    artist = data.get("artist") or data.get("creator") or data.get("uploader") or "Unknown"
    title = data.get("track") or data.get("title") or "Senza titolo"
    download_name = clean_filename(f"{artist} - {title}")

    workdir = DOWNLOAD_ROOT / str(uuid.uuid4())
    workdir.mkdir(parents=True, exist_ok=True)

    try:
        # Nome file fisso e controllato
        output_path = workdir / f"audio.%(ext)s"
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

        # Header esplicito (ASCII + UTF-8) così il browser non cade su track.mp3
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
