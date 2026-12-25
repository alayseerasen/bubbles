# Подключение Neon к Bubbles через Cloudflare Pages

Это начальная проверка соединения с Neon. Она **не заменяет Supabase** и пока не переносит таблицы, авторизацию, realtime или файлы.

## 1. Создать базу Neon

1. Откройте https://console.neon.tech/ и создайте проект.
2. В проекте нажмите **Connect**.
3. Выберите нужные Branch, Database и Role.
4. Включите **Connection pooling** и скопируйте pooled connection string (в имени хоста обычно есть `-pooler`).
5. Не вставляйте строку подключения в HTML/JS, GitHub или публичные сообщения. В ней есть пароль.

## 2. Добавить секрет в Cloudflare Pages

1. Откройте Cloudflare Dashboard → **Workers & Pages** → проект Bubbles.
2. Откройте **Settings → Variables and Secrets**.
3. Добавьте секрет с именем `DATABASE_URL`.
4. В качестве значения вставьте pooled connection string из Neon.
5. Добавьте его для Production (и Preview, если используете preview deployments), сохраните настройки.
6. Запустите новое развертывание проекта, чтобы функция получила секрет.

## 3. Опубликовать файлы

Добавьте `functions/`, `package.json`, `.gitignore` и `NEON_SETUP.md` в корень репозитория Bubbles — рядом с `index.html` и папками `js/` и `css/`. Сделайте commit/push в GitHub. Cloudflare Pages должен собирать проект из этой же корневой папки.

Для статического проекта оставьте Build command `exit 0`, а Build output directory укажите `.`.

## 4. Проверить подключение

Откройте `https://ВАШ-ДОМЕН/api/neon-check`.

- `{"ok":true,"service":"neon"}` — Cloudflare Function подключилась к Neon.
- `DATABASE_URL_NOT_CONFIGURED` — секрет не добавлен в нужном окружении или проект ещё не перезапущен.
- `DATABASE_CONNECTION_FAILED` — проверьте, что строка скопирована целиком, выбран правильный проект/роль и используется pooled connection string.

Проверочный endpoint выполняет только `SELECT 1`; он не читает и не изменяет пользовательские данные.

## Важно о текущей архитектуре Bubbles

На данный момент приложение продолжает использовать Supabase для Auth, таблиц, Realtime и Storage. Успешная проверка Neon подтверждает только доступ Cloudflare Function к базе Neon. Чтобы перенести Bubbles полностью, отдельно нужно спроектировать авторизацию и права доступа, перенести схему и данные PostgreSQL, переписать обращения `sb.from(...)`, заменить Realtime и Supabase Storage, а затем протестировать миграцию. Не удаляйте старый Supabase-проект, пока перенос не завершён и не проверен.
