# ALTER на VPS

[Репозиторий](https://github.com/whoisbubble/alter) содержит исходники и проверки. В этом руководстве закрытая сборка запускается из конкретного коммита. Владелец открывает её через SSH по `http://localhost:3300`. Используйте вымышленные ответы. Для тестовой покупки ключи провайдеров не нужны.

Для рекламы откройте [отдельное руководство](CAMPAIGN.md). Бесплатный расчёт можно разместить на действующем хостинге в каталоге `2027/`. Для него не нужны VPS, PostgreSQL и ключи.

## 1. Выберите сервер

Для закрытой проверки подойдёт VPS с 2 vCPU, 4 ГБ памяти и 50 ГБ NVMe. Для сборки на сервере и подготовки к запуску с посетителями лучше начать с 4 vCPU, 8 ГБ и 80 ГБ NVMe, архитектуры x86-64 и отдельного публичного IPv4. Оставьте место под сборку, предыдущую версию и данные PostgreSQL. Храните резервные копии вне этого VPS. GPU не требуется. Эти размеры предстоит проверить нагрузочным тестом.

## 2. Проверьте версию

Откройте [Actions → ALTER checks](https://github.com/whoisbubble/alter/actions/workflows/ci.yml). Найдите успешную проверку ветки `main` для события `push`, убедитесь, что оба задания прошли. Скопируйте со страницы коммита полный SHA из 40 символов. Сборка в Actions проверяет проект, развёртывание выполняется отдельно.

Для закрытой репетиции оставьте DNS и обработчики `bostoncrew.ru` как есть. В шаге 4 Compose займёт только локальный порт 3300 нового VPS. О том, как сохранить адреса вебхуков, см. раздел 7.

## 3. Подготовьте VPS

Подойдёт чистая Ubuntu Server 24.04 LTS с SSH по ключу и пользователем `deploy` с правами sudo. Сверьте отпечаток SSH сервера с панелью провайдера. Разрешите входящие подключения только по SSH со своего адреса, включая правила IPv6. Порты сайта и БД оставьте закрытыми. Работайте в Bash.

Установите [Docker Engine и Compose из репозитория Docker](https://docs.docker.com/engine/install/ubuntu/). Эти команды рассчитаны на выпуск `noble` без прежней установки Docker.

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git age
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: noble
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker version
sudo docker compose version
mkdir -p "$HOME/alter/releases"
```

Проверьте версию сервера Docker. Требуется 28.0.0 или новее из-за [особенности публикации портов на localhost в старых версиях](https://docs.docker.com/engine/network/port-publishing/).

### Получите исходники одним способом

Для закрытого GitHub создайте отдельный [ключ только для чтения](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys) на VPS.

```bash
install -m 700 -d "$HOME/.ssh"
ssh-keygen -t ed25519 -C "ALTER VPS read only" -f "$HOME/.ssh/alter-github"
cat "$HOME/.ssh/alter-github.pub"
```

Скопируйте только строку из `.pub` в **Settings → Deploy keys → Add deploy key**. Оставьте **Allow write access** выключенным. При первом подключении сверьте [отпечаток GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints).

```bash
git clone --branch main --single-branch \
  --config "core.sshCommand=ssh -i $HOME/.ssh/alter-github -o IdentitiesOnly=yes" \
  git@github.com:whoisbubble/alter.git "$HOME/alter/source"
```

Для публичного GitHub достаточно одной команды без ключа.

```bash
git clone --branch main --single-branch https://github.com/whoisbubble/alter.git "$HOME/alter/source"
```

## 4. Соберите проверенный коммит

На VPS используйте отдельную папку и [имя проекта Compose](https://docs.docker.com/compose/how-tos/project-name/) для каждого SHA. У каждой сборки будут свои тома PostgreSQL и пароли. Ниже нужен полный хеш из шага 2, а не хеш локальной разработки до упаковки ZIP. Если команда завершилась ошибкой, исправьте причину перед продолжением.

```bash
(
  set -euo pipefail
  umask 022
  cd "$HOME/alter/source"
  git fetch origin main
  read -r -p "Проверенный SHA из GitHub: " rev </dev/tty
  test "$rev" = "$(git rev-parse origin/main)"
  port=3300
  release="$HOME/alter/releases/$rev"
  mkdir "$release"
  git archive "$rev" | tar -xf - -C "$release"
  cd "$release"
  test ! -e .env
  printf 'ALTER_PORT=%s\nCOMPOSE_PROJECT_NAME=alter-demo-%s\n' "$port" "$rev" > .env
  sudo docker compose config --quiet
  sudo docker compose up -d --build
  sudo docker compose ps --all
  sudo docker compose port caddy 8080
)
```

Сверьте привязку Caddy с `127.0.0.1:3300`. Дождитесь `healthy` у postgres, api, worker, web и caddy. Контейнер migrate должен завершиться с кодом 0. Войдите в папку релиза для дальнейших проверок. Замените `ПОЛНЫЙ_SHA` на хеш сборки.

```bash
cd "$HOME/alter/releases/ПОЛНЫЙ_SHA"
sudo docker compose ps --all
curl -fsS http://localhost:3300/api/v1/healthz
curl -fsS http://localhost:3300/api/v1/readyz
sudo docker compose exec -T postgres psql -U postgres -d alter \
  -c 'SELECT version_id, is_applied FROM goose_db_version ORDER BY id DESC LIMIT 1' \
  -c 'SELECT count(*) FROM research_sources'
```

Ожидаются успешные ответы HTTP, применённая миграция 005 и непустой каталог исследований. При сбое смотрите локально `sudo docker compose logs --tail=80 migrate api worker web caddy`. Если каталог релиза уже создан, вернитесь в него, сверьте `.env` и повторите [сборку и запуск](https://docs.docker.com/reference/cli/docker/compose/up/) командой `sudo docker compose up -d --build`. Избегайте публикации логов и полного вывода конфигурации.

## 5. Проверьте через SSH

Откройте на компьютере отдельный PowerShell. Подставьте имя пользователя и адрес VPS. Оставьте [SSH-туннель](https://man.openbsd.org/ssh.1) открытым на время теста.

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:3300:127.0.0.1:3300 deploy@VPS_HOST
```

В другом окне PowerShell запустите проверку из корня отправленного проекта. Для неё подойдёт Node.js 24, как в CI.

```powershell
$env:TEST_ORIGIN = 'http://localhost:3300'
node infra/smoke.mjs
Remove-Item Env:TEST_ORIGIN
```

Скрипт читает главную, готовность API и каталог исследований. В результате будет 48 запросов и p95 с учётом туннеля. Для проверки записи откройте **http://localhost:3300** в отдельном профиле браузера. Адрес важен для проверки `Origin`, а cookie у разных портов localhost могут совпадать.

1. Пройдите вход и согласия. Введите «Работаю в продажах. Хочу перейти в аналитику».
2. Проверьте цель, запустите разбор и дождитесь результата. Скачайте PNG и откройте файл.
3. Подтвердите тестовый заказ, проверьте доступ к отчёту после обновления страницы. Удалите тестовый профиль.
4. Закройте туннель сочетанием Ctrl+C. Контейнеры продолжат работу. Для остановки выполните на VPS `sudo docker compose stop` в папке релиза.

### Подключение DeepSeek

В папке релиза `chmod 600 .env`, затем `nano .env`. Добавьте ключ и параметры из [инструкции](INTEGRATIONS.md#deepseek). Используйте оба файла Compose и `sudo docker compose`, как при первом запуске. Пример проверки без вывода переменных окружения приведён ниже.

```bash
sudo docker compose -f compose.yaml -f compose.deepseek.yaml config --quiet
sudo docker compose -f compose.yaml -f compose.deepseek.yaml up -d --build
sudo docker compose -f compose.yaml -f compose.deepseek.yaml ps
```

Проверьте на вымышленной истории, что галочка DeepSeek изначально снята. Выбор провайдера может расходовать его баланс. Ключ и настройки не переносятся в следующую папку релиза автоматически.

## 6. Обновление и откат

Сохраните старый SHA, порт и папку. Сделайте [зашифрованную копию БД](DEPLOY.md#резервирование-и-пробное-восстановление), если тестовые данные нужны. Проверьте свободное место и память. После следующего push и успешных проверок сравните версии на VPS.

```bash
cd "$HOME/alter/source"
git fetch origin main
git diff --name-status СТАРЫЙ_SHA origin/main
df -h
free -h
```

Повторите шаги 4–5 с новым SHA и свободным портом, например `3301` вместо `3300` во всех командах, в обоих концах туннеля и в браузере. На маленьком сервере заранее остановите старый проект. Новая версия стартует с пустой БД и импортирует каталог. Перенос анкет и заказов между версиями этот способ не проверяет.

Если новая версия работает, остановите старую в её папке. Для отката замените оба SHA в командах ниже и вернитесь к порту предыдущего релиза.

```bash
(
  set -eu
  cd "$HOME/alter/releases/НОВЫЙ_SHA"
  sudo docker compose stop
  cd "$HOME/alter/releases/СТАРЫЙ_SHA"
  sudo docker compose up -d --no-build
  sudo docker compose ps --all
)
```

Повторите проверки готовности и сценарий через старый туннель. Сохраните оба набора томов и старые образы до приёмки. [`docker compose down -v` удаляет тома](https://docs.docker.com/reference/cli/docker/compose/down/), включая БД и пароли. При обновлении с сохранением данных нужны отдельная репетиция миграции на копии и проверенное восстановление.

## 7. Переход на https://bostoncrew.ru

Единый публичный адрес проекта — `https://bostoncrew.ru`. Главная использует его в canonical и Open Graph. Карточки используют то же имя хоста. За это отвечает `CARD_DOMAIN=bostoncrew.ru`. В закрытом режиме `PUBLIC_APP_URL` остаётся локальным. Установка доменного имени в эту переменную заблокирует запуск закрытой версии.

1. До изменений запишите действующие DNS-записи A и AAAA, сохраните конфигурацию HTTPS и составьте перечень точных путей вебхуков, их обработчиков и зависимостей. Не изменяйте обработчики почты и посторонних приложений.
2. Если вебхуки уже принимаются, проще оставить внешний прокси на прежнем месте. После готовности production подключите сайт к нему через закрытую сеть. Сохраните существующие обработчики на их точных путях. Нельзя передать весь префикс `/webhooks/` закрытой сборке ALTER.
3. Для сайта зарезервированы `/`, `/app`, `/card`, `/research`, `/legal/*`, ресурсы Next.js и `/api/v1/*`. Если существующая служба занимает такой путь, сначала согласуйте маршрутизацию. Браузер и API должны использовать один origin.
4. [Планируемые адреса событий](INTEGRATIONS.md) требуют проверки подписи, повторной доставки без двойного исполнения и сохранения события в БД. Убедитесь с тестовыми событиями поставщиков, что для каждого пути работает нужный обработчик. DNS управляет именем целиком, отдельные пути различает HTTP-прокси.
5. Если решите переносить и точку входа, заранее подготовьте сертификат, проверьте обе версии IP и сохраните старый сервер и конфигурацию для возврата. Меняйте DNS после проверки всех путей. Затем проверьте доставку тестовых событий повторно.

### Ограничения текущей версии

[Конфигурация Go](../backend/internal/config/config.go) разрешает только development и test, локальный HTTP и разбор по правилам по умолчанию. Внешний краткий разбор доступен в отдельной конфигурации. Флаги платежей блокируют запуск. Caddy ограничивает адреса и не обслуживает публичный HTTPS. Не публикуйте закрытую сборку через внешний прокси или публичный туннель.

До внешнего пилота нужна отдельная серверная конфигурация с HTTPS, реальным входом и отключёнными маршрутами локальной проверки, проверка правил обработки данных, мониторинг, нагрузочные тесты и репетиция восстановления. До продаж нужны проверенные события оплаты, возвраты, чеки и согласование владельца. Подробности в [инструкции по эксплуатации](DEPLOY.md) и [списке проверок](RELEASE_CHECKLIST.md).
