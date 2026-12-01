import type { ReactNode } from "react";

const JS_KW = new Set(
  ("const let var function return if else for while do switch case break continue new class extends super this " +
    "import export from default async await yield try catch finally throw typeof instanceof in of delete void " +
    "static get set public private protected readonly interface type enum implements namespace declare as satisfies " +
    "keyof never unknown any string number boolean object symbol undefined null true false " +
    "def elif pass lambda with raise global nonlocal assert del is not and or None True False print " +
    "using struct func package map range chan go defer select impl fn mut pub mod use crate match loop " +
    "end then elsif require include attr_accessor module").split(/\s+/),
);

export function langForPath(path: string): string {
  const raw = (path.split(".").pop() || "").toLowerCase();
  const aliases: Record<string, string> = {
    python: "py", javascript: "js", typescript: "ts", bash: "sh", shell: "sh", zsh: "sh",
    csharp: "cs", "c++": "cpp", golang: "go", rust: "rs", yml: "yaml", markdown: "md", html: "html",
  };
  const ext = aliases[raw] ?? raw;
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(ext)) return "js";
  if (ext === "json") return "json";
  if (["py", "pyw"].includes(ext)) return "py";
  if (["css", "scss", "less"].includes(ext)) return "css";
  if (["html", "htm", "xml", "svg", "vue"].includes(ext)) return "html";
  if (["md", "markdown"].includes(ext)) return "md";
  if (["sh", "bat", "ps1", "yml", "yaml", "toml", "ini", "cfg", "rb", "php"].includes(ext)) return "hash";
  if (["cs", "java", "cpp", "c", "h", "go", "rs", "sql"].includes(ext)) return "js";
  return "text";
}

type Tok = { text: string; cls: string };

function tokenizeLine(line: string, lang: string, inComment: boolean): { toks: Tok[]; inComment: boolean } {
  const toks: Tok[] = [];
  let rest = line;
  let comment = inComment;
  const push = (text: string, cls: string) => {
    if (text) toks.push({ text, cls });
  };
  if (comment) {
    const end = rest.indexOf("*/");
    if (end < 0) {
      push(rest, "tok-com");
      return { toks, inComment: true };
    }
    push(rest.slice(0, end + 2), "tok-com");
    rest = rest.slice(end + 2);
    comment = false;
  }
  const hash = lang === "py" || lang === "hash";
  const re = new RegExp(
    "(\\/\\*[\\s\\S]*?(?:\\*\\/|$))" +
      (hash ? "|(#.*$)" : "|(\\/\\/.*$)") +
      "|(\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'|`(?:\\\\.|[^`\\\\])*`)" +
      "|(\\b\\d+(?:\\.\\d+)?\\b)" +
      "|([A-Za-z_$][\\w$]*)(?=\\s*\\()" +
      "|([A-Za-z_$][\\w$]*)",
    "g",
  );
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest))) {
    push(rest.slice(last, m.index), "");
    const tok = m[0];
    if (m[1]) {
      push(tok, "tok-com");
      if (!tok.endsWith("*/")) comment = true;
    } else if (m[2] || m[3]) {
      push(tok, "tok-com");
    } else if (m[4]) {
      push(tok, "tok-str");
    } else if (m[5]) {
      push(tok, "tok-num");
    } else if (m[6]) {
      push(tok, JS_KW.has(tok) ? "tok-kw" : "tok-fn");
    } else if (m[7]) {
      if (JS_KW.has(tok)) push(tok, "tok-kw");
      else if (/^[A-Z]/.test(tok)) push(tok, "tok-type");
      else push(tok, "");
    }
    last = m.index + tok.length;
  }
  push(rest.slice(last), "");
  return { toks, inComment: comment };
}

function cssLine(line: string): Tok[] {
  const toks: Tok[] = [];
  const re = /(\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(#[0-9a-fA-F]{3,8}\b)|(\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms)?\b)|(@[\w-]+)|([-\w]+(?=\s*:))|([.#]?[-\w]+(?=[^{}]*\{))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) toks.push({ text: line.slice(last, m.index), cls: "" });
    const cls = m[1] ? "tok-com" : m[2] ? "tok-str" : m[3] ? "tok-num" : m[4] ? "tok-num" : m[5] ? "tok-kw" : m[6] ? "tok-type" : "tok-fn";
    toks.push({ text: m[0], cls });
    last = m.index + m[0].length;
  }
  if (last < line.length) toks.push({ text: line.slice(last), cls: "" });
  return toks;
}

function htmlLine(line: string): Tok[] {
  const toks: Tok[] = [];
  const re = /(<!--[\s\S]*?(?:-->|$))|(<\/?[\w-]+|\/?>)|([\w-]+(?==))|("[^"]*"|'[^']*')/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) toks.push({ text: line.slice(last, m.index), cls: "" });
    const cls = m[1] ? "tok-com" : m[2] ? "tok-kw" : m[3] ? "tok-type" : "tok-str";
    toks.push({ text: m[0], cls });
    last = m.index + m[0].length;
  }
  if (last < line.length) toks.push({ text: line.slice(last), cls: "" });
  return toks;
}

export function highlightCode(code: string, lang: string): ReactNode[][] {
  const lines = code.split("\n");
  let inComment = false;
  return lines.map((line, li) => {
    let toks: Tok[];
    if (lang === "css") toks = cssLine(line);
    else if (lang === "html") toks = htmlLine(line);
    else if (lang === "md") {
      toks = /^#{1,6}\s/.test(line)
        ? [{ text: line, cls: "tok-kw" }]
        : line.split(/(`[^`]+`)/g).map(part => ({ text: part, cls: part.startsWith("`") ? "tok-str" : "" }));
    } else if (lang === "json") {
      toks = [];
      const re = /("(?:\\.|[^"\\])*")(\s*:)?|(\b\d+(?:\.\d+)?\b)|(\btrue\b|\bfalse\b|\bnull\b)/g;
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(line))) {
        if (m.index > last) toks.push({ text: line.slice(last, m.index), cls: "" });
        const cls = m[1] ? (m[2] ? "tok-type" : "tok-str") : m[3] ? "tok-num" : "tok-kw";
        toks.push({ text: m[0], cls });
        last = m.index + m[0].length;
      }
      if (last < line.length) toks.push({ text: line.slice(last), cls: "" });
    } else {
      const r = tokenizeLine(line, lang, inComment);
      toks = r.toks;
      inComment = r.inComment;
    }
    return toks.map((tok, i) =>
      tok.cls ? (
        <span key={`${li}-${i}`} className={tok.cls}>
          {tok.text}
        </span>
      ) : (
        <span key={`${li}-${i}`}>{tok.text}</span>
      ),
    );
  });
}