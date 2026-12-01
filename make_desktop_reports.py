from pathlib import Path
import shutil
import re

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Cm, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn


REPO = Path(r"C:\Users\Lotos\.copilot\chats\2026-12-01\bookish-barnacle-e29eb99d")
DESKTOP = Path(r"C:\Users\Lotos\Desktop")
ROOT = DESKTOP / "Учебная практика"
MD_DIR = ROOT / "Отчеты MD"
DOCX_DIR = ROOT / "Отчеты Word"
SCREEN_DIR = ROOT / "Скриншоты"
SOURCE_DIR = ROOT / "Исходные материалы"

for directory in (ROOT, MD_DIR, DOCX_DIR, SCREEN_DIR, SOURCE_DIR):
    directory.mkdir(parents=True, exist_ok=True)

report_sources = {
    1: "README.md",
    2: "docs/review-plan.md",
    3: "docs/comparison-task-3.md",
    4: "docs/task-4-static-analysis.md",
    5: "docs/task-5-measurements.md",
    6: "docs/task-6-correctness.md",
    7: "docs/task-7-code-metrics.md",
    8: "docs/task-8-algorithm-analysis.md",
    9: "docs/task-9-monitoring.md",
    10: "docs/task-10-debugger-disassembler.md",
    11: "docs/task-11-program-protection.md",
}

titles = {
    1: "Задание 1. Контроль версий",
    2: "Задание 2. План ревьюирования",
    3: "Задание 3. Сравнительный анализ",
    4: "Задание 4. Статический анализ",
    5: "Задание 5. Измерения программы",
    6: "Задание 6. Проверка корректности",
    7: "Задание 7. Метрики сложности",
    8: "Задание 8. Отклонения от алгоритма",
    9: "Задание 9. Мониторинг программы",
    10: "Задание 10. Отладчик и дизассемблер",
    11: "Задание 11. Защита от исследования",
}

for number, relative in report_sources.items():
    source = REPO if relative == "README.md" else REPO / relative
    source = source if relative == "README.md" else REPO / relative
    if relative == "README.md":
        content = (REPO / "README.md").read_text(encoding="utf-8")
        content = content.replace("# team-project\n", "# Задание 1. Организация работы в команде разработчиков\n\n")
        content += """

## Результат выполнения

- Центральный репозиторий: team-project.
- Основная ветка: main.
- Интегратор: Антон Гонтаренко.
- Разработчики: Егор Друзякин, Сохиб Абдурахмонов, Никита Краснощеков, Азизбек Холиков.
- Созданы рабочие ветки feature/task-1 — feature/task-5.
- Выполнены push веток, pull request и слияние одобренных веток.
- При синхронизации README.md был воспроизведён add/add-конфликт и разрешён вручную.
"""
    else:
        content = (REPO / relative).read_text(encoding="utf-8")

    if number == 2:
        protocol = (REPO / "docs/review-protocol.md").read_text(encoding="utf-8")
        content += "\n\n# Протокол ревьюирования\n\n" + protocol

    md_output = MD_DIR / f"{number:02d}. {titles[number].replace('/', '-')}.md"
    md_output.write_text(content, encoding="utf-8")


def set_base_style(document):
    section = document.sections[0]
    section.top_margin = Cm(2)
    section.bottom_margin = Cm(2)
    section.left_margin = Cm(2)
    section.right_margin = Cm(2)
    section.orientation = 0

    style = document.styles["Normal"]
    style.font.name = "Times New Roman"
    style.font.size = Pt(14)
    style.paragraph_format.line_spacing = 1.15
    style.paragraph_format.space_after = Pt(6)
    style.paragraph_format.first_line_indent = Cm(1.25)

    for name in ("Title", "Heading 1", "Heading 2", "Heading 3"):
        style = document.styles[name]
        style.font.name = "Times New Roman"
        style.font.bold = True
        style.font.color.rgb = RGBColor(0, 0, 0)
        style.font.highlight_color = None
        style.paragraph_format.first_line_indent = Cm(0)
        style.paragraph_format.space_before = Pt(8)
        style.paragraph_format.space_after = Pt(6)

    document.styles["Heading 1"].font.size = Pt(16)
    document.styles["Heading 2"].font.size = Pt(14)
    document.styles["Heading 3"].font.size = Pt(14)


def set_no_collapse(paragraph):
    ppr = paragraph._p.get_or_add_pPr()
    collapsed = ppr.find(qn("w:collapsed"))
    if collapsed is None:
        collapsed = OxmlElement("w:collapsed")
        ppr.append(collapsed)
    collapsed.set(qn("w:val"), "0")


def add_table(document, headers, rows):
    table = document.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True

    for row in table.rows:
        for cell in row.cells:
            tc_pr = cell._tc.get_or_add_tcPr()
            shd = tc_pr.find(qn("w:shd"))
            if shd is not None:
                tc_pr.remove(shd)

    for index, header in enumerate(headers):
        cell = table.rows[0].cells[index]
        cell.text = header
        for run in cell.paragraphs[0].runs:
            run.bold = True
            run.font.size = Pt(10)

    for row in rows:
        cells = table.add_row().cells
        for index, value in enumerate(row):
            cells[index].text = str(value)
            for paragraph in cells[index].paragraphs:
                paragraph.paragraph_format.first_line_indent = Cm(0)
                paragraph.paragraph_format.space_after = Pt(0)
                for run in paragraph.runs:
                    run.font.size = Pt(10)
    document.add_paragraph()


def is_table_separator(line):
    if "|" not in line:
        return False
    parts = [part.strip() for part in line.strip().strip("|").split("|")]
    return bool(parts) and all(re.fullmatch(r":?-{3,}:?", part) for part in parts)


def split_table_row(line):
    return [part.strip() for part in line.strip().strip("|").split("|")]


def convert_markdown_to_docx(markdown_path, output_path):
    document = Document()
    set_base_style(document)

    title = document.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title.paragraph_format.first_line_indent = Cm(0)
    run = title.add_run(markdown_path.stem)
    run.bold = True
    run.font.size = Pt(16)
    run.font.name = "Times New Roman"
    document.add_paragraph()

    lines = markdown_path.read_text(encoding="utf-8").splitlines()
    index = 0
    in_code = False
    code_lines = []

    while index < len(lines):
        line = lines[index].rstrip()

        if line.startswith("```"):
            if in_code:
                paragraph = document.add_paragraph()
                paragraph.paragraph_format.first_line_indent = Cm(0)
                for code_line in code_lines:
                    run = paragraph.add_run(code_line + "\n")
                    run.font.name = "Courier New"
                    run.font.size = Pt(9)
                code_lines = []
                in_code = False
            else:
                in_code = True
            index += 1
            continue

        if in_code:
            code_lines.append(line)
            index += 1
            continue

        if not line.strip():
            index += 1
            continue

        if "|" in line and index + 1 < len(lines) and is_table_separator(lines[index + 1]):
            headers = split_table_row(line)
            index += 2
            rows = []
            while index < len(lines) and "|" in lines[index]:
                rows.append(split_table_row(lines[index]))
                index += 1
            add_table(document, headers, rows)
            continue

        heading_match = re.match(r"^(#{1,3})\s+(.*)$", line)
        if heading_match:
            level = len(heading_match.group(1))
            text = heading_match.group(2)
            paragraph = document.add_heading(text, level=min(level, 3))
            paragraph.paragraph_format.first_line_indent = Cm(0)
            set_no_collapse(paragraph)
            index += 1
            continue

        if re.match(r"^[-*]\s+", line):
            text = re.sub(r"^[-*]\s+", "", line)
            paragraph = document.add_paragraph(style="List Bullet")
            paragraph.paragraph_format.first_line_indent = Cm(0)
            paragraph.paragraph_format.left_indent = Cm(1)
            paragraph.add_run(text)
            index += 1
            continue

        if re.match(r"^\d+\.\s+", line):
            text = re.sub(r"^\d+\.\s+", "", line)
            paragraph = document.add_paragraph(style="List Number")
            paragraph.paragraph_format.first_line_indent = Cm(0)
            paragraph.paragraph_format.left_indent = Cm(1)
            paragraph.add_run(text)
            index += 1
            continue

        paragraph = document.add_paragraph()
        paragraph.paragraph_format.first_line_indent = Cm(1.25)
        paragraph.add_run(re.sub(r"\*\*(.*?)\*\*", r"\1", line))
        index += 1

    document.save(output_path)


for number in range(1, 12):
    md_path = MD_DIR / f"{number:02d}. {titles[number].replace('/', '-')}.md"
    docx_path = DOCX_DIR / f"{number:02d}. {titles[number].replace('/', '-')}.docx"
    convert_markdown_to_docx(md_path, docx_path)

for source in (REPO / "docs/screenshots").iterdir():
    if source.is_file():
        shutil.copy2(source, SCREEN_DIR / source.name)

for source in (
    REPO / "task10-cpp.cpp",
    REPO / "task10-cpp.exe",
    REPO / "gdb-task10.txt",
):
    if source.exists():
        shutil.copy2(source, SOURCE_DIR / source.name)

index_lines = [
    "# Практикум. Отчёты по заданиям 1–11",
    "",
    "Папка содержит отчёты в форматах Markdown и Word.",
    "",
    "| № | Тема | Markdown | Word |",
    "|---|---|---|---|",
]
for number in range(1, 12):
    md_name = f"{number:02d}. {titles[number].replace('/', '-')}.md"
    docx_name = f"{number:02d}. {titles[number].replace('/', '-')}.docx"
    index_lines.append(f"| {number} | {titles[number]} | [{md_name}](Отчеты MD/{md_name}) | [{docx_name}](Отчеты Word/{docx_name}) |")

index_lines.extend([
    "",
    "## Скриншоты",
    "",
    "Скриншоты находятся в папке `Скриншоты`.",
    "",
    "## Не выполнено",
    "",
    "Задание 12 отложено по решению пользователя.",
])
(ROOT / "Содержание.md").write_text("\n".join(index_lines), encoding="utf-8")

print(ROOT)
