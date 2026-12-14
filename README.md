# practica.expert

Статический сайт на Hugo. Текст главной страницы находится в `content/_index.md`, шаблоны в `layouts/`, стили в `assets/site.css`.

## Локальный запуск

Для воспроизводимой сборки используйте Hugo 0.154.5. Внешние темы и npm не требуются.

```sh
hugo server
```

Откройте [localhost:1313](http://localhost:1313/). Для проверки итоговой сборки выполните `hugo --minify --panicOnWarning`. Каталог `public/` создаётся заново при сборке и не входит в исходники.

## Публикация

Исходники хранятся в `main`. GitHub Pages публикует корень ветки `gh-pages`. При изменении `main` GitHub Actions собирает сайт, обновляет эту ветку и запускает публикацию. Проверить результат можно в [Actions](https://github.com/zavarovkv/practica-expert/actions).

Основной адрес — [practica.expert](https://practica.expert/). Файл `static/CNAME` задаёт домен для GitHub Pages. Настройки домена находятся в [Settings → Pages](https://github.com/zavarovkv/practica-expert/settings/pages).

На время разработки у главной страницы включён `noindex`. Перед открытием сайта для поисковых систем удалите этот параметр в `content/_index.md` и включите генерацию карты сайта в `hugo.toml`.

## Подключение домена через Яндекс Облако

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
