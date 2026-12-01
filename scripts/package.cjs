const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const crypto = require("node:crypto");
const { isBuiltin } = require("node:module");

const root = path.resolve(__dirname, "..");
const rendererExtensions = new Set([
  ".js", ".mjs", ".css", ".png", ".jpg", ".jpeg", ".gif", ".webp",
  ".avif", ".svg", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".wasm",
]);
// Release-grade protection: string literals are encrypted with RC4 inside a
// rotated/shuffled string array, control flow is flattened and decoy code is
// injected. Object keys stay intact because IPC/state JSON is persisted on disk.
const obfuscationOptions = Object.freeze({
  compact: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.35,
  deadCodeInjection: true,
  deadCodeInjectionThreshold: 0.25,
  debugProtection: false,
  debugProtectionInterval: 0,
  disableConsoleOutput: false,
  domainLock: [],
  identifierNamesGenerator: "hexadecimal",
  renameGlobals: false,
  renameProperties: false,
  selfDefending: true,
  simplify: true,
  splitStrings: true,
  splitStringsChunkLength: 8,
  stringArray: true,
  stringArrayCallsTransform: true,
  stringArrayCallsTransformThreshold: 0.6,
  stringArrayEncoding: ["rc4"],
  stringArrayIndexShift: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 0.8,
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
  sourceMap: false,
});

function findLocalZipDir(version, platform, arch) {
  const fileName = `electron-v${version}-${platform}-${arch}.zip`;
  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const roots = [
    process.env.ELECTRON_CACHE,
    process.env.ELECTRON_ZIP_DIR,
    path.join(localAppData, "electron", "Cache"),
  ].filter(Boolean);
  for (const cacheRoot of roots) {
    if (!fs.existsSync(cacheRoot)) continue;
    if (fs.existsSync(path.join(cacheRoot, fileName))) return cacheRoot;
    let entries = [];
    try {
      entries = fs.readdirSync(cacheRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(cacheRoot, entry.name);
      if (fs.existsSync(path.join(dir, fileName))) return dir;
    }
  }
  return null;
}

function regularPath(file, directory = false) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) {
    throw new Error(`Packaging requires a regular ${directory ? "directory" : "file"}: ${file}`);
  }
}

function copyFile(source, destination) {
  regularPath(source);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
}

async function rendererOutputDir(projectRoot) {
  const { resolveConfig } = await import("vite");
  const config = await resolveConfig({
    root: projectRoot,
    configFile: path.join(projectRoot, "vite.electron.config.ts"),
    // Vite's normal loader preserves __dirname in this project's TS config.
    configLoader: "bundle",
    logLevel: "error",
  }, "build", "production");
  const relative = path.relative(projectRoot, path.resolve(config.root, config.build.outDir));
  // Deliberately fail closed if a future config points at sources or the project root.
  if (!["dist", "dist-electron"].includes(relative)) {
    throw new Error(`Renderer output must be dist or dist-electron, not ${relative}`);
  }
  return relative;
}

function copyRenderer(source, destination) {
  regularPath(source, true);
  copyFile(path.join(source, "index.html"), path.join(destination, "index.html"));
  function walk(from, to, inAssets = false) {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error(`Renderer symlink is not allowed: ${entry.name}`);
      if (/^\.|^(?:node_modules|src|source|tests?|__tests__|coverage)$/i.test(entry.name) ||
          /\.(?:test|spec)\./i.test(entry.name)) continue;
      const src = path.join(from, entry.name);
      const dest = path.join(to, entry.name);
      if (entry.isDirectory()) {
        if (inAssets || entry.name === "assets") walk(src, dest, true);
      } else if (rendererExtensions.has(path.extname(entry.name).toLowerCase()) &&
                 (inAssets || /\.(?:png|ico|svg)$/i.test(entry.name))) {
        copyFile(src, dest);
      }
    }
  }
  walk(source, destination);
}

function obfuscate(code, target) {
  return require("javascript-obfuscator").obfuscate(code, {
    ...obfuscationOptions,
    target,
  }).getObfuscatedCode();
}

async function bundleElectron(projectRoot, appDir) {
  const esbuild = require("esbuild");
  for (const name of ["main.cjs", "preload.cjs"]) {
    const source = path.join(projectRoot, "electron", name);
    regularPath(source);
    const result = await esbuild.build({
      absWorkingDir: projectRoot,
      entryPoints: [source],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      external: ["electron"],
      packages: "bundle",
      write: false,
      minify: true,
      sourcemap: false,
      legalComments: "none",
      metafile: true,
      logLevel: "warning",
      // Keep CJS __dirname/__filename native to electron/ inside app.asar.
      // ESM dependencies using createRequire(import.meta.url) need a real file URL,
      // not esbuild's empty import.meta object. Do not externalize the SDK to fix it.
      define: { "import.meta.url": "__byteImportMetaUrl" },
      banner: { js: 'const __byteImportMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
    });
    for (const output of Object.values(result.metafile.outputs)) {
      for (const dependency of output.imports) {
        if (dependency.external && dependency.path !== "electron" && !isBuiltin(dependency.path)) {
          throw new Error(`Unbundled runtime dependency: ${dependency.path}`);
        }
      }
    }
    fs.writeFileSync(path.join(appDir, "electron", name),
      obfuscate(result.outputFiles[0].text, "node"), { flag: "wx" });
  }
}

async function obfuscateRenderer(directory) {
  const esbuild = require("esbuild");
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await obfuscateRenderer(file);
    else if (/\.m?js$/i.test(entry.name)) {
      // Strip source-map comments too (including inline maps); preserve ESM imports/exports.
      const result = await esbuild.transform(fs.readFileSync(file, "utf8"), {
        loader: "js", format: "esm", target: "es2022", minify: true,
        sourcemap: false, legalComments: "none",
      });
      fs.writeFileSync(file, obfuscate(result.code, "browser"));
    } else if (/\.css$/i.test(entry.name)) {
      const result = await esbuild.transform(fs.readFileSync(file, "utf8"), {
        loader: "css", minify: true, sourcemap: false, legalComments: "none",
      });
      fs.writeFileSync(file, result.code);
    }
  }
}

async function createStage(projectRoot = root) {
  projectRoot = path.resolve(projectRoot);
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
  if (!pkg.name || !pkg.version || pkg.main !== "electron/main.cjs") {
    throw new Error("package.json must have name, version and main: electron/main.cjs");
  }
  regularPath(path.join(projectRoot, "electron"), true);
  const publicKeyPath = path.join(projectRoot, "electron", "update-public.pem");
  if (!fs.existsSync(publicKeyPath)) {
    throw new Error("Missing electron/update-public.pem. Run the release-update CLI with --init-key before packaging.");
  }
  regularPath(publicKeyPath);
  const publicKey = fs.readFileSync(publicKeyPath, "utf8");
  // createPublicKey also accepts PRIVATE KEY input, so explicitly reject it first.
  if (!/^-----BEGIN PUBLIC KEY-----\s+[A-Za-z0-9+/=\s]+-----END PUBLIC KEY-----\s*$/.test(publicKey)) {
    throw new Error("electron/update-public.pem must contain only a public PEM key, never a private key.");
  }
  crypto.createPublicKey(publicKey);
  const notesPath = path.join(projectRoot, "electron", "release-notes.json");
  regularPath(notesPath);
  const notes = JSON.parse(fs.readFileSync(notesPath, "utf8"));
  if (notes.version !== pkg.version) throw new Error("release-notes.json version must match package.json");
  const rendererDir = await rendererOutputDir(projectRoot);
  regularPath(path.join(projectRoot, rendererDir, "index.html"));
  const buildDir = path.join(projectRoot, "build");
  fs.mkdirSync(buildDir, { recursive: true });
  regularPath(buildDir, true);
  const directory = fs.mkdtempSync(path.join(buildDir, ".package-stage-"));
  // Cleanup is intentionally closed over only this invocation's unique directory.
  const cleanup = () => fs.rmSync(directory, { recursive: true, force: true });
  try {
    const appDir = path.join(directory, "app");
    fs.mkdirSync(path.join(appDir, "electron"), { recursive: true });
    fs.writeFileSync(path.join(appDir, "package.json"), JSON.stringify({
      name: pkg.name, version: pkg.version, main: pkg.main,
    }, null, 2) + "\n", { flag: "wx" });
    copyFile(path.join(projectRoot, "icon.ico"), path.join(appDir, "icon.ico"));
    copyFile(notesPath, path.join(appDir, "electron", "release-notes.json"));
    copyFile(publicKeyPath, path.join(appDir, "electron", "update-public.pem"));
    copyRenderer(path.join(projectRoot, rendererDir), path.join(appDir, rendererDir));
    await bundleElectron(projectRoot, appDir);
    await obfuscateRenderer(path.join(appDir, rendererDir));
    return { directory, appDir, rendererDir, packageInfo: pkg, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function packageOptions(stage, projectRoot = root) {
  const electronVersion = JSON.parse(fs.readFileSync(
    path.join(projectRoot, "node_modules", "electron", "package.json"), "utf8",
  )).version;
  const electronZipDir = findLocalZipDir(electronVersion, "win32", "x64");
  return {
    dir: stage.appDir,
    name: stage.packageInfo.productName || "Byte AI",
    platform: "win32",
    arch: "x64",
    out: path.join(projectRoot, "release"),
    overwrite: false,
    prune: false,
    asar: true,
    icon: path.join(stage.appDir, "icon.ico"),
    electronVersion,
    ...(electronZipDir ? { electronZipDir } : {}),
    appVersion: stage.packageInfo.version,
    appCopyright: "Byte AI",
  };
}

function assertOutputAvailable(projectRoot, productName) {
  if (!productName || /[<>:"/\\|?*]/.test(productName)) throw new Error("Invalid package product name");
  const output = path.join(projectRoot, "release", `${productName}-win32-x64`);
  if (fs.existsSync(output)) {
    throw new Error(`Refusing to replace existing release: ${output}. Close the app and move the old release before packaging.`);
  }
}

async function run(args = process.argv.slice(2)) {
  if (args.some((arg) => arg !== "--stage-only")) throw new Error("Usage: node scripts/package.cjs [--stage-only]");
  const stageOnly = args.includes("--stage-only");
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  if (!stageOnly) assertOutputAvailable(root, pkg.productName || "Byte AI");
  const stage = await createStage();
  let retainStage = false;
  try {
    const options = packageOptions(stage);
    if (stageOnly) {
      console.log("STAGE_READY:", JSON.stringify({
        directory: stage.directory, appDir: stage.appDir,
        rendererDir: stage.rendererDir, version: options.appVersion,
        asar: options.asar,
      }));
      console.log("Stage retained for inspection; remove only this unique stage directory when finished.");
      retainStage = true;
      return;
    }
    assertOutputAvailable(root, options.name);
    if (options.electronZipDir) console.log("Using local Electron zip:", options.electronZipDir);
    const mod = await import("@electron/packager");
    const packager = mod.packager || mod.default || mod;
    const paths = await packager(options);
    if (paths.length !== 1) throw new Error("Packager did not create the requested application");
    console.log("PACKAGED:", paths.join(", "));
  } finally {
    if (!retainStage) stage.cleanup();
  }
}

module.exports = {
  createStage, packageOptions, rendererOutputDir, findLocalZipDir,
  assertOutputAvailable, obfuscationOptions, bundleElectron, run,
};
if (require.main === module) {
  run().catch((error) => {
    console.error("PACKAGE_ERROR:", error);
    process.exitCode = 1;
  });
}
