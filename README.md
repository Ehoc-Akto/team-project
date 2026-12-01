# team-project

Учебный репозиторий практики с проектом **Byte AI Desktop** (`Codex AI Interface App`) — настольным приложением на Electron и React/TypeScript.

## Структура

- `src/` — интерфейс React/TypeScript.
- `electron/` — главный Electron-процесс.
- `public/` — публичные ресурсы приложения.
- `scripts/` — сборка и вспомогательные скрипты.
- `tests/` — автоматические и desktop-тесты.
- `docs/` — отчёты по практической работе.

## Роли команды

- Интегратор: Антон Гонтаренко
- Разработчик: Егор Друзякин
- Разработчик: Сохиб Абдурахмонов
- Разработчик: Никита Краснощеков
- Разработчик: Азизбек Холиков

## Запуск

```powershell
npm install
npm run dev
```

Для запуска собранного Electron-приложения:

```powershell
npm run build:renderer
npm start
```

`build:renderer` использует относительные пути ресурсов, необходимые для загрузки
интерфейса из `file://` в Electron. Обычный `npm run build` предназначен для веб-сборки.

Для проверки интерфейса:

```powershell
node scripts/test-desktop.cjs
```

#### Файлы задания 10

- `task10-cpp.cpp` — исходный код учебной C++-программы для отладочного задания.
- `task10-cpp.exe` — скомпилированный исполняемый файл этой программы.
- `gdb-task10.txt` — команды GDB для точки останова и просмотра переменных.
- `docs/task-10-debugger-disassembler.md` — полный отчёт отладчика и дизассемблирования.
- `docs/screenshots/` — сохранённые доказательства проверок.

## Скриншоты Byte AI

### 1. Приветствие и имя

![Шаг 1 — приветствие и ввод имени](docs/screenshots/byte-ai/01-onboarding-welcome.png)

### 2. Цвет акцента

![Шаг 2 — выбор цвета акцента](docs/screenshots/byte-ai/02-accent-color.png)

### 3. Папка проекта

![Шаг 3 — выбор папки проекта](docs/screenshots/byte-ai/03-project-folder.png)

### 4. Специализация ИИ

![Шаг 4 — выбор специализации ИИ](docs/screenshots/byte-ai/04-ai-focus.png)

### 5. Дополнительная настройка

![Шаг 5 — дополнительные настройки интерфейса](docs/screenshots/byte-ai/05-extra-customization.png)

### 6. Главное окно Byte AI

![Шаг 6 — главное окно Byte AI](docs/screenshots/byte-ai/06-main-screen.png)
