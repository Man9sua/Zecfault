# Как проверить ZecFault из PowerShell

CLI запускается из корня проекта. Сайт и API можно оставить закрытыми. Для первого опыта достаточно Node.js 22.12+ и установленных зависимостей. После распаковки исходников один раз выполните `npm.cmd ci`.

## 1. Проверьте окружение

~~~powershell
node --version
npm.cmd --silent run cli -- doctor
npm.cmd --silent run cli -- scenarios list
npm.cmd --silent run cli -- catalog
~~~

В результате `doctor` ищите `ok: true`, 14 сценариев и 25 типов сбоев. Статус `NOT_CHECKED` для Testnet ожидаем, поскольку команда работает локально. Сообщение `.env not found. Continuing without it.` означает, что CLI запустился без файла настроек. Для справки выполните `npm.cmd --silent run cli -- --help`.

## 2. Воспроизведите двойное зачисление

Один платёж на 100 000 затоши приходит в кассу пять раз одновременно. Корректное поведение — выдать заказ и зачислить сумму ровно один раз. Команда запускает две изолированные демо-кассы и сохраняет полный результат.

~~~powershell
$run = npm.cmd --silent run cli -- compare --scenario duplicate-payment-race --json | ConvertFrom-Json
$LASTEXITCODE
$run.reports | Select-Object target, status, @{Name='credits'; Expression={$_.final.credits}}, @{Name='zat'; Expression={$_.final.creditedZat}}
~~~

| Касса | Статус | Зачислений | Сумма в затоши |
| --- | --- | ---: | ---: |
| vulnerable | FAIL | 5 | 500000 |
| secure | PASS | 1 | 100000 |

В этом сравнении ожидается код выхода `1`. Уязвимая касса специально повторяет ошибку. Для подробного журнала запустите ту же команду без `--json` и без конвейера PowerShell.

## 3. Экспортируйте именно этот запуск

В том же окне PowerShell выполните следующие команды. Для повторного экспорта в тот же формат выберите новое имя файла.

~~~powershell
$run.id
npm.cmd --silent run cli -- report --run-id $run.id --format markdown --output "run-$($run.id).md"
npm.cmd --silent run cli -- report --run-id $run.id --format junit --output "run-$($run.id).xml"
~~~

Сценарии CLI сохраняются в `.studio/runs/<UUID>.json` внутри текущей папки. Для экспорта нужен ID запуска из CLI. Завершённые веб-отчёты по умолчанию хранятся отдельно в `.studio/web-history-v1.json`. Команда `report` без `--run-id` выполняет новый набор проверок кассы. Поддерживаются JSON, Markdown и JUnit XML.

## 4. Проверьте восстановление после сбоя и приватность

~~~powershell
npm.cmd --silent run cli -- scenarios validate docs/examples/rpc-outage.scenario.json
npm.cmd --silent run cli -- scenarios run rpc-outage --target secure --seed 42
npm.cmd --silent run cli -- test --target secure
npm.cmd --silent run cli -- test --target vulnerable
npm.cmd --silent run cli -- test --target secure --id PRIV-002 PAY-001
~~~

При недоступности RPC защищённая касса ждёт подтверждения. После восстановления она зачисляет платёж один раз. В сценариях используются локальные HTTP-запросы и синтетические платёжные данные. Можно подставить путь к JSON из Scenario Builder вместо имени сценария.

Полный набор включает восемь проверок. Пять проверяют политику защищённых платежей, попадание memo в логи и ответы, сеть, адрес и утечку тестового ключа. Три проверяют дубли, точную сумму и порог подтверждений. Для `secure` ожидаются восемь PASS, для `vulnerable` — восемь FAIL.

### Откройте результат CLI в веб-интерфейсе

~~~powershell
npm.cmd --silent run cli -- scenarios run duplicate-payment-race --target secure --format json --output fault-check.json
npm.cmd --silent run cli -- test --target secure --format json --output privacy-check.json
~~~

В [Reports → Import CLI report](http://127.0.0.1:5173/reports?type=import) укажите один из файлов. В полном отчёте Fault Lab доступны состояния, Timeline и Evidence. Для набора privacy доступны отдельные проверки и результаты. Допускаются полные JSON-отчёты до 8 МиБ с `schemaVersion` 1 и совместимые предыдущие отчёты версии 1. Импорт выполняется в браузере с отметкой IMPORTED. Он не запускает тест и не добавляет запись в журнал API. Если файл для вывода уже существует, задайте другое имя.

Для стороннего приложения используйте [Integrations](INTEGRATION_GUIDE.md). Параметр `--target` штатного CLI поддерживает только две встроенные кассы.

## 5. Прочитайте данные Zcash Testnet

Эти команды обращаются к RPC-провайдеру. Он получает публичный идентификатор транзакции и видит IP, с которого выполняется запрос. Используется публичный пример из проекта.

~~~powershell
npm.cmd --silent run cli -- status
$txid = '4470cfe5d98aaea412d45f0e936f2e4f8cbb9a6432a5a7c0d3212d89ad6db51a'
npm.cmd --silent run cli -- inspect $txid
~~~

Проверьте поля `source`, `network`, `status` и `confirmations`. В норме источник — LIVE, сеть — testnet. Высота сети и число подтверждений меняются. При ограничении частоты запросов подождите и повторите чтение. Свой узел можно указать в `ZCASH_RPC_URL`.

Для сравнения двух публичных транзакций передайте два TXID команде `compare`. Чтобы попробовать сравнение без сети, используйте встроенные примеры.

~~~powershell
$ids = (npm.cmd --silent run cli -- fixtures --json | ConvertFrom-Json).ids
npm.cmd --silent run cli -- compare $ids.shielded $ids.transparent --fixture
~~~

## 6. Соберите и разберите платёжный запрос ZIP-321

~~~powershell
$uri = npm.cmd --silent run cli -- uri generate --address tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU --amount 0.001
$uri
npm.cmd --silent run cli -- uri validate "$uri"
npm.cmd --silent run cli -- uri decode "$uri"
~~~

Ожидаемая сумма — 100 000 затоши. Пример использует прозрачный адрес Testnet. Предупреждение о видимости данных для него ожидаемо. Подписание и отправка средств в CLI отсутствуют. Для запросов с memo, меткой или сообщением используйте `--input` с JSON и `--output` с новым именем файла.

## 7. Проверьте наличие кошелька

~~~powershell
npm.cmd --silent run cli -- verify --input tests/fixtures/receipt.json
$LASTEXITCODE
~~~

Этот файл содержит синтетический пример. Без авторизованного кошелька ожидаются `SKIP` и код `3`. Чтобы проверить реальное поступление на защищённый адрес, нужны собственная ожидаемая квитанция и [подключённый локальный Testnet-кошелёк](TESTNET.md). CLI сопоставляет адрес, сумму, пул, индекс входящего выхода и число подтверждений. Одного публичного TXID для этого недостаточно.

## Коды выхода

| `$LASTEXITCODE` | Значение |
| --- | --- |
| 0 | Команда выполнена успешно |
| 1 | Обнаружено нарушение проверки, ошибка выполнения сценария или несовпадение платежа |
| 2 | Ошибка параметров, доступа к файлу или обращения к сервису |
| 3 | Пропуск или отмена без зафиксированного провала |

Для проверки самого кода CLI и его интеграций с локальными компонентами запустите `npm.cmd run test:integration`. Для отдельной проверки чтения высоты и исходных байтов публичной транзакции выполните `npm.cmd run test:live`.
