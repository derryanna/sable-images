# Sable Images

Inline pictures, a wardrobe and character portraits for SillyTavern.

The model writes a picture instruction inside its reply, the extension draws the picture and puts it in the message. It reads the same instruction format as SLAY Images, so presets and blocks written for SLAY keep working.

The menu is in English and Russian: it follows the language of your tavern, and **Menu language** at the bottom of the panel changes it. Tested on SillyTavern 1.18.

[По-русски](#ru)

## Install

1. In SillyTavern, open **Extensions → Install extension**, paste this repository's URL and install.
2. Reload SillyTavern.
3. Open **Extensions → Sable Images**.

## Quick start

1. **Connection**: choose what draws the pictures (NovelAI, an OpenAI-compatible service, or Gemini), fill in the address and key if that service needs them, press **Check**.
2. **Picture**: choose the model, the size and a style.
3. Make sure your preset tells the model to write picture instructions (see below).
4. Send a message. A picture appears where the model placed the instruction.

Every picture has its own redraw button, also when it came out broken. Tap a picture to see it on the whole screen: zoom, the words it was drawn from, arrows to the other pictures of the chat, save and redraw. While a picture is redrawn the old one stays in place; a picture that failed says what to do next.

## The picture instruction

The model has to write a tag like this in its reply:

```html
<img data-iig-instruction='{"style":"anime","prompt":"A girl walking in the rain","aspect_ratio":"16:9"}' src="[IMG:GEN]">
```

The older form `[IMG:GEN:{…}]` is read too. Ready-made preset prompts from the SLAY Images author work unchanged: <https://wewwaistyping.github.io/slayimagespromts/>

Turn on **ExtBlocks** in the panel if your pictures come from an ExtBlocks block and not from the reply itself.

## What it can do

- **Three services.** NovelAI (V5 and V4.5 models), any OpenAI-compatible image service (nano banana, GPT Image and others), Gemini.
- **Three ways to NovelAI.** Your own account (the token is taken from the tavern, no key in the panel), a proxy, or Naistera. A proxy that passes NovelAI's own request format (`/ai/generate-image`) gets two and more characters as separate prompts, so their looks do not mix, and on V5 also the portraits and worn clothes as references.
- **Rows only when they apply.** The panel shows a setting only if the chosen service and model can use it.
- **Saved connections.** Keep several connections and switch between them. A key is used only for the service and address it was entered for.
- **Styles and negatives** for NovelAI: a library with favourites and sorting, and a gallery of pictures inside the window: one scene drawn in every style, for the model you use. A tap tries a style on your next pictures, then you keep it or go back; your own choice is not touched meanwhile. The style's name is shown under each picture.
- **Styles for the other services.** Keep several style texts and switch between them with a tap, or take a ready-made one from a catalogue with pictures.
- **A check that says what it checked.** On a NovelAI account: whether the token is accepted, the plan and the Anlas left, and whether the server plugin is there. A line under the button names the next step until the first picture is drawn, with a starter instruction to copy into your chat preset.
- **Wardrobe.** Add pictures of clothes and hair, crop them when adding, tap to wear. What is worn is sent with the picture request as text, as a photo, or both, and a short note tells the chat model what the characters have on. Items can belong to one character, to you, or be shared. Tags by occasion (yours only, never sent to a model) narrow the list together with the section and the search. An outfit change can be undone, and the separates a full outfit pushed off come back with one tap. A photo can be replaced without losing the item's details, and one item can be saved as a PNG that carries its description, to send to someone or to take in (files made by SLAY Images are read as well). The extra people you added in Portraits each get a tab of their own next to the two main ones, and «＋» adds one by name: their clothes go into a picture only when they are named in it, the note for the chat model gets a line for each of them, and on NovelAI the clothes are written into that person's own character prompt. The outfit hangs on the person, so renaming them keeps it.
- **Outfit descriptions by a model.** Choose one of the tavern's own connection profiles; it describes each new item from its picture. Nothing is chosen for you.
- **Portraits.** Reference pictures for the character, for you and for extra people. They are sent only for those named in the picture's prompt: names are separated by commas and matched whole; a row with no name typed is found by any word of the card's or the persona's own name. Every row has its own send switch, kept per character. Save a face with its names as a look and put it into any row in two taps; recent pictures and paste from the clipboard are in the row's menu. The window says why portraits are not sent with the current connection, and a folded line under each picture lists which portraits went with it.
- **A fixed look.** Under every person in Portraits there is a "Look" line: type how they look once (or take it from the card) and the same words go into every picture the person is named in, with or without a portrait. On NovelAI they go into that person's own part. The ready blocks and the chat model are told not to describe that person's face again. Under a NovelAI picture the name of the negative stands next to the style.
- **Draw from words.** A thing for the wardrobe or a face for a portrait from a few typed words, with the service you already use. The thing is drawn alone on a plain background and your words become its description; a face is drawn as head and shoulders and goes through the crop frame into the row. Draw again and pick among the last four tries; nothing is saved before you take one. A line says what draws it and what a try costs before you press the button, and on a NovelAI account it is always the free size. Only your words are sent: no portraits, clothes or paid references. For a face, the words can be taken from the character card by the chat model.
- **The previous picture for continuity.** One checkbox (off by default) for the OpenAI-compatible and Gemini services: the nearest picture drawn earlier in the chat goes along as one more reference.
- **Reference limits by the documentation.** Up to 14 pictures per request for Gemini image models, 16 for GPT Image, 5 for the rest.
- **A little helper.** On a fresh install a small black cat walks you through five short steps on top of the panel: what draws (with a real check), the preset (with a starter instruction to copy), who describes clothes (one tap or any connection profile), where is what. It goes quiet after your first picture or on "Do not show again", and comes back with "Show the helper again". Every bigger window has a "?" with a few lines about it. All its lines are fixed texts: it asks no model and never writes into the chat.
- **A mini library.** Six short pages inside the extension: the first picture in five steps, no picture at all, ExtBlocks, what each failure means, steps / CFG / sampler / seed, the face does not look alike. "Why?" on a failed picture opens the page at exactly that reason. The pages are fixed texts: no internet, no model.
- **Ready blocks for ExtBlocks.** Three files in the `blocks` folder, with a Download button in the library (the first one in the helper too): `sable-picture.json` (one picture per reply, any service), `naicom_q.json` (a quiet comic page, for NovelAI) and `sable-manhua.json` (a manhua page: wide panels from top to bottom, for NovelAI). Import them with ExtBlocks' own Import. They arrive switched off and hold no connection: you choose yours in ExtBlocks.
- **A "Draw" button.** With ExtBlocks installed there is a button under the last reply: its menu holds your own ExtBlocks blocks, and a picture is drawn only when you tap. ExtBlocks itself writes the block, with its own preset, so the block may stay switched off there. The block chosen last time is the first row. The "Blocks for the button" window says which blocks the menu shows and under which names; it also has "show the description before drawing": the block's words can be changed or cancelled before a picture is spent. The first tick of the same window switches the button off. Without ExtBlocks there is no button.
- **Coming from SLAY Images.** On first start your SLAY settings, wardrobe, portraits and style library are copied over. SLAY's own data is not changed. If both extensions are on, this one waits and says so in its panel.

## NovelAI with your own account: the server plugin

Vibe Transfer, Precise Reference and separate character prompts need a small server plugin, because the tavern's own NovelAI route cannot send them. Without the plugin pictures are still drawn, without these three things.

1. Copy the folder `server-plugin/nai-vibe` into `SillyTavern/plugins/`.
2. In `config.yaml` set `enableServerPlugins: true`.
3. Restart SillyTavern and press **Check** in the panel.

The NovelAI key stays on the server and never reaches the browser.

Pictures that cost Anlas are drawn only after you turn on **Allow paid pictures (Anlas)**. Until then a request is reduced to the free size and steps.

## Not in yet

These exist in SLAY Images and are not here: Naistera as a separate service with video, the «custom» request format and quality and size fields for GPT Image.

## For developers

`npm test` runs the unit tests (Node 22 or newer, no dependencies). `npm run look` opens a look-only page with a fake tavern for layout work.

## Credits and licence

Built as a smaller replacement for [SLAY Images](https://github.com/wewwaistyping/SLAYimages) and compatible with its picture instructions and data. Licence: AGPL-3.0.

---

<a id="ru"></a>

# Sable Images (по-русски)

Картинки прямо в ответе, гардероб и портреты персонажей для SillyTavern.

Меню на русском и английском: язык берётся из таверны, а строка **Язык меню** внизу панели его меняет.

Модель пишет в ответе инструкцию для картинки, расширение рисует её и ставит в сообщение. Формат инструкции тот же, что у SLAY Images, поэтому пресеты и блоки для SLAY работают без правок.

## Установка

1. В SillyTavern: **Расширения → Установить расширение**, вставьте адрес этого репозитория.
2. Перезагрузите SillyTavern.
3. Откройте **Расширения → Sable Images**.

## Быстрый старт

1. **Подключение**: выберите, чем рисуем (NovelAI, OpenAI-совместимый сервис или Gemini), впишите адрес и ключ, если сервису они нужны, нажмите **Проверить**.
2. **Картинка**: модель, размер, стиль.
3. В пресете должен быть промпт, который просит модель писать инструкции для картинок. Готовые промпты автора SLAY Images подходят как есть: <https://wewwaistyping.github.io/slayimagespromts/>
4. Отправьте сообщение. Картинка появится там, где модель поставила инструкцию.

У каждой картинки своя кнопка перерисовки, у сломанной тоже. Тап по картинке открывает её на весь экран: зум, описание, по которому она нарисована, стрелки к другим картинкам чата, сохранение и перерисовка. Пока картинка перерисовывается, старая остаётся на месте; картинка, которая не получилась, говорит, что делать дальше. Если картинки приходят из блока ExtBlocks, включите **ExtBlocks** в панели.

## Что умеет

- **Три сервиса.** NovelAI (V5 и V4.5), любой OpenAI-совместимый сервис картинок (банана, GPT Image и другие), Gemini.
- **Три пути к NovelAI.** Свой аккаунт (токен берётся из таверны), прокси или Naistera. Прокси, который пропускает родной формат NovelAI (`/ai/generate-image`), получает двух и больше персонажей раздельными промптами, так что их внешность не смешивается, а на V5 ещё и портреты с надетой одеждой как референсы.
- **Только нужные строки.** Настройка видна, только если выбранный сервис и модель её понимают.
- **Сохранённые подключения.** Несколько подключений и переключение между ними. Ключ уходит только на тот сервис и адрес, для которых его вписали.
- **Стили и негативы** для NovelAI: библиотека с избранным и сортировкой и галерея картинок прямо в окне: одна сцена в каждом стиле, для вашей модели. Тап примеряет стиль на следующих картинках, потом его можно оставить или вернуться; ваш выбранный стиль при этом не меняется. Название стиля подписано под каждой картинкой.
- **Стили для других сервисов.** Несколько сохранённых текстов стиля с переключением одним тапом и каталог готовых стилей с картинками.
- **Проверка, которая говорит, что проверила.** На аккаунте NovelAI: принят ли токен, план и остаток Anlas, есть ли серверный плагин. Строка под кнопкой подсказывает следующий шаг, пока не нарисована первая картинка, и даёт пример инструкции для пресета чата.
- **Гардероб.** Добавьте картинки одежды и причёсок, обрежьте при добавлении, наденьте одним нажатием. Надетое уходит в запрос картинки текстом, фото или и так и так, а чат-модель получает короткую заметку о том, что на ком надето. Вещь может быть общей, своей у персонажа или вашей. Теги по случаю (только для вас, в модель не уходят) сужают список вместе с разделом и поиском. Смену наряда можно отменить, а раздельные вещи, которые снял комплект, возвращаются одним нажатием. Фото вещи можно заменить, не теряя её данных, а одну вещь можно сохранить PNG-файлом с описанием внутри: переслать кому-то или принять такой файл (файлы из SLAY Images тоже читаются). У каждого, кого вы добавили в «Портретах» сверх двоих главных, своя вкладка в гардеробе, а «＋» добавляет человека по имени: его одежда уходит в картинку, только когда он назван в её описании, в заметке для модели чата у каждого своя строка, а на NovelAI одежда пишется в собственный промпт этого персонажа. Наряд держится за человеком, так что при переименовании он остаётся.
- **Описание одежды моделью.** Выберите один из профилей подключения самой таверны: он опишет новую вещь по картинке. По умолчанию ничего не выбрано.
- **Портреты.** Референсы для персонажа, для вас и для других людей. Уходят только за тех, кто назван в промпте картинки: имена пишутся через запятую и ищутся целиком; строку без вписанного имени находит любое слово из имени карточки или персоны. У каждой строки свой переключатель «слать», отдельный для каждого персонажа. Лицо с именами сохраняется как облик и ставится в любую строку в два касания; недавние картинки и вставка из буфера есть в меню строки. Окно говорит, почему портреты не уходят с текущим подключением, а под каждой картинкой есть свёрнутая строка: какие портреты с ней ушли.
- **Закреплённая внешность.** Под каждым человеком в «Портретах» есть строка «Внешность»: впишите её один раз (или возьмите из карточки), и те же слова пойдут в каждую картинку, где человек назван, с портретом или без. На NovelAI они встают в его собственную часть. Готовым блокам и модели чата сказано не описывать лицо этого человека заново. Под картинкой NovelAI рядом со стилем стоит название негатива.
- **Рисование по словам.** Вещь для гардероба или лицо для портрета по нескольким словам, тем сервисом, который у вас уже подключён. Вещь рисуется одна на ровном фоне, а ваши слова становятся её описанием; лицо рисуется по плечи и через рамку обрезки встаёт в строку. Можно рисовать ещё и выбирать из последних четырёх попыток; пока вы не взяли картинку, ничего не сохраняется. До нажатия кнопки написано, чем рисуется и сколько стоит попытка, а на аккаунте NovelAI размер всегда бесплатный. Уходят только ваши слова: без портретов, одежды и платных референсов. Для лица слова можно взять из карточки персонажа моделью чата.
- **Прошлая картинка для связности.** Одна галочка (по умолчанию выключена) для OpenAI-совместимых сервисов и Gemini: ближайшая нарисованная раньше картинка чата уходит ещё одним референсом.
- **Лимиты референсов по документации.** До 14 картинок на запрос у моделей Gemini, 16 у GPT Image, 5 у остальных.
- **Маленький помощник.** На свежей установке чёрный кот в пять коротких шагов наверху панели показывает: чем рисуем (с настоящей проверкой), пресет (с примером инструкции, который можно скопировать), кто описывает одежду (в одно нажатие или любой профиль подключения), где что лежит. Он замолкает после первой картинки или по галочке «Больше не показывать» и возвращается кнопкой «Показать помощника снова». В шапке каждого большого окна есть «?» с парой строк о нём. Все его слова написаны заранее: модель он не спрашивает и в чат ничего не пишет.
- **Мини-библиотека.** Шесть коротких страниц прямо в расширении: первая картинка за пять шагов, картинки нет совсем, ExtBlocks, что значит каждая причина сбоя, шаги / CFG / сэмплер / сид, лицо не похоже. «Почему?» на несостоявшейся картинке открывает страницу ровно на этой причине. Тексты написаны заранее: без интернета и без модели.
- **Готовые блоки для ExtBlocks.** Три файла в папке `blocks`, кнопка «Скачать» есть в библиотеке (у первого и в помощнике): `sable-picture.json` (одна картинка на ответ, любой сервис), `naicom_q.json` (тихая страница комикса, для NovelAI) и `sable-manhua.json` (страница манхвы: широкие панели сверху вниз, для NovelAI). Импортируются кнопкой Import самого ExtBlocks. Приходят выключенными и без подключения: своё вы выбираете в ExtBlocks.
- **Кнопка «Нарисовать».** Если стоит ExtBlocks, под последним ответом есть кнопка: в её меню ваши собственные блоки ExtBlocks, и картинка рисуется только по нажатию. Блок пишет сам ExtBlocks, своим пресетом, поэтому в ExtBlocks его можно держать выключенным. Выбранный в прошлый раз блок стоит первой строкой. В окне «Блоки для кнопки» отмечается, какие блоки видны в меню и под какими названиями; там же галочка «показывать описание перед рисованием»: слова блока можно поправить или отменить до того, как картинка потрачена. Кнопку можно выключить первой галочкой того же окна. Без ExtBlocks кнопки нет.
- **Переезд со SLAY Images.** При первом запуске настройки, гардероб, портреты и библиотека стилей SLAY копируются сюда. Данные самого SLAY не меняются. Если включены оба расширения, это ждёт и пишет об этом в панели.

## NovelAI со своим аккаунтом: серверный плагин

Вайбы, Precise Reference и раздельные промпты персонажей работают через небольшой серверный плагин. Без него картинки рисуются, но без этих трёх вещей.

1. Скопируйте папку `server-plugin/nai-vibe` в `SillyTavern/plugins/`.
2. В `config.yaml` поставьте `enableServerPlugins: true`.
3. Перезапустите SillyTavern и нажмите **Проверить** в панели.

Ключ NovelAI остаётся на сервере и в браузер не попадает.

Платные картинки (Anlas) рисуются только после переключателя **Разрешить платные картинки (Anlas)**. До этого запрос ужимается до бесплатного размера и шагов.

## Пока нет

Есть в SLAY Images, а здесь нет: Naistera отдельным сервисом с видео, формат запроса «custom» и поля качества и размера для GPT Image.

## Лицензия

AGPL-3.0. Сделано как небольшая замена [SLAY Images](https://github.com/wewwaistyping/SLAYimages), совместимая с его инструкциями и данными.
