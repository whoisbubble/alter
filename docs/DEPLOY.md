# Эксплуатация ALTER

Для сайта `https://bostoncrew.ru` используйте [инструкцию запуска](PRODUCTION.md) и [проверки выпуска](RELEASE_CHECKLIST.md). При сборке на том же VPS стартовый ориентир — **4 vCPU, 8 ГБ оперативной памяти и 80 ГБ NVMe**. Уточните размер по результатам нагрузки. В [инструкции для GitHub и VPS](GITHUB_VPS.md) описаны выбор коммита и отдельная проверка через SSH без внешних ключей.

## Как выбрать конфигурацию

- **Сайт.** [Скрипт запуска](../infra/production.sh) читает `.env` и выбирает файлы Compose для проекта `alter-production` с отдельными томами. В режиме `proxy` Caddy слушает на `127.0.0.1:3300` за существующим HTTPS-сервером. Сохраните прежние вебхуки. ALTER принимает только `POST /webhooks/platega`. Режим `direct` подходит, когда весь домен обслуживает ALTER. Он публикует порты 80 и 443.
- **Разработка.** Команды `docker compose` ниже относятся к [локальной конфигурации](../compose.yaml) с `APP_ENV=development` и вымышленными данными. Она использует оптимизированную сборку Next.js с `output: standalone`. В базовой конфигурации ни один процесс Go не обращается к платёжным системам или DeepSeek. В [отдельном режиме](INTEGRATIONS.md#deepseek) выход в сеть из процессов Go получает только worker. Для проверки используйте отдельную копию проекта без рабочего `.env`.

## Локальные сервисы

| Компонент | Назначение и доступ |
|---|---|
| Caddy 2.11.9 | Единственный опубликованный порт `127.0.0.1:3000`. Переменная `ALTER_PORT` меняет только порт хоста. Внутренние адреса фиксированы. Принимает Host localhost и 127.0.0.1. |
| Next.js | Порт 3000 внутри сети. Работает от пользователя node. Получает внутренний адрес API и домен для карточек и метаданных `CARD_DOMAIN=bostoncrew.ru`. |
| API | Go, порт 8080. Caddy направляет `/api/v1/*` и `/webhooks/*` с сохранением пути. Сессии и проверки прав остаются на сервере. |
| Worker | Тот же Go-модуль, без открытых портов. Healthcheck проверяет наличие процесса. Для фактического прогресса нужен контроль очереди. |
| PostgreSQL 17.12 | Внутренняя сеть, том `pg-data`. Два самостоятельных тома с паролями приложения и мигратора. Пароли создаются один раз и переживают пересборку. |
| Migrate | Одноразовый запуск goose, импорта JSON и [выдачи прав](../infra/grant.sql). Ключ мигратора доступен только PostgreSQL и контейнеру миграций. |

Сеть `private` изолирована. В сеть `edge` входит только Caddy. Отдельные роли `alter_migrate` и `alter_app` создаются при первом запуске PostgreSQL. Изменения `infra/init.sql` не применяются к существующему тому автоматически. При добавлении таблиц проверьте `infra/grant.sql`. Для изменения существующей схемы используйте следующую миграцию goose. Не удаляйте пароли из томов отдельно от БД.

## Проверка запуска и перезапуска

Выполняйте команды в каталоге с `compose.yaml`. Примеры ниже используют локальный порт 3000 и доступ к Docker. Для закрытого VPS используйте те же порт и имя проекта, что и при [запуске через SSH](GITHUB_VPS.md#проверка-через-ssh-без-ключей), во всех командах Compose. Оставьте `compose.dev.yaml` для локальной разработки.

```sh
docker compose config --quiet
docker compose -f compose.yaml -f compose.dev.yaml config --quiet
docker compose up --build -d
docker compose ps --all
curl -fsS http://localhost:3000/api/v1/healthz
curl -fsS http://localhost:3000/api/v1/readyz
curl -fsS http://localhost:3000/api/v1/research/sources
docker compose exec postgres psql -U postgres -d alter -c "SELECT max(version_id) FROM goose_db_version WHERE is_applied"
docker compose exec postgres psql -U postgres -d alter -c "SELECT status, count(*), min(run_at) FROM jobs GROUP BY status"
```

`healthz` показывает доступность API, `readyz` проверяет подключение к БД. Для проверки восстановления остановите `docker compose stop worker` в изолированном тестовом проекте, отправьте анкету с вымышленными данными и убедитесь, что задание стало `queued`. Выполните `docker compose start worker` и проверьте единственный результат. Если процесс остановился после захвата, дождитесь истечения аренды, проверьте повтор и отсутствие дубликатов. В случае ошибки схемы изучите `docker compose logs --tail=80 migrate`. Не публикуйте логи или переменные окружения.

Команда `node infra/smoke.mjs` проверяет доступность трёх маршрутов, непустой seed и p95 времени ответа на 48 локальных запросов при 12 клиентах. Она читает только публичные данные. Для другого порта задайте `TEST_ORIGIN`. Такой прогон не проверяет генерацию и не подтверждает производительность VPS.

[GitHub Actions](../.github/workflows/ci.yml) готовит отдельный PostgreSQL, повторно применяет миграции и импорт, запускает проверки Go, TypeScript, Docker Compose и Playwright. Публикации образов и деплоя в этом процессе нет. Перед установкой проверьте успешный запуск для выбранного коммита. На целевом VPS отдельно проверьте перезапуск с сохранением томов.

## Резервирование и пробное восстановление

**Рабочая база.** Создавайте копию через [скрипт резервирования](../infra/backup-production.sh) по [инструкции для сайта](PRODUCTION.md). Обычная команда `docker compose exec` из примера ниже обращается к локальному проекту. Утвердите срок и место хранения, права доступа, допустимую потерю данных и время восстановления. Для проверки используйте изолированный сервер без исходящих подключений. Не передавайте туда рабочие ключи приложений.

**База разработки.** Пример ниже создаёт локальную копию в закрытом терминале Bash. Нужны `age` и открытый ключ получателя в `AGE_RECIPIENT`. Приватный ключ храните отдельно.

```bash
set -euo pipefail
umask 077
: "${AGE_RECIPIENT:?set a public age recipient}"
mkdir -p .local/backups
archive=".local/backups/alter-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
docker compose exec -T postgres pg_dump -U postgres -d alter -Fc --no-acl --no-owner \
  | age -r "$AGE_RECIPIENT" -o "$archive"
(
  cd "$(dirname "$archive")"
  filename="$(basename "$archive")"
  sha256sum "$filename" >"$filename.sha256"
  sha256sum -c "$filename.sha256"
)
```

Перенесите архив и файл контрольной суммы на отдельный защищённый хост. Для пробного восстановления используйте отдельный экземпляр Compose той же версии. Запустите в нём только PostgreSQL. Положите оба файла в `.local/backups` относительно его каталога. Следующие команды работают с этим экземпляром, включая восстановление копии рабочего сайта. Задайте переменную `archive` с относительным путём к архиву и `AGE_IDENTITY` с путём к файлу закрытого ключа на этом хосте.

```bash
set -euo pipefail
: "${archive:?set the archive path}"
: "${AGE_IDENTITY:?set the private key file path}"
( cd "$(dirname "$archive")" && sha256sum -c "$(basename "$archive").sha256" )
restore_db="alter_restore_$(date -u +%Y%m%d%H%M%S)"
docker compose exec -T postgres createdb -U postgres -O alter_migrate "$restore_db"
age -d -i "$AGE_IDENTITY" "$archive" \
  | docker compose exec -T postgres pg_restore -U postgres --role=alter_migrate \
      --no-acl --no-owner --exit-on-error --single-transaction -d "$restore_db"
docker compose exec -T postgres psql -U postgres -d "$restore_db" \
  -c "SELECT count(*) FROM research_sources" \
  -c "SELECT status, count(*) FROM jobs GROUP BY status"
```

До подключения приложений восстановите права на схему и таблицы, проверьте последнюю версию goose и сверьте удаления, согласия и платежи, поступившие после снимка. Отзовите старые сессии и коды входа. Приложение не ведёт независимый журнал удалений. Заранее определите, как при восстановлении исключить возврат удалённых профилей. Не запускайте API или worker против восстановленной базы с рабочими ключами. API сам запускает сверку платежей, а worker подбирает незавершённые задания.

## Проверки на сервере

1. Сверьте [почту](EMAIL.md), [платежи и возвраты](PLATEGA.md), [обработку данных](SECURITY_PRIVACY.md) и ограничения провайдеров. При компрометации ключа отзовите его у провайдера, замените в закрытом хранилище, пересоздайте затронутые контейнеры и проверьте работу интеграции.
2. На вымышленных анкетах измерьте p95 времени ответа, потребление памяти, загрузку CPU, диска, число соединений и возраст очереди. Начните с 10–30 активных посетителей, затем проверьте ожидаемую нагрузку рекламной кампании. Исключите незапланированные письма, платежи и расходы на генерацию.
3. Следите за свободным местом, ответами 5xx, зависшими заданиями, возрастом снимков и ошибками оплаты. При регрессии остановите запись и обработку заданий, сохраните состояние и оцените совместимость схемы с предыдущей версией. Если схема несовместима, подготовьте исправляющую миграцию или проверенное восстановление в новую базу. Перед возобновлением продаж сверьте журнал с провайдером.

Справочные материалы включают [порядок запуска Compose](https://docs.docker.com/compose/how-tos/startup-order/), [проверку конфигурации](https://docs.docker.com/reference/cli/docker/compose/config/), [прокси Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy), [сборку Next.js standalone](https://nextjs.org/docs/app/api-reference/config/next-config-js/output) и [PostgreSQL в Docker](https://hub.docker.com/_/postgres).
