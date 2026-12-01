const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = __dirname;
const dirs = ["src", "electron", "scripts"];
const exts = new Set([".ts", ".tsx", ".js", ".cjs"]);
const files = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (exts.has(path.extname(entry.name))) files.push(full);
  }
}

for (const dir of dirs) walk(path.join(root, dir));

let totalLines = 0;
let codeLines = 0;
let commentLines = 0;
let blankLines = 0;
let functionCount = 0;
let functionLineSum = 0;
const fileRows = [];
const complexFunctions = [];

for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  const rel = path.relative(root, file).replace(/\\/g, "/");
  let fileCode = 0;
  let fileComment = 0;
  let fileBlank = 0;
  let fileFunctions = 0;
  let fileFunctionLines = 0;
  let inBlock = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) fileBlank++;
    else if (inBlock || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("*/")) {
      fileComment++;
      if (trimmed.includes("/*")) inBlock = true;
      if (trimmed.includes("*/")) inBlock = false;
    } else fileCode++;
  }

  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS);

  function visit(node) {
    if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)
      || ts.isArrowFunction(node) || ts.isMethodDeclaration(node)
      || ts.isGetAccessor(node) || ts.isSetAccessor(node)) {
      functionCount++;
      fileFunctions++;
      const start = source.getLineAndCharacterOfPosition(node.getStart(source)).line;
      const end = source.getLineAndCharacterOfPosition(node.end).line;
      const length = Math.max(1, end - start + 1);
      functionLineSum += length;
      fileFunctionLines += length;
      let complexity = 1;
      function complexityVisit(child) {
        if (ts.isIfStatement(child) || ts.isForStatement(child) || ts.isForInStatement(child)
          || ts.isForOfStatement(child) || ts.isWhileStatement(child)
          || ts.isDoStatement(child) || ts.isCaseClause(child)
          || ts.isCatchClause(child) || ts.isConditionalExpression(child)) {
          complexity++;
        }
        if (ts.isBinaryExpression(child)
          && (child.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
            || child.operatorToken.kind === ts.SyntaxKind.BarBarToken
            || child.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) {
          complexity++;
        }
        ts.forEachChild(child, complexityVisit);
      }
      ts.forEachChild(node, complexityVisit);
      complexFunctions.push({
        file: rel,
        name: ts.isFunctionDeclaration(node) && node.name ? node.name.text
          : ts.isMethodDeclaration(node) && node.name ? node.name.getText(source)
          : ts.isVariableDeclaration(node) ? "function"
          : "anonymous",
        complexity,
        lines: length,
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

  totalLines += lines.length;
  codeLines += fileCode;
  commentLines += fileComment;
  blankLines += fileBlank;
  fileRows.push({ rel, lines: lines.length, code: fileCode, comments: fileComment, functions: fileFunctions });
}

console.log(JSON.stringify({
  files: files.length,
  totalLines,
  codeLines,
  commentLines,
  blankLines,
  functionCount,
  averageFunctionLines: functionCount ? +(functionLineSum / functionCount).toFixed(2) : 0,
  largestFiles: fileRows.sort((a, b) => b.lines - a.lines).slice(0, 10),
  highestComplexity: complexFunctions.sort((a, b) => b.complexity - a.complexity).slice(0, 15),
}, null, 2));
