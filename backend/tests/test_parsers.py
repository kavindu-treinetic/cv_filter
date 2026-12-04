import io

import pytest

from app.parsers.doc_parser import doc_support_available
from app.parsers.factory import extract_text
from app.parsers.file_types import matches_magic


def make_docx(path):
    from docx import Document
    d = Document()
    d.add_paragraph("Senior Engineer with Kubernetes experience")
    t = d.add_table(rows=1, cols=2)
    t.rows[0].cells[0].text = "Skills"
    t.rows[0].cells[1].text = "Python, Docker"
    d.save(path)


def make_pdf(path):
    import pymupdf
    doc = pymupdf.open()
    doc.new_page().insert_text((72, 72), "Data Engineer skilled in Apache Spark and SQL")
    doc.save(path)


def test_docx_text_and_tables(tmp_path):
    p = tmp_path / "cv.docx"
    make_docx(p)
    text = extract_text(str(p), "docx")
    assert "Kubernetes" in text and "Python, Docker" in text
    assert matches_magic("docx", p.read_bytes())


def test_pdf_text(tmp_path):
    p = tmp_path / "cv.pdf"
    make_pdf(p)
    assert "Apache Spark" in extract_text(str(p), "pdf")
    assert matches_magic("pdf", p.read_bytes())


def test_magic_bytes_reject_renamed_files(tmp_path):
    assert not matches_magic("pdf", b"PK\x03\x04 not a pdf")
    assert not matches_magic("doc", b"%PDF-1.7")
    assert not matches_magic("docx", b"PK\x03\x04garbage")


@pytest.mark.skipif(not doc_support_available(), reason="needs antiword or LibreOffice")
def test_legacy_doc(tmp_path):
    import shutil
    import subprocess
    src = tmp_path / "cv.docx"
    make_docx(src)
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        pytest.skip("LibreOffice needed to create a .doc fixture")
    subprocess.run([soffice, f"-env:UserInstallation={(tmp_path / 'p').as_uri()}", "--headless", "--convert-to",
                    "doc", "--outdir", str(tmp_path), str(src)], capture_output=True, timeout=120)
    doc = tmp_path / "cv.doc"
    assert matches_magic("doc", doc.read_bytes())
    assert "Kubernetes" in extract_text(str(doc), "doc")
