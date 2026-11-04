// --- Localization ---

const UI_TRANSLATIONS = {
  ru: {
    "Downloaded file deletion": "Удаление скачанных файлов",
    "Applies to downloaded files, whole pack folders, and files inside packs. Deleting only a database record keeps the files on disk.": "Применяется к скачанным файлам, папкам паков и файлам внутри паков. Удаление только записи базы данных сохраняет файлы на диске.",
    "Deletion method": "Способ удаления",
    "Trash / Recycle Bin (default)": "Корзина (по умолчанию)",
    "Permanently delete": "Удалять безвозвратно",
    "Trash requires the desktop app. If moving to Trash fails, the file and its database record are kept.": "Для перемещения в корзину нужно настольное приложение. При ошибке файл и его запись в базе сохраняются.",
    "Save deletion settings": "Сохранить настройки удаления",
    "Files will be permanently deleted. This cannot be undone.": "Файлы будут удалены безвозвратно. Это действие нельзя отменить.",
    "Files will be moved to Trash / Recycle Bin.": "Файлы будут перемещены в корзину.",
    "Move \"{file}\" to Trash / Recycle Bin?": "Переместить «{file}» в корзину?",
    "Failed to delete item": "Не удалось удалить элемент",
    "Trash / Recycle Bin is only available in the Electron app": "Корзина доступна только в настольном приложении",

    "Duration:": "Длительность:",
    "Size:": "Размер:",
    "✏️ Edit": "✏️ Редактировать",
    "+ Add tag": "+ Добавить тег",
    "Saving...": "Сохранение...",
    "Enter duration as HH:MM:SS or MM:SS": "Введите длительность в формате ЧЧ:ММ:СС или ММ:СС",
    "Provide an image URL or select an image file": "Укажите URL изображения или выберите файл изображения",
    "Use an HTTP or HTTPS image URL": "Укажите URL изображения с HTTP или HTTPS",
    "Unable to resolve or download the screenshot": "Не удалось определить или скачать скриншот",
    "Select an image up to 15 MB": "Выберите изображение размером до 15 МБ",
    "Pack added": "Пак добавлен",
    "Pack is already in the library": "Пак уже есть в библиотеке",
    "Pack overlaps an existing pack": "Папка пересекается с существующим паком",
    "Resolving and saving pack file previews…": "Подбор и сохранение превью файлов пака…",
    "Prepared: {file}": "Готово: {file}",
    "Details refreshed": "Данные обновлены",
    "No match found on pornolab": "Совпадений на Pornolab не найдено",
    "Select an existing downloaded folder first": "Сначала выберите существующую папку загрузок",
    "Select a pack folder inside the selected downloaded folder": "Выберите папку с паком внутри выбранной папки загрузок",
    "Pack folder contains no supported videos": "В папке пака нет поддерживаемых видео",
    "Scan folder \"{folder}\"?\n\nThis will purge existing standalone downloaded data and search pornolab for each video file. Existing packs will be skipped.": "Сканировать папку «{folder}»?\n\nДанные об отдельных загруженных файлах будут удалены, а для каждого видео будет выполнен поиск на Pornolab. Существующие паки будут пропущены.",
    "＋ Add pack folder": "＋ Добавить папку с паком",
    "Enter pack folder path:": "Введите путь к папке с паком:",
    "Automatically search Pornolab for the corresponding topic?": "Автоматически найти соответствующую тему на Pornolab?",
    "Play list": "Список файлов",
    "▶ Play list": "▶ Список файлов",
    "🗑 Delete Pack Folder": "🗑 Удалить папку с паком",
    "Delete this pack folder, all its contents, and its database entry?": "Удалить папку с паком, всё её содержимое и запись в базе данных?",
    "Close playlist": "Закрыть список файлов",
    "Search pack files": "Поиск файлов пака",
    "Visibility": "Видимость",
    "Filter pack files by tags": "Фильтр файлов пака по тегам",
    "Sort by": "Сортировать по",
    "Sort direction": "Порядок сортировки",
    "File name": "Имя файла",
    "Resolution": "Разрешение",
    "Resolution:": "Разрешение:",
    "File modified date": "Дата изменения файла",
    "✏️ Edit Downloaded File": "✏️ Редактировать загруженный файл",
    "Close editor": "Закрыть редактор",
    "File": "Файл",
    "Current screenshot": "Текущий скриншот",
    "Screenshot preview": "Предпросмотр скриншота",
    "Screenshot for {file}": "Скриншот файла {file}",
    "📂 Choose file": "📂 Выбрать файл",
    "Unknown length": "Длительность неизвестна",
    "No matching files": "Подходящие файлы не найдены",
    "Loading files and previews…": "Загрузка файлов и превью…",
    "file(s)": "файл(ов)",
    "Image removed": "Изображение удалено",
    "Post image saved.": "Изображение сохранено.",
    "Unable to update file": "Не удалось обновить файл",
    "Pack not found": "Пак не найден",
    "Pack file not found": "Файл пака не найден",
    "Unable to update pack file": "Не удалось обновить файл пака",
    "File is outside its pack folder": "Файл находится вне папки пака",
    "Delete \"{file}\" from disk? This cannot be undone.": "Удалить «{file}» с диска? Это действие нельзя отменить.",
    "Pack screenshots": "Скриншоты файлов пака",
    "Screenshot matching": "Сопоставление скриншотов",
    "HTML parsing (default)": "Разбор HTML (по умолчанию)",
    "Save screenshot matching": "Сохранить способ сопоставления",
    "Match screenshots using the topic HTML or filenames read from the top of each image. OCR runs locally and takes longer. Unmatched files use a local video frame.": "Сопоставление по HTML темы или именам файлов в верхней части изображений. OCR работает локально и занимает больше времени. Если совпадений нет, используется кадр видео.",
    "Matching runs when a pack is added or explicitly refreshed. Opening a playlist uses saved previews. Manually selected images are preserved.": "Сопоставление выполняется при добавлении или явном обновлении пака. При открытии списка используются сохранённые превью. Изображения, выбранные вручную, сохраняются.",
    "Torrent action": "Действие Torrent",
    "Use a local script when Torrent is clicked in Results or Search. Tasks continue while you use other tabs.": "Запускайте локальный скрипт по кнопке Torrent в результатах или поиске. Задачи продолжаются при переходе на другие вкладки.",
    "Run script instead of downloading torrent": "Запускать скрипт вместо скачивания торрента",
    "Script (PowerShell on Windows, Bash on macOS/Linux)": "Скрипт (PowerShell в Windows, Bash в macOS/Linux)",
    "Enter your script": "Введите скрипт",
    "Environment variables: TORRENT_FILE, DOWNLOADED_FOLDER, TOPIC_URL, TOPIC_TITLE. Use $TORRENT_FILE in Bash or $env:TORRENT_FILE in PowerShell. Quote paths when passing them to commands.": "Переменные окружения: TORRENT_FILE, DOWNLOADED_FOLDER, TOPIC_URL, TOPIC_TITLE. Используйте $TORRENT_FILE в Bash или $env:TORRENT_FILE в PowerShell. При передаче путей командам заключайте их в кавычки.",
    "The temporary torrent is deleted when the script exits. Copy it first if a background process needs it. Exit code 0 means success; wait for content downloads in your script if refresh should discover them.": "Временный торрент удаляется после завершения скрипта. Скопируйте его, если он нужен фоновому процессу. Код выхода 0 означает успех; дождитесь скачивания файлов в скрипте, если обновление должно их обнаружить.",
    "Refresh Downloaded after successful execution": "Обновлять загруженное после успешного выполнения",
    "Save Torrent action": "Сохранить действие Torrent",
    "Torrent tasks": "Задачи Torrent",
    "No execution timeout. Output shows the latest 64 KB per task. Task history lasts until the app closes.": "Без ограничения времени выполнения. Вывод содержит последние 64 КБ для каждой задачи. История хранится до закрытия приложения.",
    "No Torrent tasks yet.": "Задач Torrent пока нет.",
    "Script output": "Вывод скрипта",
    "Downloading torrent": "Скачивание торрента",
    "Running script": "Выполнение скрипта",
    "Refreshing Downloaded": "Обновление загруженного",
    "Completed": "Завершено",
    "Failed": "Ошибка",
    "Cancelled": "Отменено",
    "Cancelling…": "Отмена…",
    "Running…": "Выполняется…",
    "Exit code": "Код выхода",
    "Dismiss": "Убрать",
    "Torrent task started.": "Задача Torrent запущена.",
    "Reconnecting to Torrent tasks…": "Восстановление подключения к задачам Torrent…",
    "Language, Theme, Screen Time, and MCP save automatically. Other Save buttons apply only to their own panel.": "Язык, тема, учет времени и MCP сохраняются автоматически. Остальные кнопки сохранения применяют изменения только в своей панели.",
    "Language and Theme": "Язык и тема",
    "Interface theme": "Тема интерфейса",
    "Dark": "Темная",
    "Light": "Светлая",
    "Theme changes apply immediately and are saved in this browser.": "Изменения темы применяются сразу и сохраняются в этом браузере.",
    "Changing language saves your choice in this browser and reloads the app. Save other panels first to keep your edits.": "Изменение языка сохраняет выбор в этом браузере и перезагружает приложение. Сначала сохраните остальные панели, чтобы не потерять изменения.",
    "Changes save automatically and apply to subsequent MCP requests. No restart is required.": "Изменения сохраняются автоматически и применяются к последующим запросам MCP. Перезапуск не требуется.",

    "Start Crawl saves the forums and pages below before starting. Changes in other panels are saved separately.": "При запуске сканирования сохраняются указанные ниже форумы и число страниц. Изменения в других панелях сохраняются отдельно.",
    "Actions": "Действия",
    "Save credentials": "Сохранить учетные данные",
    "Save duplicate settings": "Сохранить настройки дубликатов",
    "Save request delays": "Сохранить задержки запросов",
    "Save cache settings": "Сохранить настройки кэша",
    "Settings saved.": "Настройки сохранены.",
    "Settings are still loading. Please try again.": "Настройки еще загружаются. Попробуйте еще раз.",

    "Saved credentials and delays apply to new crawl and search operations. Running operations keep their current settings.": "Сохраненные учетные данные и задержки применяются к новым операциям сканирования и поиска. Текущие операции сохраняют свои настройки.",
    "The saved limit applies to subsequent screenshot requests. Cache cleanup runs when a screenshot is cached.": "Сохраненный лимит применяется к последующим запросам скриншотов. Очистка кэша выполняется при сохранении скриншота в кэш.",
    "Saved preferences apply to future crawls. Saving does not reprocess existing results.": "Сохраненные настройки применяются к будущим сканированиям. Сохранение не обрабатывает существующие результаты заново.",
    "Rename tags, change their colors, or delete them across Results and Downloaded. Use each row’s Save or Delete button to apply its changes. Add tags to items in either tab.": "Переименовывайте теги, меняйте цвета или удаляйте их в результатах и загрузках. Применяйте изменения кнопкой сохранения или удаления в соответствующей строке. Добавляйте теги к элементам в любой из этих вкладок.",
    "Save failed": "Не удалось сохранить настройки",

    "Pornolab.net forum scraper": "Парсер форума Pornolab.net",
    "prnlb-browser — Pornolab Scraper": "prnlb-browser — парсер Pornolab",
    "Config": "Настройки",
    "Crawl": "Сканирование",
    "Results": "Результаты",
    "Search": "Поиск",
    "Search...": "Поиск...",
    "Downloaded": "Загруженные",
    "(size unavailable for {count} file(s))": "(размер недоступен для {count} файл(ов))",
    "Actress": "Актрисы",
    "Credentials": "Учетные данные",
    "Username": "Имя пользователя",
    "Password": "Пароль",
    "Request Delay (ms)": "Задержка запросов (мс)",
    "Min delay": "Мин. задержка",
    "Max delay": "Макс. задержка",
    "Screenshot Cache": "Кэш скриншотов",
    "Max cache size (MB)": "Максимальный размер кэша (МБ)",
    "Screenshots shown in the preview carousel are cached on disk. Oldest cached files are deleted first once this limit is exceeded. Set to 0 to disable caching.": "Скриншоты из карусели предпросмотра сохраняются на диске. При превышении лимита сначала удаляются самые старые файлы. Укажите 0, чтобы отключить кэширование.",
    "Model Context Protocol": "Model Context Protocol",
    "Allow local MCP clients to use prnlb-browser tools. The MCP endpoint is available only on this computer.": "Разрешить локальным MCP-клиентам использовать инструменты prnlb-browser. MCP-эндпоинт доступен только на этом компьютере.",
    "Enable embedded MCP server": "Включить встроенный MCP-сервер",
    "Endpoint": "Эндпоинт",
    "TurboImageHost": "TurboImageHost",
    "Clear the dedicated browser profile used for TurboImageHost verification. This does not affect your app settings, Pornolab login, saved results, or screenshot cache.": "Очистить отдельный профиль браузера, используемый для проверки TurboImageHost. Настройки приложения, вход в Pornolab, сохраненные результаты и кэш скриншотов не будут изменены.",
    "🧽 Clear TurboImageHost cookies": "🧽 Очистить cookies TurboImageHost",
    "💾 Save Config": "💾 Сохранить настройки",
    "📥 Export Topics CSV": "📥 Экспортировать темы в CSV",
    "🗑 Clear Results": "🗑 Очистить результаты",
    "Crawl Pornolab Updates": "Сканирование обновлений Pornolab",
    "+ Add forum": "+ Добавить форум",
    "Pages to scan": "Страниц для сканирования",
    "▶ Start Crawl": "▶ Начать сканирование",
    "Progress": "Прогресс",
    "Waiting...": "Ожидание...",
    "🔄 Refresh": "🔄 Обновить",
    "All forums": "Все форумы",
    "All actresses": "Все актрисы",
    "★ Fav actresses": "★ Избранные актрисы",
    "Exclude hidden": "Исключить скрытые",
    "Show all": "Показать все",
    "All tags": "Все теги",
    "✕ Clear tags": "✕ Очистить теги",
    "Newest": "Новые",
    "Rate": "Оценка",
    "File size": "Размер файла",
    "Cast": "Актеры",
    "DESC": "По убыванию",
    "ASC": "По возрастанию",
    "Search Pornolab Tracker": "Поиск в трекере Pornolab",
    "🔍 Search": "🔍 Найти",
    "Everywhere": "Везде",
    "Downloaded Files": "Загруженные файлы",
    "Select folder containing downloaded videos...": "Выберите папку с загруженными видео...",
    "＋ Add File": "＋ Добавить файл",
    "Enter video file path:": "Введите путь к видеофайлу:",
    "📁 Select Folder": "📁 Выбрать папку",
    "Search file / title / cast / tag...": "Поиск по файлу / названию / актерам / тегу...",
    "File creation date": "Дата создания файла",
    "Search actress...": "Поиск актрисы...",
    "Grouped": "По группам",
    "➕ New group": "➕ Новая группа",
    "Group name": "Название группы",
    "Group name is required": "Укажите название группы",
    "Edit group name": "Изменить название группы",
    "Rename group": "Переименовать группу",
    "Delete group": "Удалить группу",
    "Delete this group? Actresses in it will be moved to the default group.": "Удалить эту группу? Актрисы из нее будут перемещены в группу по умолчанию.",
    "The default group cannot be deleted": "Группу по умолчанию нельзя удалить",
    "A group with this name already exists": "Группа с таким названием уже существует",
    "Drag actresses here": "Перетащите сюда актрис",
    "No actresses match the current search in this group.": "В этой группе нет актрис, соответствующих поиску.",
    "➕ New actress": "➕ Новая актриса",
    "No actresses yet. Click \"New actress\" to add one.": "Актрис пока нет. Нажмите «Новая актриса», чтобы добавить ее.",
    "✏️ Edit Downloaded Item": "✏️ Редактирование загруженного файла",
    "✏️ Edit Result Item": "✏️ Редактирование результата",
    "Topic URL": "URL темы",
    "Not set": "Не задан",
    "Post image URL": "URL изображения публикации",
    "⬇ Download / Resolve": "⬇ Скачать / определить",
    "Remove image": "Удалить изображение",
    "Title": "Название",
    "Production date": "Дата выпуска",
    "Duration": "Длительность",
    "Size": "Размер",
    "Comments / AI context": "Комментарии / контекст для ИИ",
    "Notes or context for this item...": "Заметки или контекст этого элемента...",
    "Cancel": "Отмена",
    "💾 Save": "💾 Сохранить",
    "🏷️ Add tag": "🏷️ Добавить тег",
    "Tag name": "Название тега",
    "Available Tags": "Доступные теги",
    "Rename tags, change their colors, or delete them across Results and Downloaded. Each row saves immediately. Add tags to items in either tab.": "Переименовывайте теги, меняйте их цвета или удаляйте их в результатах и загрузках. Каждая строка сохраняется сразу. Добавляйте теги к элементам в любой из этих вкладок.",
    "No tags yet. Add a tag to an item in Results or Downloaded.": "Тегов пока нет. Добавьте тег к элементу в результатах или загрузках.",
    'Delete tag "{tag}" from all Results and Downloaded items? This cannot be undone.': 'Удалить тег «{tag}» из всех результатов и загрузок? Это действие нельзя отменить.',
    "Failed to load tags": "Не удалось загрузить теги",
    "Failed to update tag": "Не удалось обновить тег",
    "Tag name is required": "Укажите название тега",
    "Tag not found": "Тег не найден",
    "A tag with this name already exists": "Тег с таким названием уже существует",
    "Invalid tag color": "Недопустимый цвет тега",
    "Tag updated across Results and Downloaded.": "Тег обновлен в результатах и загрузках.",
    "Tag deleted from Results and Downloaded.": "Тег удален из результатов и загрузок.",
    "Color (optional)": "Цвет (необязательно)",
    "No color": "Без цвета",
    "Existing tags — click to assign:": "Существующие теги — нажмите, чтобы назначить:",
    "🔗 Set Topic URL": "🔗 Указать URL темы",
    "🔍 Fetch details": "🔍 Загрузить данные",
    "🎭 New actress": "🎭 Новая актриса",
    "🎭 Actress": "🎭 Актриса",
    "Picture URL": "URL изображения",
    "Name": "Имя",
    "Other names": "Другие имена",
    "+ Add": "+ Добавить",
    "🗑 Delete": "🗑 Удалить",
    "🗑 Delete DB record": "🗑 Удалить запись из БД",
    "🗑 Delete File": "🗑 Удалить файл",
    "Delete this database record? The file will stay on disk and be added again on the next refresh.": "Удалить эту запись из базы данных? Файл останется на диске и будет добавлен снова при следующем обновлении.",
    "Images": "Изображения",
    "Loading images...": "Загрузка изображений...",
    "🔐 Captcha required": "🔐 Требуется капча",
    "Enter the code shown in the image below:": "Введите код с изображения:",
    "Submit": "Отправить",
    "Enter code...": "Введите код...",
    "Label": "Метка",
    "Forum URL": "URL форума",
    "Remove tag": "Удалить тег",
    "Add or assign tag": "Добавить или назначить тег",
    "Pick a custom color": "Выбрать свой цвет",
    "Tag color": "Цвет тега",
    "Hold Ctrl/Cmd to select multiple tags": "Удерживайте Ctrl/Cmd, чтобы выбрать несколько тегов",
    "Use \"Set topic URL\" from the popup menu to change this": "Используйте «Указать URL темы» в меню, чтобы изменить значение",
    "Topic URL is the item's identity and can't be changed here": "URL темы — идентификатор элемента, его нельзя изменить здесь",
    "File size is set automatically from disk — click Refresh to update it": "Размер файла определяется автоматически — нажмите «Обновить», чтобы обновить его",
    "e.g. favorite, rewatch, 4k": "например, favorite, rewatch, 4k",
    "Primary name": "Основное имя",
    "Add alternate name...": "Добавить альтернативное имя...",
    "Fetch actress data from Boobpedia": "Загрузить данные об актрисе с Boobpedia",
    "Fetch actress data from IAFD": "Загрузить данные об актрисе с IAFD",
    "Loading...": "Загрузка...",
    "Previewing from the web — Save or Download/Resolve to store a local copy": "Предпросмотр из интернета — сохраните или скачайте, чтобы сохранить локальную копию",
    "Language": "Язык",
    "Interface language": "Язык интерфейса",
    "Local network sharing": "Общий доступ по локальной сети",
    "Share a read-only Downloaded library with devices on your network. Keep this app running. HTTP sharing is intended for a trusted local network; do not forward this port to the internet.": "Откройте устройствам в вашей сети доступ к библиотеке загруженных файлов только для чтения. Оставьте приложение запущенным. Общий доступ по HTTP предназначен для доверенной локальной сети; не открывайте этот порт для доступа из интернета.",
    "Enable LAN sharing": "Включить общий доступ по локальной сети",
    "Port": "Порт",
    "Access key (password)": "Ключ доступа (пароль)",
    "Generated when saved": "Будет создан при сохранении",
    "On the other device, open an endpoint above. Sign in with the username and access key shown here. Allow incoming connections through your firewall if prompted.": "На другом устройстве откройте один из адресов выше. Войдите с указанными здесь именем пользователя и ключом доступа. При появлении запроса разрешите входящие подключения в брандмауэре.",
    "Save sharing settings": "Сохранить настройки общего доступа",
    "Refresh addresses": "Обновить адреса",
    "Sharing is running.": "Общий доступ включен.",
    "Sharing is off.": "Общий доступ выключен.",
    "Unable to load sharing settings": "Не удалось загрузить настройки общего доступа",
    "Unable to update sharing": "Не удалось обновить настройки общего доступа",
    "Use a port from 1024 to 65535, and provide text for the username and access key.": "Укажите порт от 1024 до 65535, а имя пользователя и ключ доступа задайте текстом.",
    "Could not start sharing: {message}": "Не удалось включить общий доступ: {message}",
    "Screen time today": "Время в приложении сегодня",
    "Screen Time": "Время в приложении",
    "Only time while this app window is active is counted. Statistics cover the last 14 days, including today.": "Учитывается только время, когда окно приложения активно. Статистика включает последние 14 дней, включая сегодня.",
    "Enable screen time tracking": "Включить учет времени в приложении",
    "Duplicate Topics": "Дубликаты тем",
    "When a crawl finds the same video in multiple qualities with the same duration, hide versions that do not match your preferred quality.": "Если при сканировании найдены версии одного видео в разном качестве с одинаковой длительностью, скрывать версии, не соответствующие предпочтительному качеству.",
    "Automatically hide duplicate qualities": "Автоматически скрывать дубликаты в другом качестве",
    "Preferred video quality": "Предпочтительное качество видео",
    "Last 14 days": "Последние 14 дней",
    "Date": "Дата",
    "Active time": "Активное время",
    "Daily active screen time for the last 14 days": "Ежедневное активное время в приложении за последние 14 дней",
    "English": "English",
    "Russian": "Русский",
    "Forum:": "Форум:",
    "File:": "Файл:",
    "Date:": "Дата:",
    "Comment:": "Комментарий:",
    "Please enter the captcha code": "Введите код капчи",
    "Submitting...": "Отправка...",
    "Code submitted! Waiting for login...": "Код отправлен! Ожидание входа...",
    "Failed to submit code — challenge expired": "Не удалось отправить код — срок действия проверки истек",
    "🔍 Screens": "🔍 Скриншоты",
    "⬇ Torrent": "⬇ Торрент",
    "➕ Add": "➕ Добавить",
    "✅ Added": "✅ Добавлено",
    "⚠️ Exists": "⚠️ Уже есть",
    "← Prev": "← Назад",
    "Next →": "Далее →",
    "🔗 Set topic URL": "🔗 Указать URL темы",
    "🔄 Refresh details": "🔄 Обновить данные",
    "▶ Play": "▶ Воспроизвести",
    "📂 Show in Finder": "📂 Показать в Finder",
    "No tags yet": "Тегов пока нет",
    "No tags yet.": "Тегов пока нет.",
    "⏳ Running...": "⏳ Выполняется...",
    "Config saved!": "Настройки сохранены!",
    "CSV exported!": "CSV экспортирован!",
    "Are you sure you want to delete ALL hidden topics from the database? This cannot be undone.": "Удалить ВСЕ скрытые темы из базы данных? Это действие нельзя отменить.",
    "Clear TurboImageHost cookies, local storage, and cache? This closes any active verification window and cancels its current image resolution. Your app settings, Pornolab login, saved results, and screenshot cache will not be changed.": "Очистить cookies, локальное хранилище и кэш TurboImageHost? Все активные окна проверки будут закрыты, а текущие операции определения изображений отменены. Настройки приложения, вход в Pornolab, сохраненные результаты и кэш скриншотов не изменятся.",
    "No results yet. Run a crawl first.": "Результатов пока нет. Сначала запустите сканирование.",
    "No topics found.": "Темы не найдены.",
    "topics": "тем",
    "search": "поиск",
    "in DB": "в базе",
    "★ fav actresses": "★ избранные актрисы",
    "👁 Show": "👁 Показать",
    "🙈 Hide": "🙈 Скрыть",
    "Refresh details for \"{title}\"?": "Обновить данные для «{title}»?",
    "Error: {message}": "Ошибка: {message}",
    "Failed to reload details: {message}": "Не удалось обновить данные: {message}",
    "Delete this topic from the database? This cannot be undone.": "Удалить эту тему из базы данных? Это действие нельзя отменить.",
    "Topic not found in database.": "Тема не найдена в базе данных.",
    "Failed to delete: {message}": "Не удалось удалить: {message}",
    "{count} results found": "Найдено результатов: {count}",
    "{count} actress(es)": "Актрис: {count}",
    "Enter a search phrase": "Введите поисковую фразу",
    "Loading page {page}...": "Загрузка страницы {page}...",
    "Starting search...": "Запуск поиска...",
    "No results found.": "Результаты не найдены.",
    "No results": "Нет результатов",
    "Refreshing...": "Обновление...",
    "Scanning...": "Сканирование...",
    "No downloaded files found.": "Загруженные файлы не найдены.",
    "No items match the current filter.": "Нет элементов, соответствующих текущему фильтру.",
    "Refreshing details...": "Обновление данных...",
    "Delete this downloaded file and its database entry?": "Удалить этот файл и его запись в базе данных?",
    "Enter a URL first": "Сначала введите URL",
    "Resolving & downloading...": "Определение и скачивание...",
    "✅ Image updated": "✅ Изображение обновлено",
    "⚠️ Couldn't resolve/download — URL saved without preview": "⚠️ Не удалось определить или скачать изображение — URL сохранен без предпросмотра",
    "⚠️ Couldn't resolve — original kept": "⚠️ Не удалось определить изображение — сохранен исходный вариант",
    "Image cleared": "Изображение удалено",
    "Item updated": "Элемент обновлен",
    "Scan folder \"{folder}\"?\n\nThis will purge existing downloaded data and search pornolab for each video file.": "Сканировать папку «{folder}»?\n\nСуществующие данные о загрузках будут удалены, а для каждого видео будет выполнен поиск на Pornolab.",
    "Delete this actress? This cannot be undone.": "Удалить эту актрису? Это действие нельзя отменить.",
    "Name is required": "Укажите имя",
    "Fetching from {provider}...": "Загрузка данных из {provider}...",
    "Remove from favorites": "Удалить из избранного",
    "Add to favorites": "Добавить в избранное",
    "Open in Downloaded": "Открыть в разделе «Загруженные»",
    "Open in Results": "Открыть в разделе «Результаты»",
    "Search forums": "Искать на форумах",
    "Enter a tag name first": "Сначала введите название тега",
    "Tag \"{tag}\" is already on this item": "Тег «{tag}» уже назначен этому элементу",
    "Tag \"{tag}\" added": "Тег «{tag}» добавлен",
    "Scraping topic images...": "Получение изображений темы...",
    "No images found from supported hosts.": "На поддерживаемых хостингах изображения не найдены.",
  },
};

function getLocale() {
  const saved = window.localStorage.getItem("prnlb-locale");
  if (saved === "ru" || saved === "en") return saved;
  return navigator.language?.toLowerCase().startsWith("ru") ? "ru" : "en";
}

function localeText(source) {
  return UI_TRANSLATIONS[getLocale()]?.[source] || source;
}

function canonicalUiText(value) {
  if (getLocale() === "en") return value;
  const entry = Object.entries(UI_TRANSLATIONS.ru).find(([, translated]) => translated === value);
  return entry ? entry[0] : value;
}

function t(source, values = {}) {
  let text = localeText(source);
  for (const [key, value] of Object.entries(values)) text = text.replaceAll(`{${key}}`, String(value));
  return text;
}

function translateNode(node) {
  const source = node.nodeValue || "";
  const trimmed = source.trim();
  if (!trimmed) return;
  const translated = localeText(trimmed);
  if (translated !== trimmed) node.nodeValue = source.replace(trimmed, translated);
}

function isUiTextElement(element) {
  return element.matches("title, h1, h2, h3, label, button, option, p, pre.log-output, .subtitle, .card-description, .empty-state, .modal-title, .label, .status-msg, .carousel-loading, .carousel-counter, #carousel-progress-text, .popup-menu-item, .btn, .tab, .help-icon");
}

function applyTranslations(root = document) {
  const elements = root === document
    ? Array.from(document.querySelectorAll("*"))
    : [root, ...root.querySelectorAll("*")];
  for (const element of elements) {
    if (element.dataset.i18n) element.textContent = t(element.dataset.i18n);
    if (element.dataset.i18nPlaceholder) element.placeholder = t(element.dataset.i18nPlaceholder);
    if (element.dataset.i18nTitle) element.title = t(element.dataset.i18nTitle);
    if (element.dataset.i18nAriaLabel) element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
    if (element.dataset.i18nAlt) element.setAttribute("alt", t(element.dataset.i18nAlt));
    for (const attr of ["placeholder", "title", "aria-label"]) {
      const value = element.getAttribute(attr);
      if (value && (isUiTextElement(element) || element.dataset.i18n || element.dataset.i18nPlaceholder || element.dataset.i18nTitle)) {
        const translated = localeText(value);
        if (translated !== value) element.setAttribute(attr, translated);
      }
    }
    if (isUiTextElement(element) || element.dataset.i18n) {
      for (const child of element.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) translateNode(child);
      }
    }
  }
  document.documentElement.lang = getLocale();
}

function setupLocalePicker() {
  const picker = document.getElementById("cfg-language");
  if (!picker) return;
  picker.value = getLocale();
  picker.addEventListener("change", () => {
    window.localStorage.setItem("prnlb-locale", picker.value);
    window.location.reload();
  });
}

applyTranslations();
setupLocalePicker();
const translationObserver = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) applyTranslations(node);
      else if (node.nodeType === Node.TEXT_NODE) translateNode(node);
    }
  }
});
translationObserver.observe(document.body, { childList: true, subtree: true });
