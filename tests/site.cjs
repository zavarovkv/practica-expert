// Run against a locally served Hugo build. Chromium only needs the published files.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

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
    window.measure = () => ["header", "h1 span", ".intro .lead", ".hero .beauty-button"].map(s => {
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
    await noJS.goto(origin);
    assert.ok(await noJS.locator("#sections").isVisible(), "Links accessible without JS");
    assert.ok(await noJS.locator("#brief-fallback").isVisible());
    await noJS.close();

    // A blocked bundle differs from a browser with scripting disabled.
    const blocked = await browser.newPage({ viewport });
    await blocked.route(/\/home\..*\.js$/, route => route.abort());
    await blocked.goto(origin);
    await blocked.locator(".menu-toggle").click();
    assert.ok(await blocked.locator("#sections").isVisible());
    assert.ok(await blocked.locator("#brief-fallback").isVisible());
    await blocked.close();
  }
}

async function checkNavigation(page, width) {
  const mobile = width <= 992;
  const toggle = page.locator(".menu-toggle");
  const nav = page.locator("#sections");
  const groups = nav.locator("summary");
  assert.equal(await toggle.isVisible(), mobile);
  assert.equal(await nav.isVisible(), !mobile);
  const metrics = await page.evaluate(() => {
    const box = s => document.querySelector(s).getBoundingClientRect();
    const font = s => parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
    return {
      header: Math.round(box("header").height),
      h1: font("h1"), h2: font("#topics-title"),
      button: Math.round(box(".hero .beauty-button").bottom),
      task: Math.round(box("#task").top - box("#contact").top),
      page: document.documentElement.scrollHeight,
      topics: Math.round(box("#topics").top)
    };
  });
  console.log("Layout", width, JSON.stringify(metrics));
  assert.equal(metrics.header, width >= 1280 ? 80 : 50, "Header height at " + width);
  const widths = await page.evaluate(() => [".site-head .bar", ".hero .wrap", "#topics", "#steps"]
    .map(s => document.querySelector(s).getBoundingClientRect().width));
  const content = Math.min(1128, width - 32);
  assert.deepEqual(widths, [width <= 1200 ? width - 30 : 1110, Math.min(1120, width - 30), content, content]);
  assert.ok(await page.locator(".workshop").evaluate(img => img.complete && img.naturalWidth > 0));
  assert.equal(await page.locator(".shortcuts").count(), 0);
  if (width >= 1280) assert.ok(metrics.button <= 768, "Primary button below the fold");
  assert.ok(metrics.task + metrics.header < 700, "Required field below the fold");
  await page.keyboard.press("Tab");
  assert.ok(await page.locator(".skip").evaluate(link => link === document.activeElement));
  await page.keyboard.press("Enter");
  assert.ok(await page.locator("main").evaluate(main => main === document.activeElement));
  if (mobile) await toggle.click();
  await groups.first().press("Enter");
  const catalog = nav.locator(".catalog");
  assert.ok(await catalog.isVisible());
  const rect = await catalog.boundingBox();
  assert.ok(rect.x >= 0 && rect.x + rect.width <= width + 1);
  await page.keyboard.press("Escape");
  assert.ok(await catalog.isHidden());
  assert.ok(await groups.first().evaluate(s => s === document.activeElement));
  if (mobile) {
    await page.keyboard.press("Escape");
    assert.ok(await nav.isHidden());
    assert.ok(await toggle.evaluate(b => b === document.activeElement));
    await toggle.click();
  }
  await groups.last().click();
  await nav.locator('[href="#experts"]').click();
  assert.equal(new URL(page.url()).hash, "");
  assert.ok(await page.locator("#experts").evaluate(s => s === document.activeElement));
  assert.equal(await nav.locator("details[open]").count(), 0);
  assert.equal(await nav.isVisible(), !mobile);
  if (mobile) await toggle.click();
  await groups.first().click();
  const target = catalog.locator("a:not(.all-topics)").last();
  const hash = await target.getAttribute("href");
  await target.click();
  assert.equal(new URL(page.url()).hash, "");
  assert.ok(await page.locator(hash).evaluate(el => el === document.activeElement));
  assert.ok(await catalog.isHidden());
  const gap = await page.locator(hash).evaluate(el =>
    el.getBoundingClientRect().top - document.querySelector("header").getBoundingClientRect().bottom);
  assert.ok(gap >= 0 && gap < 24, "Topic should be directly below the sticky header");
  await page.locator(".site-head .brand").click();
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.locator(".hero .beauty-button").click();
  assert.equal(new URL(page.url()).hash, "");
  assert.ok(await page.locator("#contact").evaluate(el => el === document.activeElement));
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
      overflow: Array.from(document.querySelectorAll("h1, h2, h3, p, li, form, .bar"))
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
  assert.ok(await page.locator(".highlight").evaluate(p => getComputedStyle(p).fontFamily.includes("ALS Mirta")));
  await checkNavigation(page, width);
  const formats = page.locator(".formats details");
  await formats.last().locator("summary").press("Enter");
  assert.ok(await formats.first().locator("p").isHidden());
  assert.ok(await formats.last().locator("p").isVisible());
}

async function checkRequest(page, width) {
  const topics = await page.locator(".topics li").evaluateAll(items => items.map(item =>
    [item.id, item.querySelector("h3").textContent]));
  assert.ok(topics.length);
  const ids = topics.map(([id]) => id);
  assert.deepEqual(await page.locator(".catalog a:not(.all-topics)").evaluateAll(links =>
    links.map(a => a.hash.slice(1))), ids);
  assert.deepEqual(await page.locator("[data-topic]").evaluateAll(links => links.map(a => a.dataset.topic)), ids);
  assert.deepEqual(await page.locator("#topic option").evaluateAll(opts =>
    opts.slice(1).map(o => [o.value, o.label])), topics);
  assert.ok(await page.isHidden("#brief-fallback"));

  await page.locator("[data-topic]").last().click();
  assert.equal(new URL(page.url()).hash, "");
  assert.ok(await page.locator("#contact").evaluate(el => el === document.activeElement));
  assert.equal(await page.inputValue("#topic"), ids.at(-1));
  // Chrome can fetch the favicon after the page load and fragment navigation.
  // Finish those requests before entering any information into the form.
  await page.waitForLoadState("networkidle");
  const requests = [];
  const observe = request => requests.push(request.url());
  page.on("request", observe);
  await page.fill("#task", "   ");
  await page.click("form button");
  assert.equal(await page.locator("#task").evaluate(t => t.validity.customError), true);
  const task = "Проверить гипотезу роста\nСравнить два канала";
  await page.fill("#task", task);
  assert.ok(await page.isHidden("#person"));
  await page.click(".extras summary");
  assert.equal(await page.locator("form .pair").evaluate(el =>
    getComputedStyle(el).gridTemplateColumns.split(" ").length), width < 768 ? 1 : 2);
  await page.fill("#email", "invalid");
  await page.click(".extras summary");
  await page.click("form button");
  assert.ok(await page.isVisible("#email"), "Reveal invalid optional fields");
  await page.fill("#person", "Анна");
  await page.fill("#email", "anna@example.org");
  await page.fill("#people", "12");
  await page.click("form button");
  assert.ok(await page.isVisible("#draft"));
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
    for (const width of [390, 1366]) await checkRefresh(browser, origin, width);
    for (const [width, colorScheme] of [[320, "light"], [390, "dark"], [639, "light"], [640, "light"],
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
          return s.fontFamily.includes("ALS Sourdine") && s.fontWeight === "500" &&
            Math.round(h.offsetHeight / parseFloat(s.lineHeight)) === lines;
        }, path === "/" ? 2 : 1), "Unexpected Sourdine heading at " + width + "px on " + path);
        assert.ok(await page.locator("hgroup p").evaluate(p => getComputedStyle(p).fontFamily.includes("ALS Story")));
        if (path === "/") {
          await checkLanding(page, width, colorScheme);
          await checkRequest(page, width);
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
        "als mirta normal 400 loaded", "als sourdine normal 500 loaded",
        "als story italic 400 loaded", "als story normal 400 loaded",
        "als story normal 700 loaded", "openmono normal 400 loaded",
      ]);
      assert.deepEqual(errors, []);
      console.log(width, colorScheme, "OK", faces.join(", "));
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
