const { app, BrowserWindow, dialog, clipboard } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "byte-ai-ui-test-"));
const project = path.join(temp, "example-project");
fs.mkdirSync(project);
fs.writeFileSync(path.join(project, "hello.rs"), 'fn main() { println!("Hello"); }');
fs.writeFileSync(path.join(temp, "outside.txt"), "outside project");
app.setName("Byte AI UI Test");
app.setPath("userData", path.join(temp, "profile"));
fs.mkdirSync(app.getPath("userData"));
let selection = [path.join(project, "hello.rs")];
let cancel = false;
dialog.showOpenDialog = async (_window, options) => ({
  canceled: cancel,
  filePaths: cancel ? [] : options.properties.includes("openDirectory") ? [project] : selection,
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let completed = false;
const watchdog = setTimeout(() => { console.error("TEST_TIMEOUT"); app.exit(1); }, 300000);

app.on("browser-window-created", (_event, win) => {
  win.webContents.on("console-message", (_e, _level, message) => console.log("RENDERER", message));
  win.webContents.once("did-finish-load", async () => {
    const evaluate = expression => win.webContents.executeJavaScript(expression, true);
    const click = sel => evaluate(`document.querySelector(${JSON.stringify(sel)})?.click()`);
    const clickText = (sel, text) => evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(sel)})).find(b => b.textContent.includes(${JSON.stringify(text)}))?.click()`);
    try {
      for (let i = 0; i < 50; i++) {
        if (await evaluate("!!document.querySelector('.onboard')")) break;
        await delay(100);
      }
      assert.ok(await evaluate("!!document.querySelector('.onboard')"), "onboarding visible on first run");
      await click('.ob-lang[aria-label="English"]');
      for (let i = 0; i < 40; i++) {
        if ((await evaluate("document.querySelector('.ob-type').textContent")).includes("local AI assistant")) break;
        await delay(100);
      }
      assert.ok((await evaluate("document.querySelector('.ob-type').textContent")).includes("local AI assistant"), "welcome switches to English");
      assert.equal(await evaluate("document.documentElement.lang"), "en");
      assert.equal(await evaluate("document.querySelectorAll('.ob-lang').length"), 4);
      await click('.ob-lang[aria-label="Русский"]');
      await delay(150);
      assert.equal(await evaluate("document.documentElement.lang"), "ru");
      const len1 = await evaluate("document.querySelector('.ob-type').textContent.length");
      let len2 = len1;
      for (let i = 0; i < 20 && len2 <= len1; i++) {
        await delay(150);
        len2 = await evaluate("document.querySelector('.ob-type').textContent.length");
      }
      console.log("TYPE_LENGTHS", len1, len2);
      assert.ok(len2 > len1, "welcome text types over time");
      await evaluate(`(() => {
        const input = document.querySelector('.ob-name input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Тест');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      const shotOb = await win.webContents.capturePage();
      fs.writeFileSync(path.join(temp, "onboarding.png"), shotOb.toPNG());
      await click(".ob-next");
      await delay(150);
      await clickText(".ob-card-btn", "Индиго");
      await delay(100);
      assert.equal(await evaluate("document.documentElement.dataset.accent"), "indigo");
      await click(".ob-next");
      await delay(150);
      await click(".ob-folder");
      await delay(300);
      assert.ok(await evaluate("document.querySelector('.ob-folder').classList.contains('on')"), "folder picked");
      assert.ok((await evaluate("document.querySelector('.ob-folder').textContent")).includes("example-project"));
      await click(".ob-next");
      await delay(150);
      await clickText(".ob-card-btn", "Данные и SQL");
      await delay(100);
      assert.equal(await evaluate("JSON.parse(localStorage.getItem('byteai.settings')).focus"), "data");
      await evaluate(`(() => {
        const input = document.querySelector('.ob-textarea');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'Учусь работать с данными.');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await click(".ob-next");
      await delay(150);
      await click(".onboard .switch");
      await delay(100);
      assert.equal(await evaluate("document.documentElement.dataset.compact"), "true");
      await click(".ob-next");
      for (let i = 0; i < 50; i++) {
        if (!(await evaluate("!!document.querySelector('.onboard')"))) break;
        await delay(100);
      }
      assert.ok(!(await evaluate("!!document.querySelector('.onboard')")), "onboarding closed");
      for (let i = 0; i < 80; i++) {
        const txt = await evaluate("document.querySelector('.msg.assistant .msg-body')?.textContent ?? ''");
        if (txt.includes("Чем могу помочь?") && !(await evaluate("!!document.querySelector('[aria-label=\"Остановить\"]')"))) break;
        await delay(100);
      }
      const greeting = await evaluate("document.querySelector('.msg.assistant .msg-body').textContent");
      assert.ok(greeting.includes("Привет, Тест!"), "AI greets first with name: " + greeting);
      assert.equal(await evaluate("localStorage.getItem('byteai.onboarded')"), "1");
      console.log("ONBOARDING_GREETING", JSON.stringify(greeting));

      await clickText(".sidebar-nav button", "Новый чат");
      await delay(200);
      await evaluate("document.fonts.ready.then(() => true)");
      const before = await evaluate("JSON.stringify(document.querySelector('.sidebar-toggle').getBoundingClientRect().toJSON())");
      await click(".sidebar-toggle");
      await delay(300);
      const after = await evaluate("JSON.stringify(document.querySelector('.sidebar-reopen').getBoundingClientRect().toJSON())");
      assert.equal(JSON.parse(before).y, JSON.parse(after).y);
      await click(".sidebar-reopen");
      await delay(300);
      await click('[aria-label="Добавить проект"]');
      await delay(300);
      assert.ok((await evaluate("document.querySelector('.project-list').textContent")).includes("example-project"));
      await click('[aria-label="Добавить контекст"]');
      await delay(200);
      assert.ok((await evaluate("document.querySelector('.context-chips').textContent")).includes("hello.rs"));
      selection = [path.join(temp, "outside.txt")];
      const rejected = await evaluate(`window.byteAI.chooseContext(${JSON.stringify(project)}).then(()=>false,()=>true)`);
      assert.equal(rejected, true);
      cancel = true;
      assert.equal(await evaluate("window.byteAI.chooseProject()"), null);
      cancel = false;

      for (let i = 0; i < 100; i++) {
        if ((await evaluate("window.byteAI.getStatus()")).ready) break;
        await delay(200);
      }
      await evaluate(`(() => {
        const input = document.querySelector('#prompt');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'Explain this code in one sentence.');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await delay(50);
      await evaluate("document.querySelector('.composer').requestSubmit()");
      await delay(100);
      console.log("THINKING_VISIBLE", await evaluate("!!document.querySelector('.thinking-status.waiting')"));
      for (let i = 0; i < 150; i++) {
        if (await evaluate("!!document.querySelector('.msg.assistant .msg-body')?.textContent.trim() && !document.querySelector('.thinking-status.waiting')")) break;
        await delay(100);
      }
      await evaluate("document.querySelector('[aria-label=\"Остановить\"]')?.click()");
      await delay(400);
      const saved = await evaluate("window.byteAI.loadThreads()");
      assert.ok(saved.length >= 2, "greeting thread + chat thread saved");
      const chat = saved.find(t => t.messages.some(m => m.role === "user"));
      assert.ok(chat, "chat thread exists");
      assert.equal(chat.projectPath, project);
      assert.equal(chat.messages.find(m => m.role === "user").context[0].name, "hello.rs");
      assert.ok(chat.messages.filter(m => m.role === "assistant").pop().content.length > 0);
      assert.equal(chat.messages.filter(m => m.role === "assistant").pop().streaming, false);

      const waitReply = async () => {
        for (let i = 0; i < 150; i++) {
          if (await evaluate("!!document.querySelector('.msg.assistant .msg-body')?.textContent.trim() && !document.querySelector('.thinking-status.waiting') && !document.querySelector('[aria-label=\"Остановить\"]')")) break;
          await delay(100);
        }
      };
      const assistantText = await evaluate("document.querySelector('.msg.assistant .msg-body').textContent");
      await evaluate("document.querySelector('.msg.assistant .ma-btn[aria-label=\"Копировать\"]').click()");
      await delay(150);
      assert.equal(await clipboard.readText(), assistantText, "copy button puts reply into clipboard");
      await evaluate("document.querySelector('.msg.user .ma-btn[aria-label=\"Переотправить\"]').click()");
      await delay(150);
      assert.ok(await evaluate("!!document.querySelector('.thinking-status.waiting') || !!document.querySelector('[aria-label=\"Остановить\"]')"), "resend starts streaming");
      await waitReply();
      assert.equal(await evaluate("document.querySelectorAll('.msg').length"), 2, "resend keeps user+assistant pair");
      await evaluate("document.querySelector('.msg.user .ma-btn[aria-label=\"Изменить\"]').click()");
      await delay(100);
      assert.ok(await evaluate("!!document.querySelector('.msg-edit')"), "edit textarea opens");
      await evaluate(`(() => {
        const input = document.querySelector('.msg-edit');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'Explain this code in two sentences.');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await evaluate("document.querySelector('.msg-edit-save').click()");
      await waitReply();
      assert.ok((await evaluate("document.querySelector('.msg.user .user-bubble').textContent")).includes("two sentences"), "edited text saved");
      assert.equal(await evaluate("document.querySelectorAll('.msg').length"), 2, "edit regenerates single reply");
      await evaluate("document.querySelectorAll('.msg-actions').forEach(el => { el.style.opacity = 1; })");
      await delay(120);
      fs.writeFileSync(path.join(temp, "msg-actions.png"), (await win.webContents.capturePage()).toPNG());
      await evaluate("document.querySelectorAll('.msg-actions').forEach(el => { el.style.opacity = ''; })");
      console.log("MESSAGE_ACTIONS ok");

      const rightClick = (sel, text) => evaluate(`(() => {
        const el = Array.from(document.querySelectorAll(${JSON.stringify(sel)})).find(n => n.textContent.includes(${JSON.stringify(text)}));
        if (!el) return false;
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 240, clientY: 340 }));
        return true;
      })()`);
      const setRename = value => evaluate(`(() => {
        const input = document.querySelector('.rename-input');
        if (!input) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        return true;
      })()`);
      assert.ok(await rightClick(".thread-item", "Explain this code"), "thread context menu opens");
      assert.ok(await evaluate("!!document.querySelector('.ctx-menu')"), "context menu visible");
      await delay(150);
      fs.writeFileSync(path.join(temp, "ctx.png"), (await win.webContents.capturePage()).toPNG());
      await clickText(".ctx-item", "Переименовать");
      await delay(80);
      assert.ok(await setRename("Мой чат"), "rename input committed");
      await delay(150);
      assert.ok((await evaluate("document.querySelector('.thread-list').textContent")).includes("Мой чат"));
      await rightClick(".thread-item", "Мой чат");
      await clickText(".ctx-item", "Цвет метки");
      await delay(60);
      fs.writeFileSync(path.join(temp, "ctx-sub.png"), (await win.webContents.capturePage()).toPNG());
      await clickText(".ctx-sub .ctx-item", "Роза");
      await delay(150);
      assert.ok(await evaluate("!!document.querySelector('.thread-dot')"), "thread color dot");
      await rightClick(".thread-item", "Мой чат");
      await clickText(".ctx-item", "В архив");
      await delay(150);
      assert.ok(await evaluate("!!document.querySelector('.archive-toggle')"), "archive section");
      assert.ok(!(await evaluate("document.querySelector('.thread-list').textContent")).includes("Мой чат"));
      await click(".archive-toggle");
      await delay(80);
      await rightClick(".thread-item", "Мой чат");
      await clickText(".ctx-item", "Вернуть из архива");
      await delay(150);
      await rightClick(".thread-item", "Мой чат");
      await clickText(".ctx-item", "Связать с проектом");
      await delay(60);
      await clickText(".ctx-sub .ctx-item", "Local (без проекта)");
      await delay(500);
      let stored = await evaluate("window.byteAI.loadThreads()");
      console.log("STORED_TITLES", JSON.stringify(stored.map(t => ({ title: t.title, projectPath: t.projectPath, color: t.color, archived: t.archived }))));
      assert.equal(stored.find(t => t.title === "Мой чат").projectPath, undefined);
      await rightClick(".thread-item", "Мой чат");
      await clickText(".ctx-item", "Связать с проектом");
      await delay(60);
      await clickText(".ctx-sub .ctx-item", "example-project");
      await delay(500);
      stored = await evaluate("window.byteAI.loadThreads()");
      assert.equal(stored.find(t => t.title === "Мой чат").projectPath, project);
      assert.equal(stored.find(t => t.title === "Мой чат").color, "rose");
      await rightClick(".thread-item", "Мой чат");
      await clickText(".ctx-item", "Удалить");
      await delay(80);
      assert.ok(await evaluate("!!document.querySelector('.modal')"), "delete confirm modal");
      await click(".modal-cancel");
      await delay(80);
      assert.ok((await evaluate("document.querySelector('.thread-list').textContent")).includes("Мой чат"));
      await rightClick(".project-item", "example-project");
      await clickText(".ctx-item", "Переименовать");
      await delay(80);
      assert.ok(await setRename("Проект Тест"));
      await delay(150);
      await rightClick(".project-item", "Проект Тест");
      await clickText(".ctx-item", "Цвет метки");
      await delay(60);
      await clickText(".ctx-sub .ctx-item", "Бирюза");
      await delay(200);
      const savedProjects = await evaluate("window.byteAI.loadProjects()");
      assert.equal(savedProjects[0].name, "Проект Тест");
      assert.equal(savedProjects[0].color, "teal");
      console.log("CONTEXT_MENUS ok");
      await click(".sidebar-settings");
      await delay(100);
      await clickText(".settings-nav nav button", "Внешний вид");
      await delay(100);
      assert.ok((await evaluate("document.querySelector('.settings-body').textContent")).includes("Акцентный цвет"));
      await evaluate("document.querySelectorAll('.set-dropdown .dropdown-trigger')[0].click()");
      await delay(50);
      await clickText(".dropdown-option", "Роза");
      await delay(50);
      assert.equal(await evaluate("document.documentElement.dataset.accent"), "rose");
      await evaluate("document.querySelectorAll('.set-dropdown .dropdown-trigger')[0].click()");
      await delay(50);
      await clickText(".dropdown-option", "Индиго");
      await delay(50);
      await evaluate("document.querySelectorAll('.set-dropdown .dropdown-trigger')[1].click()");
      await delay(50);
      await clickText(".dropdown-option", "Моноширинный");
      await delay(50);
      assert.equal(await evaluate("document.documentElement.dataset.font"), "mono");
      await evaluate("document.querySelectorAll('.set-dropdown .dropdown-trigger')[1].click()");
      await delay(50);
      await clickText(".dropdown-option", "Inter");
      await delay(50);
      await evaluate("document.querySelectorAll('.set-dropdown .dropdown-trigger')[2].click()");
      await delay(50);
      await clickText(".dropdown-option", "120%");
      await delay(100);
      assert.equal(await evaluate("JSON.parse(localStorage.getItem('byteai.settings')).scale"), 120);
      assert.equal(await evaluate("window.byteAI.getZoom()"), 1.2);
      await clickText(".settings-nav nav button", "Основные");
      await delay(100);
      await evaluate("document.querySelectorAll('.set-dropdown .dropdown-trigger')[0].click()");
      await delay(50);
      await clickText(".dropdown-option", "Deutsch");
      await delay(100);
      assert.equal(await evaluate("document.documentElement.lang"), "de");
      assert.ok((await evaluate("document.querySelector('.settings-body').textContent")).includes("Sprache der Oberfläche"), "settings translated to German");
      await evaluate("document.querySelectorAll('.set-dropdown .dropdown-trigger')[0].click()");
      await delay(50);
      await clickText(".dropdown-option", "中文");
      await delay(100);
      assert.equal(await evaluate("document.documentElement.lang"), "zh");
      await evaluate("document.querySelectorAll('.set-dropdown .dropdown-trigger')[0].click()");
      await delay(50);
      await clickText(".dropdown-option", "Русский");
      await delay(100);
      assert.equal(await evaluate("document.documentElement.lang"), "ru");
      await click(".settings-back");
      await delay(100);
      await evaluate("document.querySelector('#prompt').focus()");
      await delay(500);
      await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
      const shot = await win.webContents.capturePage();
      fs.writeFileSync(path.join(temp, "ui.png"), shot.toPNG());
      console.log("SCREENSHOT", path.join(temp, "ui.png"));
      await rightClick(".project-item", "Проект Тест");
      await clickText(".ctx-item", "Убрать из списка");
      await delay(80);
      await click(".modal-danger");
      await delay(200);
      assert.ok(!(await evaluate("document.querySelector('.project-list').textContent")).includes("Проект Тест"));
      console.log("PASS: onboarding+flags, AI-first greeting, message edit/copy/resend, context menus, projects, fonts, zoom, accents, languages, chat, persistence");
      completed = true;
      clearTimeout(watchdog);
      win.close();
    } catch (error) {
      console.error("TEST_FAILED", error.stack);
      clearTimeout(watchdog);
      completed = true;
      win.close();
      process.exitCode = 1;
    }
  });
});
app.on("will-quit", () => {
  if (!completed) process.exitCode = 1;
});
require("../electron/main.cjs");