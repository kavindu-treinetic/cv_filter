"""Legacy .doc (binary Word) text extraction: antiword, else LibreOffice headless."""

import shutil
import subprocess
import tempfile
from pathlib import Path

from app.core.exceptions import UnsupportedFileError

_TIMEOUT = 60


def doc_support_available() -> bool:
    return bool(shutil.which("antiword") or shutil.which("soffice") or shutil.which("libreoffice"))


def extract_doc(path: str) -> str:
    antiword = shutil.which("antiword")
    if antiword:
        result = subprocess.run([antiword, "-w", "0", path], capture_output=True, timeout=_TIMEOUT)
        if result.returncode == 0 and result.stdout.strip():
            return result.stdout.decode("utf-8", errors="replace")

    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if soffice:
        with tempfile.TemporaryDirectory() as out_dir:
            # separate profile dir: avoids clashing with a running LibreOffice instance
            profile = Path(out_dir, "profile").as_uri()
            subprocess.run(
                [soffice, f"-env:UserInstallation={profile}", "--headless", "--convert-to", "txt:Text",
                 "--outdir", out_dir, path],
                capture_output=True, timeout=_TIMEOUT,
            )
            txt = Path(out_dir, Path(path).stem + ".txt")
            if txt.exists():
                return txt.read_text(encoding="utf-8", errors="replace")

    raise UnsupportedFileError(
        "Could not read this .doc file. Save it as .docx or PDF, or install 'antiword'/LibreOffice on the server.",
        code="DOC_CONVERTER_UNAVAILABLE" if not antiword and not soffice else "DOC_UNREADABLE",
    )
