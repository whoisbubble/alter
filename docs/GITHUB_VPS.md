# Из GitHub на VPS

Для запуска ALTER на `bostoncrew.ru` сначала выберите проверенную версию проекта и получите её на сервере. Затем настройте [рабочий сайт](PRODUCTION.md). Если хотите пройти сценарий до подключения провайдеров, в конце этой инструкции есть [закрытый запуск через SSH](#проверка-через-ssh-без-ключей).

## 1. Выберите сервер

Для сборки и запуска на одном VPS ориентиром служат **4 vCPU, 8 ГБ оперативной памяти и 80 ГБ NVMe**, Ubuntu Server 24.04 LTS x86-64. GPU не требуется. Размеры уточните по результатам нагрузочной проверки до покупки рекламы. Заранее отведите место для базы и предыдущей версии приложения. Для зашифрованных резервных копий выберите отдельное хранилище.

Если у вас уже есть сервер с HTTPS и вебхуками на `bostoncrew.ru`, сначала сохраните его настройки и список действующих путей. Приведённая ниже схема предполагает, что текущий прокси работает на том же VPS, что и ALTER. Если это разные машины, см. [варианты подключения](PRODUCTION.md#3-выбрать-режим-входа). Саму [страницу для рекламы](CAMPAIGN.md) можно разместить отдельно на статическом хостинге.

## 2. Проверьте коммит в GitHub

Откройте [Actions → ALTER checks](https://github.com/whoisbubble/alter/actions/workflows/ci.yml). Найдите запуск для события `push` в ветке `main`. Дождитесь успеха всех заданий и скопируйте полный SHA коммита из 40 символов.

В [рабочем процессе](../.github/workflows/ci.yml) проверяются миграции и тесты Go с PostgreSQL, сборка интерфейса и сценарии в Chromium. Этапы `Validate production ingress` и `Smoke test isolated production services` проверяют маршруты Caddy, запуск в режиме production с синтетическими настройками и восстановление базы. Письма и платежи реальных провайдеров проверяют отдельно. Автоматического развёртывания на VPS в этом процессе нет.

## 3. Подготовьте VPS

Подключитесь по SSH с ключом, сверьте отпечаток сервера с панелью провайдера и работайте под обычным пользователем с правом `sudo`. Ограничьте вход по SSH своими адресами, включая IPv6. Не открывайте наружу PostgreSQL, API и внутренний HTTP-порт. На сервере с существующими вебхуками сохраните текущие правила доступа к HTTPS.

На чистой Ubuntu установите [Docker Engine и плагин Compose](https://docs.docker.com/engine/install/ubuntu/) из официального репозитория Docker. При существующей установке сначала проверьте версии и запущенные сервисы. Нужны Engine от 28.0.0 из-за [публикации портов на loopback](https://docs.docker.com/engine/network/port-publishing/) и Compose от 2.24.4 с [поддержкой !override](https://docs.docker.com/reference/compose-file/merge/). Остальные команды выполняйте в Bash.

```bash
sudo apt-get update
sudo apt-get install -y git curl jq openssl age
sudo docker version
sudo docker compose version
sudo docker ps
```

## 4. Получите исходники

Выберите один способ. На первом запуске каталог `$HOME/alter` должен быть свободен. Если в нём уже есть старый релиз или резервная копия, сохраните его и выберите для новой копии другой путь. При обновлении действующей установки вместо повторного клонирования используйте [порядок обновления](PRODUCTION.md#6-резервирование-обновление-и-откат).

### Закрытый репозиторий

Создайте на VPS отдельный [ключ только для чтения](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys). Если файл ключа уже есть, сначала выясните, где он используется.

```bash
install -m 700 -d "$HOME/.ssh"
ssh-keygen -t ed25519 -C "ALTER VPS read only" -f "$HOME/.ssh/alter-github"
cat "$HOME/.ssh/alter-github.pub"
```

Скопируйте только строку из `.pub` в **Settings → Deploy keys → Add deploy key**. Оставьте **Allow write access** выключенным. При первом подключении сверьте [отпечаток GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints).

```bash
git clone --branch main --single-branch \
  --config "core.sshCommand=ssh -i $HOME/.ssh/alter-github -o IdentitiesOnly=yes" \
  git@github.com:whoisbubble/alter.git "$HOME/alter"
```

### Открытый репозиторий

```bash
git clone --branch main --single-branch https://github.com/whoisbubble/alter.git "$HOME/alter"
```

### Сверка SHA

Следующие команды проверяют, что коммит есть в истории `origin/main`, и оставляют выбранную версию в рабочем каталоге. При ошибке остановитесь и проверьте адрес репозитория, SHA и состояние файлов.

```bash
cd "$HOME/alter"
(
  set -euo pipefail
  git fetch origin main
  read -r -p "Проверенный SHA из GitHub: " rev </dev/tty
  [[ "$rev" =~ ^[0-9a-f]{40}$ ]]
  git merge-base --is-ancestor "$rev" origin/main
  test -z "$(git status --porcelain)"
  git switch --detach "$rev"
  test "$(git rev-parse HEAD)" = "$rev"
  git log -1 --format='%H %s'
)
```

## 5. Подключите рабочий сайт

В каталоге выбранного коммита продолжите с [заполнения окружения](PRODUCTION.md#2-заполнить-окружение). Повторно скачивать проект не нужно. Скопируйте [шаблон](../.env.production.example) в закрытый `.env` на VPS. Подготовьте данные продавца, параметры [почты](EMAIL.md), [платежей](PLATEGA.md) и ключ DeepSeek. Проверьте условия обработки данных и подтвердите готовность запуска только после согласования.

По умолчанию `ALTER_INGRESS=proxy`. В этом режиме Caddy принимает запросы на `127.0.0.1:3300`. Направьте туда сайт и `/api/v1/*` с действующего HTTPS-прокси, сохранив остальные обработчики. Из вебхуков передайте ALTER точный путь `/webhooks/platega`. Если существующий магазин уже использует свой адрес уведомлений, сначала согласуйте доставку событий старых заказов. Укажите в кабинете Platega `https://bostoncrew.ru/webhooks/platega` после проверки маршрута. Режим `direct` подходит только для выделенного домена со свободными портами 80 и 443.

После настройки окружения выполните команды из корня проекта.

```bash
sudo sh infra/production.sh config --quiet
sudo sh infra/production.sh up -d --build
sudo sh infra/production.sh ps -a
```

Пройдите [проверки запуска](PRODUCTION.md#4-собрать-и-проверить) и [проверки перед рекламой](PRODUCTION.md#5-проверки-перед-рекламой). Включите [резервирование](PRODUCTION.md#6-резервирование-обновление-и-откат) и отрепетируйте восстановление. Для последующих версий скрипт сохраняет имя проекта `alter-production` и тома. Смена имени проекта может запустить пустую базу. Команда `down -v` удаляет тома.

## Проверка через SSH без ключей

Это отдельный способ проверить интерфейс без изменения DNS, платежей и писем. В чистой копии проекта на VPS без рабочего `.env` запустите [локальную конфигурацию](../compose.yaml) под отдельным именем на порту 3301.

```bash
cd "$HOME/alter"
sudo env ALTER_PORT=3301 docker compose -p alter-preview -f compose.yaml up -d --build
sudo env ALTER_PORT=3301 docker compose -p alter-preview -f compose.yaml ps --all
curl -fsS http://localhost:3301/api/v1/readyz
```

Дождитесь `healthy` у postgres, api, worker, web и caddy. Контейнер migrate должен завершиться с кодом 0. На своём компьютере подставьте имя пользователя и адрес VPS в команду [SSH-туннеля](https://man.openbsd.org/ssh.1). Оставьте терминал открытым.

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:3301:127.0.0.1:3301 deploy@VPS_HOST
```

Откройте [localhost:3301](http://localhost:3301) в отдельном профиле браузера. Пройдите [локальный сценарий](../README.md#что-проверить-локально) на вымышленной истории. Для проверки API и каталога можно выполнить из корня той же версии проекта на компьютере с Node.js 24 следующие команды в другом окне PowerShell.

```powershell
$env:TEST_ORIGIN = 'http://localhost:3301'
node infra/smoke.mjs
Remove-Item Env:TEST_ORIGIN
```

Закройте туннель сочетанием Ctrl+C. На VPS остановите только этот проект из той же папки. Его данные останутся в отдельных томах.

```bash
sudo env ALTER_PORT=3301 docker compose -p alter-preview -f compose.yaml stop
```
