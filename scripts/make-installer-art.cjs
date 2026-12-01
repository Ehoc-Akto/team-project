const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const icon = fs.readFileSync(path.join(root, "icon.ico"));
const count = icon.readUInt16LE(4);
const entry = 6 + (count - 1) * 16;
const png = icon.subarray(icon.readUInt32LE(entry + 12), icon.readUInt32LE(entry + 12) + icon.readUInt32LE(entry + 8));
const image = "data:image/png;base64," + png.toString("base64");
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 164, height: 314, show: false, frame: false, webPreferences: { offscreen: true } });
  await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`
    <html><body style="margin:0;width:164px;height:314px;background:#f5f5f5;font-family:Segoe UI,sans-serif;color:#111">
    <div style="padding:34px 18px"><img src="${image}" width="84" height="84" />
    <h1 style="font-size:24px;letter-spacing:-1px;margin:22px 0 8px">Byte AI</h1>
    <div style="font-size:12px;line-height:1.6;color:#777">Your code.<br>Your projects.<br>On your device.</div>
    <div style="height:1px;background:#ddd;margin:28px 0 14px"></div>
    <span style="font-size:10px;color:#999">LOCAL ASSISTANT</span></div></body></html>`));
  setTimeout(async () => {
    const shot = (await win.webContents.capturePage()).resize({ width: 164, height: 314 });
    const bitmap = shot.toBitmap();
    const width = 164, height = 314, stride = Math.ceil(width * 3 / 4) * 4;
    const out = Buffer.alloc(54 + stride * height);
    out.write("BM"); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(54, 10);
    out.writeUInt32LE(40, 14); out.writeInt32LE(width, 18); out.writeInt32LE(height, 22);
    out.writeUInt16LE(1, 26); out.writeUInt16LE(24, 28);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const source = (y * width + x) * 4;
      const target = 54 + (height - y - 1) * stride + x * 3;
      bitmap.copy(out, target, source, source + 3);
    }
    fs.writeFileSync(path.join(root, "installer", "sidebar.bmp"), out);
    console.log("INSTALLER_ART_READY");
    app.quit();
  }, 300);
});
