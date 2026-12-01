import os
import re
import shutil
import subprocess
import uuid
import json
from pathlib import PurePath
from pathlib import Path
from urllib.parse import urlparse

from fastapi import BackgroundTasks, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

APP_PASSWORD = os.getenv("APP_PASSWORD", "")
ALLOWED_FORMATS = {"mp3", "flac", "m4a", "opus"}
DOWNLOAD_ROOT = Path("/tmp/downloads")

app = FastAPI(title="muzik-downloader")


class UrlRequest(BaseModel):
    url: str = Field(min_length=1)


class DownloadRequest(BaseModel):
    url: str = Field(min_length=1)
    format: str


def validate_url(url: str) -> None:
    parsed = urlparse(url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(status_code=400, detail="URL non valida")


def require_auth(token: str | None = Header(default=None, alias="X-Auth-Token")) -> None:
    if not APP_PASSWORD or token != APP_PASSWORD:
        raise HTTPException(status_code=401, detail="Password non valida")


def clean_filename(title: str) -> str:
    title = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "-", title).strip(" .")
    title = re.sub(r"\s+", " ", title)
    return title[:180] if title else "track"


def run_yt_dlp(args: list[str]) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(
            ["yt-dlp", *args],
            capture_output=True,
            text=True,
            timeout=600,
            check=False,
        )
    except (subprocess.TimeoutExpired, OSError) as exc:
        raise HTTPException(status_code=500, detail="yt-dlp non è riuscito a elaborare il media") from exc


@app.post("/api/info")
def get_info(payload: UrlRequest, token: str | None = Header(default=None, alias="X-Auth-Token")):
    require_auth(token)
    validate_url(payload.url)

    result = run_yt_dlp(["--dump-json", "--no-playlist", "--skip-download", payload.url.strip()])
    if result.returncode != 0:
        raise HTTPException(status_code=500, detail="yt-dlp non è riuscito ad ottenere le informazioni")

    try:
        data = json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail="Risposta yt-dlp non valida") from exc

    thumbnail = data.get("thumbnail") or data.get("thumbnails", [{}])[-1].get("url")
    return {
        "title": data.get("title") or "Senza titolo",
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
    validate_url(payload.url)

    output_format = payload.format.lower()
    if output_format not in ALLOWED_FORMATS:
        raise HTTPException(status_code=400, detail="Formato non valido")

    workdir = DOWNLOAD_ROOT / str(uuid.uuid4())
    workdir.mkdir(parents=True, exist_ok=True)

    try:
        output_template = str(workdir / "%(title)s.%(ext)s")
        args = [
            "--no-playlist",
            "--extract-audio",
            "--audio-format", output_format,
            "--embed-thumbnail",
            "--add-metadata",
            "--convert-thumbnails", "jpg",
            "-o", output_template,
            payload.url.strip(),
        ]
        result = run_yt_dlp(args)
        if result.returncode != 0:
            raise HTTPException(status_code=500, detail="yt-dlp non è riuscito a convertire il file audio")

        files = [p for p in workdir.iterdir() if p.is_file()]
        candidates = [p for p in files if p.suffix.lower() == f".{output_format}"]
        if not candidates:
            raise HTTPException(status_code=500, detail="File audio non trovato dopo la conversione")

        audio_file = max(candidates, key=lambda p: p.stat().st_mtime)
        title = clean_filename(PurePath(audio_file.name).stem)
        background_tasks.add_task(shutil.rmtree, workdir, True)

        return FileResponse(
            path=audio_file,
            filename=f"{title}.{output_format}",
            media_type="application/octet-stream",
        )
    except HTTPException:
        shutil.rmtree(workdir, ignore_errors=True)
        raise
    except Exception as exc:
        shutil.rmtree(workdir, ignore_errors=True)
        raise HTTPException(status_code=500, detail="Errore durante la creazione del file audio") from exc


static_dir = Path(__file__).resolve().parent.parent / "frontend" / "dist"
# In the container, static/ is an explicit copy of the frontend build.
container_static = Path("/app/static")
if container_static.is_dir():
    static_dir = container_static

app.mount("/", StaticFiles(directory=static_dir, html=True), name="frontend")
