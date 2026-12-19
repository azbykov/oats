# Spelt

Голосовой ввод для macOS: живёт в строке меню, распознаёт речь локально и
вставляет текст в активное поле. Злак в линейке Oats и Rye; по-английски
*spelt* ещё и «записал по буквам». Раньше назывался SayMyName.

Движок — библиотека `SpeltCore`. Из неё собираются два приложения:

- **Spelt.app** — отдельное приложение в строке меню (`Sources/Spelt`: меню, плашка, настройки);
- **диктовка в Oats** — `native/audio` подключает `SpeltCore`, диктовка живёт в процессе
  `oats-audio listen` рядом с моделью встреч, плашку рисует Oats.

Клавиши, запись, распознавание и вставка — общий код; правка в `SpeltCore`
достаётся обоим. Каждое приложение даёт свой интерфейс (`DictationUI`) и
хранилище настроек (`DictationSettings`). Whisper ядру передают снаружи
(`WhisperDecoding`): Spelt держит свой, Oats отдаёт тот, что уже загружен для
встреч, и диктовки идут вперёд его очереди.

| Язык | Движок | Время на фразу (M1 Pro) |
|---|---|---|
| Русский | GigaAM v3 через sherpa-onnx (с пунктуацией и числами) | 0,1–0,8 с |
| Английский | Whisper large-v3 turbo через WhisperKit (CoreML) | ~0,9 с |
| Авто | Whisper base (WhisperKit) выбирает русский или английский (~60 мс) | + 0,1 с |

## Как пользоваться

- **Удерживайте правый ⌥ Option**, говорите, отпустите — текст вставится туда, где курсор.
- **Дважды коротко нажмите** клавишу — запись без рук; следующее нажатие останавливает.
- **Esc** — отменить запись или распознавание.
- Если, удерживая клавишу, нажать другую (например, ⌥←), запись отменяется: это было сочетание клавиш.

В меню: язык (авто / русский / English), движок для русского (GigaAM / Whisper),
клавиша (правый ⌥, правый ⌘, Fn), микрофон, звуки, запуск при входе,
копирование последней диктовки.

## Сборка

Нужны Command Line Tools (Swift 6+). WhisperKit подтягивается через Swift Package Manager.

Из корня монорепо — `npm run build:spelt`, или отсюда:

```bash
./scripts/build-app.sh
open build/Spelt.app
```

`build-app.sh` сам вызывает `scripts/fetch-deps.sh`, который скачивает
официальную сборку sherpa-onnx в `Vendor/` (в git не хранится). Библиотеки
sherpa-onnx и ONNX Runtime кладутся внутрь `.app`.

Модели лежат в папке, общей с Oats и Rye: `~/Library/Application Support/Oats/models/`.
Whisper — в формате WhisperKit (`models/argmaxinc/whisperkit-coreml/…`, те же файлы,
что качает Oats), GigaAM — в `sherpa/gigaam-v3-ru`. Если Oats уже стоит, Whisper
large-v3 turbo скачивать не придётся. Недостающее приложение докачает само
(до ~1 ГБ; GigaAM с проверкой SHA-256) и попросит доступ к микрофону и к
Универсальному доступу (нужен для горячей клавиши и вставки).

Первый запуск новой сборки долгий (~5–6 минут на M1 Pro): CoreML компилирует
модели под этот бинарник. Дальше загрузка занимает ~5 с.

Переход с SayMyName: настройки из `local.saymyname.app` переносятся при первом
запуске; GigaAM из `~/Library/Application Support/SayMyName/Models/` переезжает
в общую папку сам, файлы `ggml-*.bin` оттуда больше не нужны, их можно удалить.
У Spelt новый bundle id (`app.spelt.desktop`), поэтому доступ к микрофону,
Универсальный доступ и «запуск при входе» нужно выдать заново.

Проверка распознавания без интерфейса:

```bash
.build/release/Spelt --transcribe path/to/audio.wav auto gigaam
```

## Устройство

`Sources/SpeltCore` — общее ядро:

| Файл | Что делает |
|---|---|
| `Types.swift` | Язык, движок, клавиша; протоколы `DictationUI` и `DictationSettings` |
| `HoldKeyMonitor.swift` | CGEvent tap: нажатие/отпускание клавиши, Esc; страховка от потерянного отпускания |
| `DictationController.swift` | Состояния: удержание, двойное нажатие, отмена, фильтр тишины |
| `AudioRecorder.swift` | AVAudioEngine → 16 кГц моно в память |
| `SpeechRouter.swift` | Выбор языка и движка |
| `GigaAMTranscriber.swift` | GigaAM через sherpa-onnx, нарезка длинных записей по паузам |
| `WhisperTranscriber.swift` | WhisperKit на отдельной очереди, определение языка, где лежат модели |
| `TextCleanup.swift` | Убирает «галлюцинации» Whisper, пробел перед вставкой |
| `TextRules.swift` | Словарь, замены и стили перед вставкой; в какое приложение идёт текст (bundle id, у браузера — заголовок окна) и не в поле ли для пароля (защищённый ввод у приложения впереди или `AXSecureTextField`) — такое вставляется без правил и не сохраняется |
| `TextInserter.swift` | Вставка через буфер обмена и ⌘V с возвратом старого буфера |
| `ModelManager.swift` | Общая папка моделей, скачивание GigaAM с проверкой SHA-256, перенос из старой папки |

`Sources/Spelt` — приложение в строке меню:

| Файл | Что делает |
|---|---|
| `Pill.swift` | Плавающий индикатор внизу экрана (реализует `DictationUI`) |
| `Settings.swift` | Настройки в UserDefaults (реализует `DictationSettings`) |
| `AppDelegate.swift` | Строка меню, разрешения, скачивание и загрузка моделей |
| `main.swift` | Запуск и самопроверка `--transcribe` |

В Oats ту же роль играет `native/audio/Sources/OatsAudio/Dictate.swift`: события
для плашки уходят JSON-строками в stdout, настройки приходят управляющим кадром.

## Диктовка в Oats на Windows

SpeltCore на Windows не собрать: он стоит на AppKit, CGEvent, AX и CoreML. Поэтому в Oats для
Windows те же правила повторены без Swift, а события для плашки и истории — те же, что шлёт
Swift-сайдкар:

| Что | Где | Двойник в SpeltCore |
|---|---|---|
| Распознавание: GigaAM (sherpa-onnx, CPU), Whisper встреч без очереди, язык — Whisper base | `shared/src/sidecar/dictate.ts` в Node-`listen` | `SpeechRouter`, `GigaAMTranscriber`, `Dictate.swift` |
| Удержание, двойное нажатие, Esc, фильтр тишины | `shared/src/main/spelt-controller.ts` | `DictationController` |
| Очистка, словарь, замены, стили, категории приложений | `shared/src/common/spelt.ts` | `TextCleanup`, `TextRules` |
| Клавиша (low-level hook), Ctrl+V, буфер обмена, окно впереди, поле пароля (UI Automation) | `native/winput` (C++, N-API) | `HoldKeyMonitor`, `TextInserter`, `FrontApp` |
| Микрофон | скрытое окно Oats (`DictationMic.tsx`), 16 кГц | `AudioRecorder` |
| Связка | `shared/src/main/dictation-win.ts` | — |

Правка правил делается в обоих местах; случаи в `shared/src/common/spelt.test.ts` — те, на
которых совпадают Swift и TypeScript. Клавиши: правый ⌥ на Windows — правый Alt (одиночное
нажатие маскируется, чтобы не открывалось меню), правый ⌘ — правый Ctrl; Fn Windows не видит.

`native/winput` собирается только на Windows (`npm run build:winput`, его вызывает
`npm run dist:win`); на CI это делает windows-latest и проверяет `scripts/smoke-winput.mjs`.
Распознавание проверяет `scripts/smoke-sidecar.mjs`, его можно гонять и на Mac
(`OATS_AUDIO_ENGINE=node` включает Node-сайдкар и в самом Oats).

Ограничения на Windows:

- в окна, запущенные от администратора, Windows не пускает ни клавишу, ни Ctrl+V из обычной
  программы: текст остаётся в буфере обмена, плашка просит вставить его самому;
- микрофон — системный по умолчанию, выбор микрофона для встреч на диктовку не влияет;
- «авто» решает по самому вероятному языку Whisper base (у WhisperKit есть ещё и порог
  уверенности); всё, что не английский, идёт в GigaAM;
- символ перед курсором (нужен ли пробел) и поле пароля приложения сообщают через UI
  Automation; что не сообщает — вставляется без пробела и как обычное поле.

## Ограничения

- Подпись: `build-app.sh` подписывает сертификатом «Spelt Dev» (или прежним «SayMyName Dev») из связки
  ключей, если он есть, иначе ad-hoc. С ad-hoc подписью macOS после каждой
  пересборки считает приложение новым, и Универсальный доступ надо выдавать
  заново. Самоподписанный сертификат с назначением «подпись кода» решает это.
- WhisperKit работает только на Apple Silicon (CoreML, Neural Engine).
- Подсказка-промпт для Whisper не используется: с ней WhisperKit 0.18 возвращает
  пустой текст. turbo и без неё ставит пунктуацию.
- В режиме «Авто» односложные фразы («Да») могут определиться не тем языком.
- Словарь, замены и стили настраиваются пока только в Oats (Settings → Dictation); в Spelt.app
  ядро их поддерживает, но меню для них нет.
- Стили по образцу Granola меняют только регистр и пунктуацию и делаются правилами, без LLM.
  Приложение в браузере узнаётся по заголовку окна (Gmail, Slack, WhatsApp, ChatGPT…), сайт без
  такого заголовка остаётся без стиля.
- Сообщения на плашке («Ничего не слышно», «Отменено») пока только по-русски, в
  том числе в Oats, где интерфейс английский.
- Для автотестов с синтетическими нажатиями страховку отпускания нужно
  выключать: `defaults write app.spelt.desktop disableHoldWatchdog -bool YES`.
