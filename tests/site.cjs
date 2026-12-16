// Run against a locally served Hugo build. Chromium only needs the published files.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

// Exercise the live hostname with local files. Never send test visits to either provider.
async function checkAnalytics(browser, origin) {
  const live = "https://practica.expert";
  const page = await browser.newPage();
  const requests = [];
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === live) {
      return route.fulfill({ response: await page.request.get(origin + url.pathname) });
    }
    requests.push(url.href);
    return route.fulfill({ contentType: "application/javascript", body: "" });
  });
  await page.goto(live);
  const { metrika, google } = await page.evaluate(() => ({
    metrika: window.ym.a.map(call => Array.from(call)),
    google: window.dataLayer.map(call => Array.from(call))
  }));
  assert.equal(metrika.length, 1);
  const [counter, method, options] = metrika[0];
  assert.equal(counter, 115108340);
  assert.equal(method, "init");
  assert.ok(options.webvisor && options.clickmap && options.accurateTrackBounce && options.trackLinks);
  assert.equal(options.url, live + "/");
  const expected = ["https://mc.yandex.ru/metrika/tag.js?id=" + counter];
  if (google.length) {
    assert.deepEqual(google.map(call => call[0]), ["js", "config"]);
    assert.match(google[1][1], /^G-[A-Z0-9]+$/);
    expected.push("https://www.googletagmanager.com/gtag/js?id=" + google[1][1]);
  }
  assert.deepEqual(requests.sort(), expected.sort());
  assert.equal(await page.locator("#brief.ym-hide-content.ym-disable-clickmap form.ym-disable-submit").count(), 1);
  assert.equal(await page.locator("#brief :is(input, textarea):not(.ym-disable-keys)").count(), 0);
  await page.close();
}

async function checkRefresh(browser, origin, width) {
  const viewport = { width, height: 800 };
  const page = await browser.newPage({ viewport });
  await page.addInitScript(() => {
    window.shiftScore = 0;
    window.shiftSources = [];
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        window.shiftScore += entry.value;
        window.shiftSources.push(...entry.sources.map(s => s.node?.className || s.node?.nodeName));
      }
    }).observe({ type: "layout-shift", buffered: true });
    window.measure = () => ["header", ".slogan span", "h1", ".hero .beauty-button"].map(s => {
      const { x, y, width, height } = document.querySelector(s).getBoundingClientRect();
      return [x, y, width, height];
    });
    function firstFrame() {
      if (!document.querySelector(".hero .beauty-button") ||
          [...document.querySelectorAll('link[rel="stylesheet"]')].some(l => !l.sheet)) {
        return requestAnimationFrame(firstFrame);
      }
      window.initialLayout = window.measure();
      window.firstFonts = [...document.fonts].map(face => [face.family, face.weight, face.status]);
    }
    requestAnimationFrame(firstFrame);
  });
  // Hold back external fonts and the deferred menu script on the first visit.
  await page.route(/\/(fonts\/|home\..*\.js$)/, async route => {
    await new Promise(resolve => setTimeout(resolve, 350));
    await route.continue();
  });
  let baseline;
  for (const visit of ["cold", "reload", "cached"]) {
    if (visit === "cold") await page.goto(origin);
    else await page.reload();
    const result = await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      return { initial: window.initialLayout, final: window.measure(), score: window.shiftScore,
        sources: window.shiftSources, fonts: window.firstFonts };
    });
    console.log("Refresh", width, visit, "CLS", result.score);
    if (result.score || JSON.stringify(result.initial) !== JSON.stringify(result.final)) {
      console.log("Initial", JSON.stringify(result.initial), "Final", JSON.stringify(result.final));
      console.log("Fonts", JSON.stringify(result.fonts), "Sources", JSON.stringify(result.sources));
    }
    assert.ok(result.score < 0.001, "Layout shifted on " + visit);
    assert.deepEqual(result.initial, result.final, "First frame differs on " + visit);
    if (baseline) assert.deepEqual(result.final, baseline, "Layout changed on reload");
    baseline = result.final;
    if (visit === "cold") await page.unrouteAll({ behavior: "wait" });
  }
  await page.close();
  if (width <= 992) {
    const noJS = await browser.newPage({ viewport, javaScriptEnabled: false });
    await noJS.route("https://mc.yandex.ru/**", route => route.fulfill({ status: 204 }));
    await noJS.goto(origin);
    assert.equal(await noJS.locator("noscript img").getAttribute("src"), "https://mc.yandex.ru/watch/115108340");
    assert.ok(await noJS.locator("#sections").isVisible(), "Links accessible without JS");
    assert.ok(await noJS.locator('#sections a[href="#contact"]').isVisible());
    assert.ok(await noJS.locator("#brief-fallback").isVisible());
    await checkSearchMetadata(noJS, origin);
    await noJS.close();

    // A blocked bundle differs from a browser with scripting disabled.
    const blocked = await browser.newPage({ viewport });
    await blocked.route(/\/home\..*\.js$/, route => route.abort());
    await blocked.goto(origin);
    await blocked.locator(".menu-toggle").click();
    assert.ok(await blocked.locator("#sections").isVisible());
    await blocked.locator('#sections a[href="#program"]').click();
    assert.ok(await blocked.locator("#program").evaluate(el => el.getBoundingClientRect().top < 100));
    assert.ok(await blocked.locator("#brief-fallback").isVisible());
    await blocked.close();
  }
}

// Search engines and link previews must receive complete HTML without running the site script.
async function checkSearchMetadata(page, origin) {
  const home = "https://practica.expert/";
  const meta = name => page.locator(`meta:is([name="${name}"],[property="${name}"])`).getAttribute("content");
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), home);
  assert.doesNotMatch(await meta("robots"), /noindex|none/i);
  assert.match(await page.title(), /Корпоративное обучение.*Practica/);
  assert.match(await page.locator("h1").innerText(), /Корпоративное обучение с\s+экспертами-практиками/);
  assert.ok(await meta("og:image:alt"));
  assert.equal(await meta("og:url"), home);
  assert.equal(await meta("og:title"), await page.title());
  assert.equal(await meta("og:site_name"), "Practica");
  const description = await meta("description");
  assert.match(description, /^Practica\s/);
  assert.equal(await meta("og:description"), description);
  assert.doesNotMatch(await page.content(), /\bPRACTICA\b/);
  const card = new URL(await meta("og:image"));
  assert.equal(card.origin, new URL(home).origin);
  const preview = await page.request.get(origin + card.pathname);
  assert.equal(preview.status(), 200);
  assert.equal(preview.headers()["content-type"], "image/jpeg");

  const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  assert.equal(data["@context"], "https://schema.org");
  const node = type => data["@graph"].find(item => item["@type"] === type);
  assert.equal(node("WebSite").url, home);
  assert.equal(node("WebSite").name, await meta("og:site_name"));
  assert.equal(node("WebPage").mainEntity["@type"], "Service");
  assert.equal(node("WebPage").mainEntity.provider["@id"], node("Organization")["@id"]);
  assert.equal(node("WebPage").description, description);
  assert.equal(node("WebPage").mainEntity.description, description);

  const robots = await (await page.request.get(origin + "/robots.txt")).text();
  assert.ok(robots.includes("Sitemap: " + home + "sitemap.xml"));
  assert.doesNotMatch(robots, /^Disallow:\s*\/\s*$/im);
  const xml = await (await page.request.get(origin + "/sitemap.xml")).text();
  const urls = await page.evaluate(source => {
    const doc = new DOMParser().parseFromString(source, "application/xml");
    return Array.from(doc.querySelectorAll("url > loc"), loc => loc.textContent);
  }, xml);
  assert.ok(urls.includes(home));
  assert.ok(urls.every(url => url.startsWith(home) && !url.includes("404.html")));
  await page.goto(origin + "/404.html");
  assert.equal(await meta("robots"), "noindex");
  assert.equal(await page.locator('link[rel="canonical"]').count(), 0);
}

async function checkShortMenu(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 640, height: 320 }, reducedMotion: "reduce" });
  await page.goto(origin);
  const nav = page.locator("#sections");
  const toggle = page.locator(".menu-toggle");
  await toggle.press("Enter");
  await nav.waitFor({ state: "visible" });
  assert.ok(await nav.evaluate(el => el.scrollHeight > el.clientHeight));
  assert.equal(await toggle.locator("svg").evaluate(el => getComputedStyle(el).transitionDuration), "0s");
  await nav.getByRole("link", { name: "Обсудить задачу" }).click();
  await nav.waitFor({ state: "hidden" });
  assert.ok(await page.locator("#contact").evaluate(el => el === document.activeElement));
  await toggle.click();
  await page.waitForFunction(() => document.querySelector("main").inert);
  assert.equal(await nav.evaluate(el => el.scrollTop), 0);
  await page.setViewportSize({ width: 1280, height: 780 });
  await page.waitForFunction(() => !document.querySelector("main").inert);
  assert.ok(await nav.evaluate(el => !el.inert && getComputedStyle(el).position === "static"));
  await page.setViewportSize({ width: 390, height: 780 });
  await nav.waitFor({ state: "hidden" });
  await page.close();
}

async function checkNavigation(page, width) {
  const mobile = width <= 992;
  const toggle = page.locator(".menu-toggle");
  const nav = page.locator("#sections");
  assert.deepEqual(await page.locator(".brand").allTextContents(), ["Practica"]);
  assert.equal(await page.locator(".brand img, .brand svg").count(), 0);
  assert.equal(await page.locator("footer .brand, footer img, footer svg").count(), 0);
  const targets = ["#topics", "#about", "#program", "#formats", "#contact"];
  assert.deepEqual(await page.locator('.site-head a[href="#contact"]').allTextContents(), ["Обсудить задачу"]);
  assert.equal(await page.locator(".site-head .beauty-button").count(), 0);
  const heroAction = page.locator('.hero .beauty-button[href="#contact"]');
  assert.ok(await heroAction.isVisible());
  assert.equal(await heroAction.textContent(), "Обсудить задачу");
  assert.deepEqual(await nav.locator(":scope > *").evaluateAll(items =>
    items.filter(el => getComputedStyle(el).display !== "none").map(el => el.hash)), targets);
  assert.equal(await nav.locator("details, summary").count(), 0);
  assert.equal(await toggle.isVisible(), mobile);
  assert.equal(await nav.isVisible(), !mobile);
  const metrics = await page.evaluate(() => {
    const box = s => document.querySelector(s).getBoundingClientRect();
    const font = s => parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
    return {
      header: Math.round(box("header").height),
      footer: Math.round(box("footer").height),
      leftGap: box("footer .bar span").left - box(".site-head .brand").left,
      rightGap: box("footer a").right - box(".site-head .bar").right,
      h1: font("h1"), h2: font("#topics-title"),
      button: Math.round(box(".hero .beauty-button").bottom),
      task: Math.round(box("#task").top - box("#contact").top),
      page: document.documentElement.scrollHeight,
      topics: Math.round(box("#topics").top)
    };
  });
  console.log("Layout", width, JSON.stringify(metrics));
  assert.equal(metrics.header, width >= 1280 ? 80 : 56, "Header height at " + width);
  assert.equal(metrics.footer, metrics.header, "Footer height at " + width);
  assert.equal(metrics.leftGap, 0, "Footer slogan alignment at " + width);
  assert.equal(metrics.rightGap, 0, "Back-to-top alignment at " + width);
  const content = Math.min(1128, width - 32);
  const edges = await page.locator(".wrap").evaluateAll(items => items.map(el => {
    const { left, width } = el.getBoundingClientRect();
    return [left, width];
  }));
  for (const edge of edges) assert.deepEqual(edge, [(width - content) / 2, content]);
  assert.equal(await page.locator(".hero :is(img, picture, svg)").count(), 0);
  assert.equal(await page.locator(".shortcuts").count(), 0);
  assert.equal(await page.locator("main .label").count(), 0);
  assert.equal(await page.locator("a svg, button svg").count(), 0);
  assert.equal(await page.locator("a, button").filter({ hasText: /[←-⇿]/ }).count(), 0);
  assert.equal(await page.locator("h1, h2, h3").filter({ hasText: /\.[»]?$/ }).count(), 0);
  if (width >= 1280) assert.ok(metrics.button <= 768, "Primary button below the fold");
  assert.ok(metrics.task + metrics.header < 700, "Required field below the fold");
  await page.keyboard.press("Tab");
  assert.ok(await page.locator(".skip").evaluate(link => link === document.activeElement));
  await page.keyboard.press("Enter");
  assert.ok(await page.locator("main").evaluate(main => main === document.activeElement));
  await page.evaluate(() => scrollTo({ top: 420, behavior: "instant" }));
  assert.ok(await page.locator("header").evaluate(el => el.getBoundingClientRect().bottom <= 0),
    "Header must scroll away with the page");
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  if (mobile) {
    const icon = toggle.locator("svg");
    const size = el => [el.clientWidth, el.clientHeight];
    assert.deepEqual(await toggle.evaluate(size), [44, 44]);
    assert.deepEqual(await icon.evaluate(size), [24, 24]);
    assert.equal(await icon.locator("path").count(), 4);
    assert.equal(await icon.evaluate(el => getComputedStyle(el).strokeWidth), "2.75px");
    await page.evaluate(() => scrollTo({ top: 10, behavior: "instant" }));
    await toggle.click();
    await page.waitForFunction(() => document.querySelector("main").inert);
    assert.equal(await page.evaluate(() => scrollY), 0, "Opening the menu should reveal the whole header");
    const action = nav.getByRole("link", { name: "Обсудить задачу" });
    await action.waitFor({ state: "visible" });
    assert.ok(await nav.evaluate(el => {
      const box = el.getBoundingClientRect();
      return !el.inert && box.width === innerWidth && box.bottom === innerHeight &&
        box.top === document.querySelector("header").getBoundingClientRect().bottom &&
        getComputedStyle(document.documentElement).overflowY === "hidden";
    }));
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".mobile-menu-icon")).strokeWidth === "1.5px");
    await page.keyboard.press("Tab");
    assert.ok(await nav.locator("a").first().evaluate(a => a === document.activeElement));
    await page.keyboard.press("Escape");
    await nav.waitFor({ state: "hidden" });
    assert.ok(await page.locator("main").evaluate(el => !el.inert));
    assert.equal(await page.evaluate(() => scrollY), 0, "Closing the menu changed the scroll position");
    assert.ok(await toggle.evaluate(b => b === document.activeElement));
  }
  for (const hash of targets) {
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    if (mobile) await toggle.click();
    const link = nav.locator(`a[href="${hash}"]`);
    await link.waitFor({ state: "visible" });
    const rect = await link.boundingBox();
    assert.ok(rect.x >= 0 && rect.x + rect.width <= width + 1);
    if (hash === "#topics") await link.press("Enter");
    else await link.click();
    assert.equal(new URL(page.url()).hash, "");
    if (mobile) await nav.waitFor({ state: "hidden" });
    else assert.ok(await nav.isVisible());
    const section = page.locator(hash);
    assert.ok(await section.evaluate(el => el === document.activeElement));
    const gap = await section.evaluate(el => el.getBoundingClientRect().top);
    if (hash === "#contact") {
      assert.ok(await page.locator("#task").evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    } else {
      assert.ok(gap >= 0 && gap < 24, hash + " should be at the top of the viewport");
    }
  }
  await page.locator(".site-head .brand").click();
  assert.equal(await page.evaluate(() => scrollY), 0);
  await heroAction.click();
  assert.equal(new URL(page.url()).hash, "");
  assert.ok(await page.locator("#contact").evaluate(el => el === document.activeElement));
  await page.locator('footer a[href="#top"]').click();
  assert.equal(await page.evaluate(() => scrollY), 0);
}

async function checkButtonLabels(page) {
  const misaligned = await page.locator("button:visible, .beauty-button:visible").evaluateAll(controls =>
    controls.filter(control => {
      const label = control.querySelector(":scope > span");
      if (!label) return true;
      const box = control.getBoundingClientRect();
      const text = label.getBoundingClientRect();
      const style = getComputedStyle(label);
      const xHeight = parseFloat(style.fontSize) * 1118 / 2048; // Inter 600
      const trimmed = CSS.supports("text-box", "trim-both ex alphabetic");
      const center = text.top + text.height / 2 + (trimmed ? 0 : .091 * parseFloat(style.fontSize));
      return Math.abs(center - (box.top + box.height / 2)) > 1 ||
        (trimmed && text.height > xHeight + 1.5);
    }).map(control => control.textContent.trim()));
  assert.deepEqual(misaligned, [], "Button labels should be centered by x-height");
}

async function checkSectionSpacing(page, width) {
  const gaps = await page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const gap = (above, below) => Math.round(box(below).top - box(above).bottom);
    return {
      topics: gap("#topics-title", ".topics"),
      steps: gap("#steps-title", ".steps"),
      formats: gap("#formats-title", ".formats"),
      about: gap("#about-title", "#about .description"),
      program: gap("#program-title", "#program .description"),
      experts: gap("#experts-title", "#experts .description"),
      section: gap("#topics", "#about"),
      contact: gap(".formats", "#contact-title")
    };
  });
  assert.equal(gaps.formats, gaps.topics, "First format must not add another row of padding");
  assert.equal(gaps.steps, gaps.topics);
  if (width < 768) {
    assert.equal(gaps.about, gaps.program);
    assert.equal(gaps.about, gaps.experts);
  }
  assert.ok(gaps.section > 2 * gaps.topics && gaps.contact <= 1.5 * gaps.section);
  if (width <= 430) {
    assert.deepEqual(gaps, {
      topics: 20, steps: 20, formats: 20, about: 16, program: 16, experts: 16,
      section: 56, contact: 80
    });
  }
}

async function checkLanding(page, width, colorScheme) {
  const background = colorScheme === "dark" ? "rgb(34, 34, 32)" : "rgb(255, 255, 255)";
  const layout = await page.evaluate(() => {
    const columns = selector => getComputedStyle(document.querySelector(selector))
      .gridTemplateColumns.split(" ").length;
    return {
      surfaces: ["body", ".site-head", "#contact .paper"].map(
        selector => getComputedStyle(document.querySelector(selector)).backgroundColor
      ),
      sections: document.querySelectorAll("main section").length,
      topics: columns(".topics"),
      steps: columns(".steps"),
      duplicateIds: Array.from(document.querySelectorAll("[id]")).filter(el =>
        document.getElementById(el.id) !== el).map(el => el.id),
      unlabelled: Array.from(document.querySelectorAll("input,textarea,select")).filter(el =>
        !el.labels.length).map(el => el.id),
      brokenLinks: Array.from(document.links, a => a.hash).filter(hash =>
        !document.getElementById(hash.slice(1))),
      overflow: Array.from(document.querySelectorAll("h1, h2, h3, p, li, form, .bar, .slogan"))
        .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.tagName + "#" + el.id)
    };
  });
  assert.deepEqual(layout, {
    surfaces: [background, background, background],
    sections: 8,
    topics: width < 640 ? 1 : 2,
    steps: width < 640 ? 1 : width < 1024 ? 2 : 3,

    duplicateIds: [], unlabelled: [], brokenLinks: [], overflow: []
  });
  assert.equal(await page.locator("form label").count(), 8);
  assert.ok(await page.locator(".formats .duration").evaluate(el =>
    el.textContent === "1–3 дня." && el.getClientRects().length === 1),
  "Duration must stay on one line, including the en dash");
  assert.equal(await page.locator(".topics :is(a, button, img, svg)").count(), 0);
  assert.ok(await page.locator(".topics li").evaluateAll((cards, surface) => cards.every(card => {
    const style = getComputedStyle(card);
    return style.backgroundColor === surface && style.backgroundImage === "none";
  }), background), "Topic cards should match the page background");
  assert.ok(await page.locator(".overview").evaluateAll((sections, stacked) => {
    const textStart = sections[0].querySelector(".description").getBoundingClientRect().left;
    return sections.length === 3 && sections.every(section => {
      const heading = section.querySelector("h2").getBoundingClientRect();
      const text = section.querySelector(".description").getBoundingClientRect();
      return text.left === textStart && (stacked ? text.top > heading.bottom : text.left > heading.right);
    });
  }, width < 768), "Inconsistent overview layout");
  assert.match(await page.locator("#topics-title").innerText(), /^Четыре направления\.\nОдна\s+цель/);
  assert.equal(await page.locator(".formats :is(summary, details)").count(), 0);
  assert.equal(await page.locator(".formats li p:visible").count(), 4);
  assert.ok(await page.locator(".steps li").evaluateAll(steps => steps.length === 6 && steps.every(step => {
    const box = selector => step.querySelector(selector).getBoundingClientRect();
    const title = box("h3");
    const number = box(".number");
    const text = box("p");
    return number.right < title.left && number.bottom > title.top && number.top < title.bottom &&
      Math.abs(text.left - title.left) < 1 && text.top > title.bottom;
  })), "Step numbers should sit beside the title, with body text aligned to the title");
  for (const [selectors, family] of [
    [".brand, h1, h2, h3, .slogan", "Onest"],
    [".intro h1 + p, #sections a, .beauty-button, button, textarea", "Inter"]
  ]) {
    assert.ok(await page.locator(selectors).evaluateAll((items, expected) =>
      items.every(el => getComputedStyle(el).fontFamily.split(",")[0].trim() === expected),
    family), "Unexpected font for " + selectors);
  }
  await checkSectionSpacing(page, width);
  await checkButtonLabels(page);
  await checkNavigation(page, width);
}

async function checkRequest(page, width) {
  const ids = await page.locator(".topics li").evaluateAll(items => items.map(item => item.id));
  assert.deepEqual(await page.locator(".topics h3").allTextContents(),
    ["AI & Technology", "Product Management", "HR & People", "Marketing & Growth"]);
  const topics = await page.locator("#topic option").evaluateAll(opts =>
    opts.slice(1).map(o => [o.value, o.label]));
  assert.deepEqual(topics.map(([id]) => id), ids);
  assert.deepEqual(topics.map(([, label]) => label.replaceAll("\u00a0", " ")),
    ["ИИ и автоматизация", "Управление продуктом", "HR и развитие команд", "Маркетинг и рост"]);
  assert.ok(await page.isHidden("#brief-fallback"));

  assert.equal(await page.inputValue("#topic"), "");
  // Chrome can fetch the favicon after the page load and fragment navigation.
  // Finish those requests before entering any information into the form.
  await page.waitForLoadState("networkidle");
  const requests = [];
  const observe = request => requests.push(request.url());
  page.on("request", observe);
  await page.selectOption("#topic", ids.at(-1));
  assert.equal(await page.inputValue("#topic"), ids.at(-1));
  await page.fill("#task", "   ");
  await page.click("form button");
  assert.equal(await page.locator("#task").evaluate(t => t.validity.customError), true);
  if (await page.evaluate(() => CSS.supports("field-sizing", "content"))) {
    const field = page.locator("#task");
    const initialHeight = await field.evaluate(el => el.clientHeight);
    await field.fill("Строка\n".repeat(25));
    assert.ok(await field.evaluate((el, initial) =>
      el.clientHeight > initial && el.scrollHeight > el.clientHeight, initialHeight),
    "The task field should expand for longer text, then scroll");
  }
  const task = "Проверить гипотезу роста\nСравнить два канала";
  await page.fill("#task", task);
  assert.ok(await page.isHidden("#person"));
  await page.click(".extras summary");
  assert.equal(await page.locator("form .pair").evaluate(el =>
    getComputedStyle(el).gridTemplateColumns.split(" ").length), width < 768 ? 1 : 2);
  assert.ok(await page.locator("form input, form select, form textarea").evaluateAll(fields =>
    fields.every(field => {
      const box = field.getBoundingClientRect();
      const parent = field.parentElement.getBoundingClientRect();
      const style = getComputedStyle(field);
      return box.height >= 44 && box.left >= parent.left && box.right <= parent.right &&
        parseFloat(style.fontSize) >= 16 && style.borderTopWidth === style.borderBottomWidth;
    })), "Mobile fields need complete borders, readable text and space for touch");
  await page.fill("#email", "invalid");
  await page.click(".extras summary");
  await page.click("form button");
  assert.ok(await page.isVisible("#email"), "Reveal invalid optional fields");
  await page.fill("#person", "Анна");
  await page.fill("#email", "anna@example.org");
  await page.fill("#people", "12");
  await page.click("form button");
  assert.ok(await page.isVisible("#draft"));
  await checkButtonLabels(page);
  const draft = await page.inputValue("#draft");
  for (const value of [task, "Анна", "anna@example.org", topics.at(-1)[1], "12"]) {
    assert.ok(draft.includes(value));
  }
  assert.ok(!draft.includes("Желаемые сроки"));
  // Test success and denial without using the system clipboard.
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async text => { window.copiedText = text; } }
  }));
  await page.click("#copy");
  assert.equal(await page.evaluate(() => window.copiedText), draft);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error("denied"); }; });
  await page.click("#copy");
  assert.ok(await page.locator("#draft").evaluate(t => t.selectionStart === 0 && t.selectionEnd === t.value.length));
  await page.click("#edit");
  assert.equal(await page.inputValue("#task"), task);
  assert.equal(await page.inputValue("#draft"), "");
  assert.equal(await page.textContent("#feedback"), "");
  await page.selectOption("#topic", "");
  await page.fill("#people", "");
  await page.fill("#person", "");
  await page.fill("#email", "");
  await page.fill("#task", "Новая задача");
  await page.click("form button");
  assert.equal(await page.inputValue("#draft"), "Заявка на корпоративное обучение\n\nНовая задача");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  assert.deepEqual(requests, [], "Preparing or copying a brief must not make any requests");
  page.off("request", observe);
}

(async () => {
  const origin = "http://127.0.0.1:1313";
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await checkAnalytics(browser, origin);
    await checkShortMenu(browser, origin);
    for (const width of [390, 1366]) await checkRefresh(browser, origin, width);
    for (const [width, colorScheme] of [[320, "light"], [347, "light"], [360, "light"], [375, "light"], [390, "dark"],
      [430, "light"], [639, "light"], [640, "light"],
      [767, "light"], [768, "light"], [992, "light"], [993, "light"], [1023, "dark"],
      [1024, "light"], [1150, "light"], [1200, "dark"], [1201, "light"], [1279, "light"],
      [1280, "light"], [1366, "light"], [1440, "light"], [1920, "light"]]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, colorScheme });
      page.setDefaultTimeout(10000);
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      page.on("request", r => {
        if (new URL(r.url()).origin !== origin) errors.push(r.url());
      });
      page.on("response", r => {
        // Chrome may revalidate the cached CSS and fonts on the second page.
        if (!r.ok() && r.status() !== 304) errors.push(r.status() + " " + r.url());
      });
      page.on("requestfailed", r => errors.push(r.url()));
      for (const path of ["/", "/404.html"]) {
        await page.goto(origin + path);
        await page.evaluate(() => document.fonts.ready);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        assert.ok(await page.locator("body").evaluate(body => {
          const style = getComputedStyle(body);
          return style.getPropertyValue("--beauty-width") && style.maxInlineSize !== "none" &&
            style.textAlign !== "center";
        }), "Use the Beauty.css page layout");
        assert.ok(await page.locator("h1").evaluate((h, lines) => {
          const s = getComputedStyle(h);
          return s.fontFamily.startsWith("Onest") && s.fontWeight === "600" &&
            Math.round(h.offsetHeight / parseFloat(s.lineHeight)) === lines;
        }, path === "/" ? 3 : 1), "Unexpected Onest heading at " + width + "px on " + path);
        if (path === "/") {
          await checkLanding(page, width, colorScheme);
          await checkRequest(page, width);
        } else {
          assert.ok(await page.locator("hgroup p").evaluate(p => getComputedStyle(p).fontFamily.startsWith("Inter")));
        }
      }
      // Exercise characters and styles not present on the 404 page.
      const faces = await page.evaluate(async () => {
        const sample = document.createElement("article");
        sample.innerHTML = "<strong>Текст</strong><em>Курсив</em><blockquote>Цитата</blockquote><code>Код</code>";
        document.querySelector("main").append(sample);
        sample.getBoundingClientRect();
        await document.fonts.ready;
        return Array.from(document.fonts, f => [f.family.toLowerCase(), f.style, f.weight, f.status].join(" ")).sort();
      });
      assert.deepEqual(faces, [
        "inter italic 100 900 loaded", "inter normal 100 900 loaded",
        "onest normal 100 900 loaded", "openmono normal 400 loaded",
      ]);
      assert.deepEqual(errors, []);
      console.log(width, colorScheme, "OK", faces.join(", "));
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
