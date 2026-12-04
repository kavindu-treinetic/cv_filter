"""Pick the parser by (already validated) extension."""

from app.core.exceptions import UnsupportedFileError
from app.parsers.doc_parser import extract_doc
from app.parsers.docx_parser import extract_docx
from app.parsers.pdf_parser import extract_pdf

_PARSERS = {"pdf": extract_pdf, "docx": extract_docx, "doc": extract_doc}


def extract_text(path: str, ext: str) -> str:
    parser = _PARSERS.get(ext.lower())
    if parser is None:
        raise UnsupportedFileError(f"Unsupported file type: .{ext}")
    try:
        return parser(path)
    except UnsupportedFileError:
        raise
    except Exception as exc:  # corrupt/encrypted files
        raise UnsupportedFileError(f"Could not read the .{ext} file: it may be corrupt or password-protected.",
                                   code="FILE_UNREADABLE") from exc
