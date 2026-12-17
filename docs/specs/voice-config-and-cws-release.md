# Spec: Динамическая настройка голосов и подготовка TWRCTRL Radio TTS к публичному релизу

## Problem Statement

Сейчас расширение **TWRCTRL Radio TTS** работает только в локальной среде разработчика и не готово к публикации на GitHub и в Chrome Web Store:

1. **Захардкоженные и приватные голоса:** голос **ATC** привязан к личному кастомному UUID разработчика, а **Voice Pool** пилотов захардкожен в двух местах (`background.js` и `content.js`) без возможности настройки пользователем.
2. **Жёсткая зависимость от `config.local.js`:** статический `import { LOCAL_MISTRAL_API_KEY } from "./config.local.js"` в `background.js` приводит к падению MV3 service worker при чистом клоне репозитория или установке из Chrome Web Store.
3. **Несоответствие UI и хранения данных публичному релизу:** интерфейс `popup.html` написан на русском языке (при английском `manifest.json`), а `mistralApiKey` хранится в `chrome.storage.sync` (реплицируется в Google-аккаунт и ограничен квотой 8 KB на элемент).
4. **Отсутствие релизных артефактов и проверок:** нет иконок расширения (`16/48/128`), `README.md`, `LICENSE`, скрипта чистой `.zip`-сборки, юнит-тестов и чистой git-истории без приватных идентификаторов.

---

## Solution

Подготовить расширение к публичному релизу на GitHub и в Chrome Web Store без добавления сборщиков и внешних npm-зависимостей (zero-build MV3):

1. **Единый англоязычный UI и страница настроек (`options.html`):**
   - Добавить полноценную страницу настроек (`options_ui` с `open_in_tab: true`), открываемую в том числе по кнопке **"Voice & API Settings"** из `popup.html`.
   - Убрать поле ввода API-ключа из `popup.html`, оставив компактные переключатели, ползунки скорости/громкости, кнопку теста, индикатор статуса API-ключа и переход в настройки.
   - Реализовать загрузку каталога голосов Mistral (`GET /v1/audio/voices?limit=25&offset=...`, включая `preset` и `custom`), кэширование каталога локально, отображение метаданных голосов и кнопку **Preview** для прослушивания каждого голоса.
   - Дать пользователю выбор **одного голоса ATC** (по умолчанию `en_paul_confident`) и **Pilot Voice Pool** (множественный выбор, минимум 1 голос, по умолчанию 4 публичных пресета).
2. **Раздельное хранение данных и единый источник сессионного состояния:**
   - Хранить `mistralApiKey` и кэш каталога голосов в `chrome.storage.local`, а пользовательские настройки и выбранные ID голосов — в `chrome.storage.sync` ([ADR-0001](../adr/0001-split-storage-local-and-sync.md)).
   - Закрепить владение `callsignVoiceMap` и ротацией **Voice Pool** исключительно за `content.js` ([ADR-0002](../adr/0002-content-script-owns-session-voice-state.md)).
3. **Готовность к GitHub и Chrome Web Store:**
   - Полностью убрать зависимость от `config.local.js` и личного UUID голоса, переписать локальную git-историю перед первым push.
   - Добавить иконки `16x16`, `48x48`, `128x128`, `README.md` (с описанием прав и приватности), `LICENSE` (MIT), юнит-тесты на `node --test` и скрипт сборки `scripts/package.ps1`.

---

## User Stories

1. Как новый пользователь, установивший расширение из Chrome Web Store или склонировавший репозиторий, я хочу, чтобы расширение запускалось без ошибок даже при отсутствии `config.local.js` и сохранённого API-ключа.
2. Как пользователь, я хочу видеть понятный англоязычный интерфейс в `popup.html` и `options.html`, согласованный с языком `twrctrl.com` и `manifest.json`.
3. Как пользователь, я хочу видеть в `popup.html` статус настройки Mistral API-ключа и кнопку **"Voice & API Settings"**, чтобы быстро перейти на страницу настроек в отдельной вкладке.
4. Как пользователь, я хочу ввести свой Mistral API-ключ в `options.html` и быть уверенным, что он сохраняется только локально (`chrome.storage.local`) и не синхронизируется с моим Google-аккаунтом.
5. Как пользователь, я хочу нажать **"Load Voices"** в `options.html`, чтобы загрузить все доступные мне голоса Mistral (как `preset`, так и `custom`) со всех страниц пагинации API.
6. Как пользователь, я хочу видеть в списке голосов их метаданные (название, тип `preset`/`custom`, язык/пол, если API их возвращает), чтобы удобно отличать голоса друг от друга.
7. Как пользователь, я хочу нажать кнопку **Preview** рядом с любым голосом в `options.html`, чтобы услышать короткую тестовую фразу этим голосом до сохранения.
8. Как пользователь, я хочу, чтобы загруженный каталог голосов кэшировался в `chrome.storage.local`, чтобы при повторном открытии `options.html` не приходилось каждый раз заново опрашивать Mistral API.
9. Как пользователь, я хочу выбрать ровно один голос для **ATC** (из загруженного списка или пресета по умолчанию `en_paul_confident`), чтобы диспетчер звучал стабильно в течение сессии.
10. Как пользователь, я хочу выбрать один или несколько голосов в **Pilot Voice Pool** и получить защиту от сохранения пустого пула (минимум 1 голос).
11. Как пользователь, который ещё не настраивал голоса (или очистил настройки), я хочу, чтобы после ввода API-ключа расширение сразу работало с публичными пресетами по умолчанию (`en_paul_confident` для ATC и 4 пресета для пилотов).
12. Как игрок в TWRCTRL, я хочу, чтобы каждый позывной пилота получал свой голос из **Pilot Voice Pool** по схеме round-robin со случайным стартовым сдвигом и сохранял этот голос на всё время сессии `#chatLog` (даже если service worker уйдёт в сон).
13. Как пользователь, у которого не задан API-ключ, отключён Mistral или произошла сетевая ошибка, я хочу, чтобы расширение автоматически откатывалось на встроенный `chrome.tts`.
14. Как пользователь, я хочу нажать кнопку теста в `popup.html` и услышать тестовую **Transmission** с учётом текущих настроек голоса, скорости и громкости.
15. Как мейнтейнер, я хочу запускать `node --test` без установки npm-пакетов и проверять всю чистую логику выбора голосов, нормализации текста, разметки эмоций и пагинации API.
16. Как мейнтейнер, я хочу запускать `scripts/package.ps1` и получать чистый `.zip`-архив для загрузки в Chrome Web Store без `.git`, `config.local.js`, `tests/` и `docs/`.
17. Как мейнтейнер, я хочу опубликовать репозиторий на GitHub под лицензией MIT с `README.md` и чистой git-историей, не содержащей моего личного UUID голоса и локальных секретов.

---

## Implementation Decisions

### 1. Терминология и границы модулей
Используется словарь из [GLOSSARY.md](../../GLOSSARY.md): **Transmission**, **ATC**, **Pilot**, **Voice Pool**.

| Файл / Модуль | Назначение |
| --- | --- |
| `manifest.json` | MV3-манифест: добавить `icons` (`16`, `48`, `128`), `options_ui` (`page: "options.html"`, `open_in_tab: true`), подключить `lib/tts-core.js` перед `content.js` в `content_scripts`. |
| `lib/tts-core.js` | Чистая логика без зависимостей от `chrome.*` и DOM: дефолтные константы (`DEFAULT_SYNC_SETTINGS`, `DEFAULT_ATC_VOICE_ID`, `DEFAULT_PILOT_VOICES`), создание `VoiceAssigner` (ATC single-select + sticky round-robin для Pilot с fallback на дефолтный пул), `normalizeTransmissionText`, `decorateWithEmotion`. Экспортируется через `globalThis.TwrctrlTtsCore` для `content.js` и через ES `export` (или обёртку `lib/tts-core.mjs` / двойной экспорт) для `background.js` и `node --test`. |
| `lib/mistral-voices.js` | ES-модуль загрузки каталога голосов: `fetchAllVoices(apiKey, fetchFn)` с пагинацией `GET https://api.mistral.ai/v1/audio/voices?limit=25&offset=...` до исчерпания страниц (защита от зацикливания), нормализацией полей голоса (`id`, `name`, `type`, `gender`, `language`). |
| `background.js` | ES-модуль service worker. Удалён импорт `config.local.js` и дубликат `callsignVoiceMap`/`pickVoiceId`. Читает настройки из `chrome.storage.sync` и `mistralApiKey` из `chrome.storage.local` (ADR-0001). Обрабатывает сообщения `SYNTHESIZE` (использует `msg.voiceId`, fallback на `settings.atcVoiceId` / `DEFAULT_ATC_VOICE_ID` или первый голос пула), `FETCH_VOICES` (вызывает `fetchAllVoices`, кэширует результат в `chrome.storage.local`). |
| `content.js` | Наблюдает за `#chatLog`, владеет сессионным `VoiceAssigner` (ADR-0002), реагирует на изменения `atcVoiceId` и `pilotVoiceIds` в `chrome.storage.sync`, передаёт `voiceId` в каждом `SYNTHESIZE`. |
| `popup.html`, `popup.js` | Англоязычный компактный UI: переключатели (`enabled`, `speakOut`, `useMistral`, `radioFilter`, `radioClick`), ползунки (`rate`, `volume`), индикатор статуса API-ключа (читает наличие ключа из `chrome.storage.local`), кнопка **"Voice & API Settings"** (`chrome.runtime.openOptionsPage()`), кнопка **"Test Radio"** (передаёт выбранный голос из `sync`). |
| `options.html`, `options.js` | Англоязычная страница настроек: ввод/сохранение `mistralApiKey` в `chrome.storage.local`, кнопка **"Load Voices"** (вызывает `FETCH_VOICES`), отображение кэшированного каталога из `chrome.storage.local`, поиск/фильтрация, single-select для **ATC**, multi-select (checkbox) для **Pilot Voice Pool** с валидацией `>= 1` и кнопкой сброса на дефолт, кнопка **Preview** для каждого голоса (воспроизводит синтезированный сэмпл через `SYNTHESIZE`). |
| `icons/` | PNG-иконки `icon16.png`, `icon48.png`, `icon128.png` в минималистичной авиационно-радийной стилистике (под цветовую схему `#0d1418` / `#4fd1a0`). |
| `README.md`, `LICENSE` | Документация для GitHub (возможности, установка, настройка Mistral API key, объяснение разрешений и приватности для CWS) и лицензия MIT. |
| `scripts/package.ps1` | PowerShell-скрипт сборки чистого `.zip` для Chrome Web Store (включает только runtime-файлы расширения) + базовая валидация содержимого архива. |
| `tests/` | Набор юнит-тестов `node --test` (`*.test.mjs`) поверх `lib/tts-core.js` и `lib/mistral-voices.js`. |

### 2. Схемы хранения данных (ADR-0001)

**`chrome.storage.sync`** (лёгкие настройки пользователя):
```json
{
  "enabled": true,
  "speakOut": true,
  "radioClick": true,
  "radioFilter": true,
  "useMistral": true,
  "rate": 1.05,
  "volume": 0.9,
  "atcVoiceId": "en_paul_confident",
  "pilotVoiceIds": [
    "voice_478",
    "voice_3150",
    "gb_jane_neutral",
    "gb_oliver_neutral"
  ]
}
```

**`chrome.storage.local`** (секреты и кэш каталога):
```json
{
  "mistralApiKey": "",
  "cachedVoices": [
    {
      "id": "en_paul_confident",
      "name": "Paul (Confident)",
      "type": "preset",
      "gender": "male",
      "language": "en"
    }
  ],
  "cachedVoicesUpdatedAt": 1734410000000
}
```

### 3. Контракт сообщений (`chrome.runtime.sendMessage`)
- **`SYNTHESIZE`**:
  - Запрос: `{ type: "SYNTHESIZE", text, callsign, isOut, voiceId, force? }`
  - Ответ: `{ ok: true, audioBase64, voiceId }` | `{ ok: true, fallbackUsed: true }` | `{ ok: false, disabled: true }` | `{ ok: false, error }`
- **`FETCH_VOICES`**:
  - Запрос: `{ type: "FETCH_VOICES", apiKey? }` (если `apiKey` передан, использует его для проверки до/при сохранении; иначе берёт из `chrome.storage.local`).
  - Ответ: `{ ok: true, voices: [...] }` | `{ ok: false, error: "..." }`

### 4. Ключевые инварианты
- **Zero-build MV3:** никаких сборщиков, `package.json` не обязателен (или только со скриптом `test`), `node_modules` отсутствуют.
- **Нет статического `config.local.js`:** файл `config.local.example.js` и ссылка на `config.local.js` удаляются из кодовой базы; `config.local.js` остаётся в `.gitignore` на случай локального файла на диске разработчика.
- **Валидация Voice Pool:** UI не позволяет сохранить 0 голосов в `pilotVoiceIds`; на уровне runtime `lib/tts-core.js` всегда откатывается на `DEFAULT_PILOT_VOICES`, если массив пустой или невалидный.
- **Владение сессией:** `content.js` сбрасывает `callsignVoiceMap` и выбирает новый случайный `nextPilotVoiceIdx` только при новом `attachToChatLog`. При изменении `pilotVoiceIds` в `chrome.storage.sync` новые позывные сразу используют обновлённый пул.
- **Секреты и приватные ID:** ни один отслеживаемый файл и ни один коммит в публикуемой ветке не содержит API-ключей или личного UUID голоса.

---

## Testing Decisions

### Определение хорошего теста
Хороший тест проверяет **внешне наблюдаемое поведение** модулей ядра на граничных и типовых входах, не завязываясь на внутренние приватные детали реализации. Тесты должны выполняться мгновенно, детерминированно и без доступа в сеть.

### Согласованные швы тестирования (Test Seams)
1. **Модули чистой логики (`lib/` через `node --test`)**:
   - `lib/tts-core.js`:
     - **Voice Pool & ATC assignment**:
       - `isOut = true` всегда возвращает выбранный `atcVoiceId` (или `DEFAULT_ATC_VOICE_ID`, если пусто).
       - Одинаковый `callsign` (независимо от регистра и пробелов) всегда получает тот же голос в рамках сессии.
       - Разные позывные последовательно чередуются по кругу (round-robin) начиная со стартового индекса.
       - Пустой или невалидный `pilotVoiceIds` безопасно откатывается на `DEFAULT_PILOT_VOICES`.
       - Сброс сессии очищает `callsignVoiceMap`.
     - **Нормализация и эмоции (`Transmission`)**:
       - Замена `-` на пробелы, схлопывание пробелов перед знаками препинания.
       - Срочные фразы (`go around`, `reject`, `stop immediately`, `hold position`, `expedite`, `unable`) получают `[emotion=urgent][pace=fast]` для ATC и `[emotion=tense][pace=fast]` для Pilot.
       - Обычные фразы получают `[emotion=confident][pace=moderate]` для ATC и детерминированную эмоцию по хэшу позывного для Pilot.
   - `lib/mistral-voices.js`:
     - Пагинация `limit=25&offset=0, 25, ...` через инъекцию `fetchFn`: корректно склеивает несколько страниц, останавливается при неполной странице (`items.length < limit`) или пустом ответе.
     - Сохраняет как `preset`, так и `custom` голоса, нормализует отсутствующие необязательные поля.
     - Возвращает понятную ошибку при HTTP 401/429/500 или отсутствии API-ключа.
2. **Проверка артефакта сборки (`scripts/package.ps1`)**:
   - Скрипт проверяет валидность `manifest.json`, наличие всех перечисленных в нём файлов (включая `icons/*`, `options.html`, `lib/*`) внутри собранного `.zip` и отсутствие запрещённых путей (`.git`, `config.local.js`, `tests/`, `docs/`).

---

## Out of Scope

- Локализация интерфейса через `_locales` (решено делать English-only UI).
- Поддержка нескольких голосов для ATC (выбран строгий single-select).
- UI для создания/клонирования кастомных голосов в Mistral (только выбор уже существующих голосов аккаунта).
- Введение сборщиков (Vite/Webpack/Rollup) или TypeScript.
- Автоматизированные E2E-тесты в реальном браузере против живого сайта `twrctrl.com`.
- Автоматическая публикация в Chrome Web Store API (создаётся только готовый `.zip`-архив и метаданные).

---

## Further Notes

- **Очистка git-истории перед публикацией:** локальный коммит `6b14f8d` содержал личный UUID голоса. Поскольку remote ещё не настроен, перед первым push на GitHub нужно переписать/объединить историю (например, создать чистый начальный коммит без личного UUID) и перепроверить `git log -p` / `git grep`.
- **Обоснования разрешений для Chrome Web Store (включить в `README.md`):**
  - `storage`: сохранение настроек озвучки (`sync`) и локального Mistral API-ключа с кэшем голосов (`local`).
  - `tts`: локальный fallback через встроенный синтез речи браузера при отсутствии API-ключа или недоступности Mistral API.
  - `host_permissions: https://api.mistral.ai/*`: запросы к Mistral Voxtral TTS (`/v1/audio/speech`) и списку голосов (`/v1/audio/voices`) от имени пользователя с его собственным API-ключом.
  - **Приватность:** расширение не собирает телеметрию, не имеет собственного бэкенда; текст радиопередач отправляется напрямую в Mistral API только при включённом режиме Mistral, а API-ключ хранится исключительно локально в браузере пользователя.
