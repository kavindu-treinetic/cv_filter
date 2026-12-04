from pypdf import PdfReader


def extract_pdf(path: str) -> str:
    reader = PdfReader(path)
    if reader.is_encrypted:
        reader.decrypt("")  # many CVs are "encrypted" with an empty owner password
    return "\n".join((page.extract_text() or "") for page in reader.pages)
