"""Serve the local game and import public YouTube videos into its media library."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading

ROOT = Path(__file__).resolve().parent
PORT = 8791
ORIGIN = f"http://127.0.0.1:{PORT}"
VIDEO_FOLDER = ROOT / "preview-assets" / "youtube"
MEDIA_BIN = ROOT.parent / ".festival-media-tools" / "bin"
IMPORT_LIMIT = 100 * 1024 * 1024
IMPORT_SLOT = threading.BoundedSemaphore(1)
VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
CLIP_ID = re.compile(r"[A-Za-z0-9_-]{12,100}")


class ImportFailure(Exception):
    def __init__(self, code):
        self.code = code


def media_tool(variable, name):
    configured = os.environ.get(variable)
    if configured:
        return shutil.which(configured)
    return shutil.which(str(MEDIA_BIN / name)) or shutil.which(name)


def youtube_source(value):
    if not isinstance(value, str) or len(value) > 2048:
        raise ImportFailure("url")
    try:
        link = urlsplit(value.strip())
        if link.scheme not in ("https", "http") or link.username or link.password or link.port:
            raise ImportFailure("url")
    except ValueError as error:
        raise ImportFailure("url") from error
    path = link.path.strip("/").split("/")
    if link.hostname in ("youtube.com", "www.youtube.com", "m.youtube.com"):
        if len(path) == 1 and path[0] == "watch":
            identifier = parse_qs(link.query).get("v", [""])[0]
        elif len(path) == 2 and path[0] in ("embed", "shorts", "live"):
            identifier = path[1]
        elif len(path) == 2 and path[0] == "clip" and CLIP_ID.fullmatch(path[1]):
            return f"https://www.youtube.com/clip/{path[1]}"
        else:
            raise ImportFailure("url")
    elif link.hostname == "youtu.be" and len(path) == 1:
        identifier = path[0]
    else:
        raise ImportFailure("url")
    if not VIDEO_ID.fullmatch(identifier):
        raise ImportFailure("url")
    return f"https://www.youtube.com/watch?v={identifier}"


def download_video(source):
    key = hashlib.sha256(source.encode()).hexdigest()[:24]
    cache_file = VIDEO_FOLDER / f"{key}.mp4"
    metadata = VIDEO_FOLDER / f"{key}.json"
    if cache_file.is_file() and metadata.is_file():
        return json.loads(metadata.read_text(encoding="utf-8"))

    ytdlp = media_tool("FESTIVAL_YTDLP", "yt-dlp")
    ffmpeg = media_tool("FESTIVAL_FFMPEG", "ffmpeg")
    if not ytdlp or not ffmpeg:
        raise ImportFailure("tools")
    runtime = media_tool("FESTIVAL_NODE", "node")
    VIDEO_FOLDER.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".import-", dir=VIDEO_FOLDER) as work:
        directory = Path(work)
        command = [
            ytdlp, "--ignore-config", "--no-playlist", "--no-progress",
            "--ffmpeg-location", ffmpeg, "--socket-timeout", "15", "--retries", "1",
            "--abort-on-unavailable-fragments", "--write-info-json",
            "--match-filter", "duration <= 600 & !is_live", "--max-filesize", "100M",
            "-f", "bv[height<=720]+ba/b[height<=720]", "--merge-output-format", "mkv",
            "-o", str(directory / "source.%(ext)s"),
        ]
        if runtime:
            command.extend(["--js-runtimes", f"node:{runtime}"])
        try:
            result = subprocess.run([*command, "--", source], capture_output=True, timeout=150)
            if result.returncode:
                print(result.stderr.decode(errors="replace")[-1200:], file=sys.stderr, flush=True)
                raise ImportFailure("download")
            files = [p for p in directory.glob("source.*") if p.suffix in {".mp4", ".webm", ".mkv", ".mov"}]
            if len(files) != 1 or not 0 < files[0].stat().st_size <= IMPORT_LIMIT:
                raise ImportFailure("download")
            output = directory / "video.mp4"
            subprocess.run([
                ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-i", str(files[0]),
                "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast",
                "-crf", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
                "-movflags", "+faststart", str(output),
            ], capture_output=True, check=True, timeout=150)
            if not 0 < output.stat().st_size <= IMPORT_LIMIT:
                raise ImportFailure("download")
            info_path = directory / "source.info.json"
            info = json.loads(info_path.read_text(encoding="utf-8")) if info_path.exists() else {}
            data = {"url": str(cache_file.relative_to(ROOT).as_posix()),
                    "title": str(info.get("title") or "YouTube video")[:240], "source": source}
            prepared_metadata = directory / "metadata.json"
            prepared_metadata.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            output.replace(cache_file)
            prepared_metadata.replace(metadata)
            return data
        except subprocess.TimeoutExpired as error:
            raise ImportFailure("timeout") from error
        except subprocess.CalledProcessError as error:
            raise ImportFailure("download") from error


class FestivalHandler(SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/api/youtube-video":
            return self.send_error(404)
        origin = self.headers.get("Origin")
        allowed = {ORIGIN, f"http://localhost:{PORT}"}
        host = self.headers.get("Host")
        if f"http://{host}" not in allowed or origin != f"http://{host}":
            return self.send_json(403, {"error": "origin"})
        if self.headers.get_content_type() != "application/json":
            return self.send_json(415, {"error": "url"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192:
                raise ValueError()
            payload = json.loads(self.rfile.read(size))
            source = youtube_source(payload.get("url") if isinstance(payload, dict) else None)
        except (ValueError, UnicodeError, ImportFailure):
            return self.send_json(400, {"error": "url"})
        if not IMPORT_SLOT.acquire(blocking=False):
            return self.send_json(409, {"error": "busy"})
        try:
            self.send_json(200, download_video(source))
        except ImportFailure as error:
            self.send_json(502, {"error": error.code})
        except (OSError, ValueError) as error:
            print(error, file=sys.stderr, flush=True)
            self.send_json(500, {"error": "download"})
        finally:
            IMPORT_SLOT.release()

    def send_json(self, status, data):
        content = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(content)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_head(self):
        self.range_length = None
        media = Path(self.translate_path(self.path))
        request_range = self.headers.get("Range")
        if not request_range or media.suffix.lower() not in {".mp4", ".webm", ".mp3", ".wav", ".m4a", ".ogg"} or not media.is_file():
            return super().send_head()
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", request_range.strip())
        size = media.stat().st_size
        if match and match[1]:
            first = int(match[1])
            last = min(int(match[2]), size - 1) if match[2] else size - 1
        elif match and match[2]:
            first, last = max(0, size - int(match[2])), size - 1
        else:
            first, last = size, size - 1
        if not 0 <= first <= last < size:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        stream = media.open("rb")
        stream.seek(first)
        self.range_length = last - first + 1
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(str(media)))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {first}-{last}/{size}")
        self.send_header("Content-Length", str(self.range_length))
        self.end_headers()
        return stream

    def copyfile(self, source, outputfile):
        try:
            if self.range_length is None:
                return super().copyfile(source, outputfile)
            remaining = self.range_length
            while remaining and (data := source.read(min(remaining, 64 * 1024))):
                outputfile.write(data)
                remaining -= len(data)
        except (BrokenPipeError, ConnectionResetError):
            pass


if __name__ == "__main__":
    handler = partial(FestivalHandler, directory=str(ROOT))
    ThreadingHTTPServer(("127.0.0.1", PORT), handler).serve_forever()
