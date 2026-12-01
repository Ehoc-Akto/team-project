from pathlib import Path
import re
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Cm, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn


ROOT = Path(r"C:\Users\Lotos\Desktop\Учебная практика - Задание 12")
MD = ROOT / "task12-report.md"
DOCX = ROOT / "Задание 12. Исследование вредоносного кода.docx"

document = Document()
section = document.sections[0]
section.top_margin = Cm(2)
section.bottom_margin = Cm(2)
section.left_margin = Cm(2)
section.right_margin = Cm(2)

normal = document.styles["Normal"]
normal.font.name = "Times New Roman"
normal.font.size = Pt(14)
normal.paragraph_format.line_spacing = 1.15
normal.paragraph_format.first_line_indent = Cm(1.25)
normal.paragraph_format.space_after = Pt(6)

for name in ("Title", "Heading 1", "Heading 2"):
    style = document.styles[name]
    style.font.name = "Times New Roman"
    style.font.size = Pt(16 if name == "Heading 1" else 14)
    style.font.bold = True
    style.font.color.rgb = RGBColor(0, 0, 0)
    style.paragraph_format.first_line_indent = Cm(0)
    style.paragraph_format.space_before = Pt(8)
    style.paragraph_format.space_after = Pt(6)


def no_collapse(paragraph):
    ppr = paragraph._p.get_or_add_pPr()
    collapsed = ppr.find(qn("w:collapsed"))
    if collapsed is None:
        collapsed = OxmlElement("w:collapsed")
        ppr.append(collapsed)
    collapsed.set(qn("w:val"), "0")


def table(headers, rows):
    obj = document.add_table(rows=1, cols=len(headers))
    obj.style = "Table Grid"
    obj.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, header in enumerate(headers):
        obj.rows[0].cells[i].text = header
        for run in obj.rows[0].cells[i].paragraphs[0].runs:
            run.bold = True
            run.font.size = Pt(10)
    for row in rows:
        cells = obj.add_row().cells
        for i, value in enumerate(row):
            cells[i].text = str(value)
            for paragraph in cells[i].paragraphs:
                paragraph.paragraph_format.first_line_indent = Cm(0)
                for run in paragraph.runs:
                    run.font.size = Pt(10)
    document.add_paragraph()


title = document.add_paragraph()
title.alignment = WD_ALIGN_PARAGRAPH.CENTER
title.paragraph_format.first_line_indent = Cm(0)
run = title.add_run("Задание 12. Исследование вредоносного кода")
run.bold = True
run.font.name = "Times New Roman"
run.font.size = Pt(16)

in_code = False
code = []
lines = MD.read_text(encoding="utf-8").splitlines()
index = 0
while index < len(lines):
    line = lines[index].rstrip()
    if line.startswith("```"):
        if in_code:
            paragraph = document.add_paragraph()
            paragraph.paragraph_format.first_line_indent = Cm(0)
            for code_line in code:
                run = paragraph.add_run(code_line + "\n")
                run.font.name = "Courier New"
                run.font.size = Pt(9)
            code = []
            in_code = False
        else:
            in_code = True
        index += 1
        continue
    if in_code:
        code.append(line)
        index += 1
        continue
    if not line.strip():
        index += 1
        continue
    if "|" in line and index + 1 < len(lines) and set(
        x.strip(" :") for x in line.strip().strip("|").split("|")
    ):
        if re.match(r"\|?[\s:]*-+", lines[index + 1]):
            headers = [x.strip() for x in line.strip().strip("|").split("|")]
            index += 2
            rows = []
            while index < len(lines) and "|" in lines[index]:
                rows.append([x.strip() for x in lines[index].strip().strip("|").split("|")])
                index += 1
            table(headers, rows)
            continue
    match = re.match(r"^(#{1,2})\s+(.*)$", line)
    if match:
        level = len(match.group(1))
        paragraph = document.add_heading(match.group(2), level=level)
        no_collapse(paragraph)
        index += 1
        continue
    if re.match(r"^[-*]\s+", line):
        paragraph = document.add_paragraph(style="List Bullet")
        paragraph.paragraph_format.first_line_indent = Cm(0)
        paragraph.add_run(re.sub(r"^[-*]\s+", "", line))
        index += 1
        continue
    paragraph = document.add_paragraph(re.sub(r"\*\*(.*?)\*\*", r"\1", line))
    index += 1

document.save(DOCX)
print(DOCX)
