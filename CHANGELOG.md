# Changelog

## 0.25.2 — 2026-12-25

### Исправления

**На V5 в промпт больше ничего не дописывается.** Раньше расширение само добавляло в конец каждого запроса к V5 слова `soft painterly shading`. С чужими стилями они мешали. Теперь уходят только стиль и сцена. Если эта приписка вам нравилась, допишите её в свой стиль.

**«Шум» теперь работает и на V5.** Раньше на V5 эта настройка не отправлялась, и NovelAI рисовал с расписанием native, что бы ни было выбрано. Теперь уходит выбранное расписание, по умолчанию karras, а строка «Шум» есть в тонких настройках и для V5 (свой аккаунт). Картинки на V5 с прежним сидом после обновления выйдут немного другими. Через прокси на V5 всё по-старому. Чтобы это заработало, обновите папку плагина `nai-vibe` на сервере и перезапустите таверну.

## 0.25.1 — 2026-12-25

### Исправления

**Две картинки сразу больше не упираются в «Concurrent generation is locked».** Когда два запроса к NovelAI с одного аккаунта приходили в один момент, второй получал отказ и ждал 10 секунд до повтора. Теперь серверный плагин ставит их в очередь и рисует подряд. Чтобы это заработало, обновите папку плагина `nai-vibe` на сервере (в ней появился файл `queue.mjs`) и перезапустите таверну.

## 0.25.0 — 2026-12-22

### Изменения

**Тег картинки больше не может позвать чужой сервер.** При показе сообщения расширение проверяет, на месте ли файл картинки. Теперь оно спрашивает только о файлах из папки картинок самой таверны, любой другой адрес не трогает.

**Картинки одного ответа рисуются по очереди.** Раньше все платные запросы уходили разом. Теперь на каждой заглушке написано, какая она по счёту («2 из 6»); ту, что ждёт очереди, можно остановить до запроса.

**Импорт стилей спрашивает.** Если в файле другая версия стиля или негатива, который у вас уже есть, расширение спросит, заменить ли его. «Нет» оставляет ваш и добавляет версию из файла рядом.

**Запасная копия портретов у каждого аккаунта своя.** Важно, если в таверне включены аккаунты и двое пользуются одним браузером.

**«Нарисовано сегодня»** в панели: сколько картинок пришло за день.

**«Скопировать журнал»** внизу панели: чтобы отправить журнал тому, кто помогает разобраться.

### Changes

**A picture tag can no longer call a foreign server.** When a message is shown the extension checks that the picture's file is still there. It now asks only about files in the tavern's own picture folder and leaves every other address alone.

**The pictures of one reply are drawn one after another.** All the paid requests used to go out at once. Every placeholder now says which one it is ("2 of 6"), and one that is waiting its turn can be stopped before it is requested.

**Style import asks first.** When the file has another version of a style or negative you already have, the extension asks whether to replace it. "No" keeps yours and adds the version from the file next to it.

**Each account has its own backup of portraits.** This matters when the tavern has accounts switched on and two people use one browser.

**"Drawn today"** in the panel: how many pictures arrived today.

**"Copy log"** at the bottom of the panel: to send the log to whoever is helping you.

## 0.24.1 — 19 December 2026

Список изменений ведётся с этой версии. / The changelog starts from this version.
