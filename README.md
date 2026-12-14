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
