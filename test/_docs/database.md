# База даних (Supabase / Postgres)

> Одна база для робочої CRM і всіх тестових копій. Будь-яка зміна — **лише додавальна й сумісна** (нові таблиці, колонки, функції),
> виконується власником вручну: Supabase → SQL Editor → New query → вставити → Run. SQL-файли — у корені репозиторію (`*.sql`), SQL модернізації (етапи 1–6) — у `_docs/sql/`.

## Основні таблиці
| Таблиця | Що зберігає | Примітки |
|---|---|---|
| `staff` | Співробітники: ПІБ, пошта, телефон, Telegram, `role`/`roles`, `active` | Вхід дозволено лише активним; `is_active_staff()` — основа правил доступу |
| `requests` | Запити клієнтів (Запит → Відповідь → В роботі → Виконано / Відмова) | `updated_at` + тригер `fura_touch_updated_at` |
| `request_messages` | Переписка в запиті | видно лише по видимих запитах |
| `deals` | Угоди (поля як у BAF), маржа, файли | `updated_at` + тригер |
| `trips`, `trip_events`, `trip_positions`, `trip_docs` | Рейси, події, GPS, документи | доступ — відповідальним і керівнику |
| `leads` (+ подання `leads_dir`) | Ліди продажів | Sales бачать лише свої (і спільні — co-sales) |
| `carriers` | Реєстр перевізників (ЄДРПОУ, контакти, напрямки, `group_id` — пов'язані компанії) | |
| `carrier_routes` | Митні напрямки перевізників (країна, кордони, міста, номери тягачів) | основа прогнозу Радару й автопідбору |
| `carrier_bids`, `carrier_feedback`, `carrier_activity`, `carrier_goods`, `carrier_free` | Ставки, відгуки, активність, вантажі, вільні авто | |
| `my_requests` | Блокнот логіста | |
| `echerha_queue`, `echerha_sync`, `echerha_passed`, `echerha_hist`, `echerha_checkpoints`, `echerha_watch` | «Черга» на кордоні: знімки, хто проїхав, історія, пункти, стеження | наповнює Edge Function `fura-echerha` |
| `radar_passed_cache` | Зведення «проїхали» за 60 днів, один рядок на тягач | етап 6; оновлює `radar_cache_refresh()` |
| `lardi_*` | Моніторинг Lardi (вантажі, авто, напрямки, запуски, пауза, блок-лист) | лише офіційний API |
| `rop_tasks`, `rop_reports`, `rop_settings` | Задачі й звіти РОПа, пороги (норма відповіді логіста) | |
| `dispatch_runs`, `dispatch_events`, `dispatch_settings` | Автопідбір перевізників | |
| `portal_accounts`, `portal_messages`, `portal_tokens`, `portal_log` | Кабінети клієнта й перевізника | доступ лише через `fura-portal` |
| `mail_*`, `staff_mailboxes`, `sales_*` | Пошта, контакти, підписи, AI-продажі | скриньку бачить лише власник |
| `comm_*`, `broadcast*` | Переписка з клієнтами, Viber-розсилки | |
| `geo_places`, `fuel_prices`, `fav_carriers`, `client_errors` | Довідник місць, ціни пального, обрані перевізники, журнал помилок браузера | |

## Функції (RPC), які викликає сайт
`fura_norms()` — норми (години) для правил підрахунку · `pin_status`, `set_my_pin`, `check_my_pin` — PIN ·
`radar_passed(p_days)` — старий спосіб для Радару (замінено зведенням) · `notebook_owners`, `lead_find_duplicate`, `registry_match`,
`rotate_trip_code`, `close_stale_trips`.

## Фонові задачі (pg_cron)
| Задача | Коли | Що робить |
|---|---|---|
| `fura-radar-cache` | кожні 10 хв | `radar_cache_refresh()` — оновлює лише змінені рядки зведення Радару |
| `fura-cleanup` | щодня 03:13 | чистить журнали cron і http-відповіді |
| Lardi, ROP, пошта, push | за розкладами з `lardi_schedule.sql`, `rop.sql`, `mail_push.sql` | |
Перелік чинних задач: `select jobname, schedule, active from cron.job;`

## Правила доступу (етап 1)
- Роль `anon` не має прав на таблиці, послідовності й функції (`security_fix1.sql`).
- На 45 таблицях — обмежувальне правило `fura_staff_only`: лише `is_active_staff()` (`security_fix2.sql`).
- Службові функції обслуговування — лише `service_role`.
- `service_role`-ключ живе тільки в Supabase Secrets і Edge Functions, ніколи в коді сайту чи в SQL cron.
- Нові таблиці: `enable row level security` + правило читання через `is_active_staff()`; змінює лише база або Edge Function.
