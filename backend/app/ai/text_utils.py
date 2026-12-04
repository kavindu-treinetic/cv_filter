"""Text cleanup helpers shared by parsers and the extraction pipeline."""

import re
import unicodedata

_BULLETS = re.compile(r"[•‣▪●◦■⁃∙]")
_SPACES = re.compile(r"[ \t  -​]+")
_MANY_NEWLINES = re.compile(r"\n{3,}")
_WS = re.compile(r"\s+")


def clean_text(text: str) -> str:
    """Normalize unicode, bullets and whitespace while keeping line structure."""
    text = unicodedata.normalize("NFKC", text or "")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _BULLETS.sub("-", text)
    lines = [_SPACES.sub(" ", line).strip() for line in text.split("\n")]
    return _MANY_NEWLINES.sub("\n\n", "\n".join(lines)).strip()


def flatten(text: str) -> str:
    """Single-line version (all whitespace collapsed); all grounding offsets refer to this."""
    return _WS.sub(" ", text or "").strip()


def snippet(flat: str, start: int, end: int, max_len: int = 160) -> str:
    """Verbatim window of `flat` around [start, end), cut at word boundaries, <= max_len chars."""
    if end - start >= max_len:
        return flat[start : start + max_len].strip()
    pad = (max_len - (end - start)) // 2
    lo, hi = max(0, start - pad), min(len(flat), end + pad)
    if lo > 0:
        space = flat.find(" ", lo, start)
        lo = space + 1 if space != -1 else lo
    if hi < len(flat):
        space = flat.rfind(" ", end, hi)
        hi = space if space != -1 else hi
    return flat[lo:hi].strip(" ,;:-")


def truncate(text: str, max_chars: int) -> str:
    return text if len(text) <= max_chars else text[:max_chars]
