# [PRACTICA](https://practica.expert/)

A Hugo site for corporate training. Edit the homepage in [content/_index.md](content/_index.md).

Run `hugo server` with Hugo 0.154.5. The first build fetches and verifies the ALS fonts.

Run `npm ci --ignore-scripts && npm test` with Node.js 20+, Python 3.9+ and Chrome. Keep port 1313 free.

[GitHub Actions](https://github.com/zavarovkv/practica-expert/actions/workflows/hugo.yml) tests and publishes `main` to Yandex Object Storage.
