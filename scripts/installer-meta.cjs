const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

const req = createRequire(require.resolve("app-builder-lib/package.json"));
const resedit = req("resedit");

const file = path.join(__dirname, "..", "installer-output", "Byte AI Installer.exe");
const original = fs.readFileSync(file);

function peImageEnd(buf) {
  const pe = buf.readUInt32LE(0x3c);
  const sections = buf.readUInt16LE(pe + 6);
  const optSize = buf.readUInt16LE(pe + 20);
  const base = pe + 24 + optSize;
  let end = 0;
  for (let i = 0; i < sections; i++) {
    const off = base + i * 40;
    const rawEnd = buf.readUInt32LE(off + 20) + buf.readUInt32LE(off + 16);
    if (rawEnd > end) end = rawEnd;
  }
  return end;
}

// NSIS keeps the installer payload in an overlay after the PE image.
const marker = Buffer.from("NullsoftInst", "ascii");
function findOverlay(buf) {
  const end = peImageEnd(buf);
  for (let i = buf.indexOf(marker); i !== -1; i = buf.indexOf(marker, i + 1)) {
    if (i - 8 >= end) return i - 8;
  }
  return -1;
}
const overlayStart = findOverlay(original);
if (overlayStart < 0) throw new Error("NSIS overlay not found");
const overlay = original.subarray(overlayStart);

const exe = resedit.NtExecutable.from(original);
const res = resedit.NtExecutableResource.from(exe);
const versions = resedit.Resource.VersionInfo.fromEntries(res.entries);
if (!versions.length) throw new Error("No version resource in installer");
for (const vi of versions) {
  for (const lang of vi.getAllLanguagesForStringValues()) {
    vi.setStringValues(lang, {
      ProductName: "Byte AI Installer",
      FileDescription: "Byte AI Installer",
    });
  }
  vi.outputToResourceEntries(res.entries);
}
res.outputResource(exe);
let generated = Buffer.from(exe.generate());
const genOverlayStart = findOverlay(generated);
if (genOverlayStart < 0) {
  const end = peImageEnd(generated);
  if (generated.length > end) throw new Error("generated PE has trailing data");
  if (generated.length < end) {
    generated = Buffer.concat([generated, Buffer.alloc(end - generated.length)]);
  }
  generated = Buffer.concat([generated, overlay]);
} else if (!generated.subarray(genOverlayStart).equals(overlay)) {
  throw new Error("NSIS overlay changed during resource edit");
}
fs.writeFileSync(file, generated);
console.log(
  "META",
  file,
  "| ProductName/FileDescription = Byte AI Installer | overlay",
  overlay.length,
  "bytes intact"
);