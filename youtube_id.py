"""YouTube identity shared by the public index and the availability check."""
import hashlib
import re
from typing import Optional
from urllib.parse import parse_qs, urlsplit


def extract_youtube_id(url: str) -> Optional[str]:
    try:
        parts = urlsplit((url or "").strip())
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or parts.username or parts.password:
        return None
    host = re.sub(r"^www\.", "", parts.hostname or "")
    path = parts.path.removesuffix("/")
    if host == "youtu.be":
        candidate = path[1:]
    elif re.fullmatch(r"(?:(?:m|music|studio)\.)?youtube\.com|youtube-nocookie\.com", host):
        if path == "/watch":
            candidate = parse_qs(parts.query, keep_blank_values=True).get("v", [""])[0]
        else:
            match = re.fullmatch(r"/(?:embed|shorts|live|v|video)/([^/]+)(?:/edit)?", path)
            candidate = match[1] if match else ""
    else:
        return None
    return candidate if re.fullmatch(r"[a-zA-Z0-9_-]{11}", candidate) else None


def video_key(url: str) -> Optional[str]:
    """Compare pasted URLs without adding direct links to the public list."""
    video_id = extract_youtube_id(url)
    return hashlib.sha256(video_id.encode("ascii")).hexdigest() if video_id else None
