# Розгортання й публікація оновлень

## Розгорнути з нуля
1. Supabase-проєкт: виконати SQL-файли з кореня репозиторію (таблиці модулів), потім з `test/_docs/sql/`: `req_speed.sql`, `security_fix1.sql`, `security_fix2.sql`, `stage2.sql`, `radar_cache.sql`.
   Auth → вимкнути реєстрацію (Allow new users to sign up = off). Додати співробітників у `staff`.
2. Edge Functions з `bot/*.ts`, секрети — у Secrets.
3. GitHub Pages: репозиторій → Settings → Pages → гілка `main`, корінь.
4. У `config.js` — URL проєкту й **публічний anon-ключ** (не service role!).

## Як публікувати зміну в ТЕСТ
```bash
# 1. змінити вихідні файли в test/ (не m/)
FURA_NODE_BIN=/шлях/до/node_modules/.bin python3 test/_tools/build-min.py   # збірка m/
node test/_tools/check.mjs                                                 # має бути «УСЕ ГАРАЗД»
git add test && git commit -m "ТЕСТ: що змінено"
git fetch origin main && git rebase origin/main && git push origin HEAD:main
```
- GitHub сам публікує за 1–2 хв (Actions → pages-build-deployment). Автоперевірку запускати вручну перед кожним push (GitHub Actions поза /test/ — лише з погодження).
- Після публікації: зачекати 1–2 хв і Cmd + Shift + R.
- Якщо публікація «висить» (in progress deployment) — порожній коміт і push запускають її знову.

## Перенесення ТЕСТ → робоча CRM (лише з погодження власника)
1. Резервна гілка поточної робочої версії: `git branch backup/prod-before-<дата> origin/main` → push.
2. Перевірити, що в корені не з'явилось змін, яких немає в ТЕСТ (`git log -- . ':!test' ':!test2'` після останнього злиття).
3. Спершу викласти копію в `/next/` і дати власнику перевірити.
4. Скопіювати `test/` у корінь, **зберігши** файли, яких немає в ТЕСТ (`agents.html`, `truck.html`, `furik.js`, `helper.js`, `assistant.*`),
   прибрати смужку «🧪 ТЕСТ», шляхи `/test/` → корінь, назву кешу service worker.
5. Зібрати, перевірити, опублікувати; пройтися по всіх розділах.

## Відкат
- ТЕСТ: `git revert <коміт>` → push (1–2 хв).
- Робоча: повернути файли кореня з резервної гілки (`git checkout backup/prod-before-<дата> -- . ':!test' ':!test2'`) → коміт → push.
- Наявні резервні гілки: `backup/test-before-merge-2026-12-21`, `backup/prod-before-test2-2026-12-21`.

## Версії
Номер збірки — `<meta name="fura-build">` у workspace.html (хеш вмісту). Кожен файл підключається з `?v=<хеш>`, тому браузер завжди бере свіжий.
