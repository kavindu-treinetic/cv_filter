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


# sentence / bullet / table-cell boundaries in flattened text
_BOUNDARY = re.compile(r"[.;!?|]\s|\s[-\u2013\u2022]\s")


def snippet(flat: str, start: int, end: int, max_len: int = 160) -> str:
    """Verbatim quote of `flat` containing [start, end), <= max_len chars.

    Prefers the whole sentence / bullet / cell around the match; falls back to a word-bounded window."""
    lo_s = None
    for m in _BOUNDARY.finditer(flat, max(0, end - max_len), start):
        lo_s = m.end()
    if lo_s is None and end <= max_len:
        lo_s = 0
    m = _BOUNDARY.search(flat, end, min(len(flat), start + max_len))
    hi_s = (m.start() + (1 if flat[m.start()] in ".!?" else 0)) if m else (len(flat) if len(flat) - start <= max_len else None)
    if lo_s is not None and hi_s is not None and 0 < hi_s - lo_s <= max_len:
        quote = flat[lo_s:hi_s].strip(" ,;:-|")
        if len(quote) >= 3:
            return quote
    return _window(flat, start, end, max_len)


def _window(flat: str, start: int, end: int, max_len: int) -> str:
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
