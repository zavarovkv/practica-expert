# practica.expert

Статический сайт на Hugo. Тексты восьми разделов главной страницы находятся в `content/_index.md`, шаблоны в `layouts/`. Список направлений используется и на странице, и в форме. За типографику отвечает Beauty.css с настройками из `assets/fonts.css`. Сетка и цвета главной страницы вынесены в `assets/home.css`. Меню собрано из `layouts/_partials/navigation.html`, `assets/navigation.css` и `assets/navigation.js`. У каждого направления свой якорь из поля `id`. Из меню и с первого экрана он ведёт к примеру задачи. Кнопка выбора темы подставляет её в черновик.

Форма в `layouts/_partials/request.html` работает локально. Скрипт `assets/request.js` составляет черновик, позволяет вернуться к редактированию и копирует текст по нажатию кнопки. Обязательно только описание задачи. Скрипт не отправляет данные и не записывает их в хранилище браузера.

## Локальный запуск

Для воспроизводимой сборки используйте Hugo 0.154.5. Внешние темы и npm не требуются.

```sh
hugo server
```

Откройте [localhost:1313](http://localhost:1313/). Для проверки итоговой сборки выполните `hugo --minify --panicOnWarning`. Каталог `public/` создаётся заново при сборке и не входит в исходники.

## Публикация

В [Settings → Pages](https://github.com/zavarovkv/practica-expert/settings/pages) выбраны GitHub Actions и домен `practica.expert`. Workflow [Publish Hugo](https://github.com/zavarovkv/practica-expert/actions/workflows/hugo.yml) проверяет в Chrome вёрстку, шрифты и работу формы на ширинах от 320 до 1440 пикселей, в том числе по обе стороны точек переключения меню и колонок. Публикация запускается только из `main`. Готовый каталог `public/` передается в Pages как артефакт. Старая ветка `gh-pages` больше не обновляется.

На время разработки у главной страницы включён `noindex`. Перед открытием сайта для поисковых систем удалите этот параметр в `content/_index.md` и включите генерацию карты сайта в `hugo.toml`.

## Шрифты и Beauty.css

Hugo объединяет [Beauty.css](https://github.com/zavarovkv/beauty-css/tree/ec32571fedc9e89838c99629c60db93c3ae52223) и `assets/fonts.css` в один файл. Копия `dist/beauty.min.css` с лицензией хранится в `assets/vendor/beauty/`. Обновляйте оба файла вместе, сверяя SHA-256 с `dist/manifest.json` библиотеки. Заголовки H1 и H2 набраны ALS Sourdine Medium, текст — ALS Story Regular, Italic и Bold, цитаты — ALS Mirta Regular, код — OpenMono.

Список файлов и контрольные суммы находятся в `data/fonts.json`. Для первой сборки Hugo загружает пять начертаний ALS с сайта владельца `zavarov.com` и сверяет SHA-256. При ошибке сборка останавливается. Для работы без сети можно положить исходные файлы под `assets/private-fonts/` по путям из списка. Они исключены из Git. Для стабильной первой отрисовки Hugo встраивает Story Regular, Story Bold, Sourdine Medium и Mirta Regular в кешируемый файл стилей. Браузер загружает курсив и OpenMono с домена страницы по мере необходимости. В Chrome проверяются положение текста и кнопок до и после загрузки шрифтов, а также сдвиги при обновлении страницы. Использование ALS для другого сайта требует отдельной проверки условий лицензии.

Обычные Markdown-страницы используют `layouts/page.html`, разделы с дочерними страницами — `layouts/section.html`. Для них сохранена стандартная вёрстка Beauty.css.

## Подключение домена через Яндекс Облако

[Check Pages DNS](https://github.com/zavarovkv/practica-expert/actions/workflows/check-dns.yml) при изменении скриптов проверяет зону до переключения. Для проверки действующего сайта запустите **Run workflow** с включенным `require_live`. Успешный результат требует делегирования Яндексу, действительного HTTPS для обоих имен и перехода с www на основной адрес. Анализ DNS не меняет записи и не запускает публикацию.

1. Выберите нужный каталог в [Yandex Cloud Shell](https://yandex.cloud/ru/docs/console/quickstart/cloud-shell). Из корня репозитория запустите `python3 scripts/yandex_dns.py`. Скрипт проверит зону, покажет план и запросит подтверждение перед добавлением записей. Новая публичная зона и запросы [тарифицируются](https://yandex.cloud/ru/docs/dns/pricing).
2. Сравните записи с текущей зоной REG.RU. Сохраните MX, TXT, CAA, записи поддоменов и другие используемые записи. Если включён DNSSEC, сначала согласуйте смену ключей и DS с провайдерами. Скрипт настраивает только адреса сайта.
3. Проверьте ответы обоих серверов Яндекса до [смены DNS-серверов в REG.RU](https://help.reg.ru/support/dns-servery-i-nastroyka-zony/rabota-s-dns-serverami/kak-propisat-dns-dlya-domena-v-lichnom-kabinete-reg-ru).

```sh
for ns in ns1.yandexcloud.net ns2.yandexcloud.net; do
  dig +short "@$ns" practica.expert A
  dig +short "@$ns" www.practica.expert CNAME
done
```

Каждый сервер должен вернуть [адреса GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` и `zavarovkv.github.io.` для www.

После проверки укажите в REG.RU свой список DNS-серверов — `ns1.yandexcloud.net` и `ns2.yandexcloud.net`. Когда GitHub выпустит сертификат, включите **Enforce HTTPS** в настройках Pages и проверьте перенаправление с `www.practica.expert` на `https://practica.expert/`.
