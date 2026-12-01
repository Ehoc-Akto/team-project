export type ImportRef = { spec: string; local: boolean };

export function parseImports(content: string, lang: string): ImportRef[] {
  const out: ImportRef[] = [];
  const seen = new Set<string>();
  const add = (spec: string, local: boolean) => {
    const s = spec.trim();
    if (!s || seen.has(s) || out.length >= 24) return;
    seen.add(s);
    out.push({ spec: s, local });
  };
  let m: RegExpExecArray | null;
  if (lang === "js") {
    const re = /(?:import|export)\s[^;'"]*?from\s*["']([^"']+)["']|(?:^|\n)\s*import\s*["']([^"']+)["']|require\(\s*["']([^"']+)["']\s*\)|import\(\s*["']([^"']+)["']\s*\)/g;
    while ((m = re.exec(content))) {
      const spec = m[1] ?? m[2] ?? m[3] ?? m[4];
      add(spec, spec.startsWith(".") || spec.startsWith("/"));
    }
  } else if (lang === "py") {
    const re = /^\s*from\s+(\.*[\w.]*)\s+import|^\s*import\s+([\w., ]+)/gm;
    while ((m = re.exec(content))) {
      if (m[1]) add(m[1], m[1].startsWith("."));
      else m[2].split(",").forEach(part => add(part, false));
    }
  } else if (lang === "css") {
    const re = /@import\s+(?:url\()?["']([^"']+)["']/g;
    while ((m = re.exec(content))) add(m[1], !/^https?:/.test(m[1]));
  } else if (lang === "html") {
    const re = /(?:src|href)=["']([^"'#]+)["']/g;
    while ((m = re.exec(content))) add(m[1], !/^https?:/.test(m[1]));
  } else if (lang === "cs" || lang === "java") {
    const re = /(?:using|import)\s+([\w.]+)\s*;/g;
    while ((m = re.exec(content))) add(m[1], false);
  }
  return out;
}

export function dirOf(path: string): string {
  const idx = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return idx > 0 ? path.slice(0, idx) : path;
}

export function baseOf(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function joinPath(dir: string, rel: string): string {
  return `${dir}/${rel.replace(/^\.\//, "")}`;
}

export function importCandidates(dir: string, spec: string): string[] {
  const clean = spec.replace(/^\.\//, "");
  const base = joinPath(dir, clean);
  return [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.json`,
    `${base}.css`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.js`,
  ];
}