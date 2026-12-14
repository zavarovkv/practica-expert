"""Подготовить публичную зону practica.expert для GitHub Pages через yc."""

import json
import subprocess
import sys

DOMAIN = "practica.expert."
WWW = "www." + DOMAIN
TARGETS = {
    (DOMAIN, "A"): {f"185.199.{n}.153" for n in range(108, 112)},
    (WWW, "CNAME"): {"zavarovkv.github.io."},
}


def yc(*args):
    raw = subprocess.check_output(["yc", *args, "--format", "json"], text=True)
    return json.loads(raw)


def fqdn(name):
    return name.rstrip(".").lower() + "."


def missing(records):
    todo = {k: v.copy() for k, v in TARGETS.items()}
    for record in records:
        name, kind = fqdn(record["name"]), record["type"].upper()
        if name != WWW and not (name == DOMAIN and kind in ("A", "AAAA", "CNAME", "ANAME", "ALIAS")):
            continue
        key = name, kind
        data = {fqdn(s) if kind == "CNAME" else s for s in record["data"]}
        if key not in TARGETS or not data <= TARGETS[key]:
            sys.exit(f"Конфликт {name} {kind}. Сначала проверьте запись в Cloud DNS.")
        todo[key] -= data
    return [f"{name} 300 {kind} {value}" for (name, kind), values in todo.items()
            for value in sorted(values)]


def main():
    folder = subprocess.check_output(["yc", "config", "get", "folder-id"], text=True).strip()
    if not folder:
        sys.exit("Выберите каталог в Yandex Cloud.")
    print("Каталог Yandex Cloud", folder)

    def zone(*args):
        return yc("dns", "zone", *args, "--folder-id", folder)

    zones = [z for z in zone("list") if fqdn(z["zone"]) == DOMAIN]
    if len(zones) > 1 or (zones and not any(zones[0].get(k) is not None
                                          for k in ("public_visibility", "publicVisibility"))):
        sys.exit("Проверьте тип зоны в консоли. Нужна одна публичная зона practica.expert.")

    if zones:
        zone_id = zones[0]["id"]
        print("Найдена публичная зона", zone_id)
        todo = missing(zone("list-records", "--id", zone_id))
    else:
        print("Будет создана платная публичная зона. Тарифы https://yandex.cloud/ru/docs/dns/pricing")
        todo = missing([])

    if todo:
        print("Записи для добавления", *todo, sep="\n")
        if input("Для применения введите practica.expert или нажмите Enter для отмены\n").strip() != DOMAIN[:-1]:
            sys.exit("Изменения отменены.")
        if not zones:
            zone_id = zone("create", "--name", "practica-expert", "--zone", DOMAIN,
                           "--public-visibility")["id"]
        for item in todo:
            subprocess.run(["yc", "dns", "zone", "add-records", "--id", zone_id,
                            "--folder-id", folder, "--record", item], check=True)
        if missing(zone("list-records", "--id", zone_id)):
            sys.exit("Записей пока недостаточно. Не меняйте DNS-серверы у регистратора.")

    print("Записи сайта в Cloud DNS проверены. Делегирование в REG.RU не менялось.")
    print("Перед переключением перенесите почту и другие нужные записи, проверьте DNSSEC.")
    print("Серверы для REG.RU — ns1.yandexcloud.net и ns2.yandexcloud.net.")


if __name__ == "__main__":
    try:
        main()
    except FileNotFoundError:
        sys.exit("Откройте Yandex Cloud Shell с установленной утилитой yc.")
    except subprocess.CalledProcessError:
        sys.exit("Ошибка yc. Не переключайте DNS-серверы. После проверки можно повторить запуск.")
