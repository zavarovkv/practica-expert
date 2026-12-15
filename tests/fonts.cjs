// Run against a locally served Hugo build. Chromium only needs the published files.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

async function checkLanding(page, width) {
  const layout = await page.evaluate(() => {
    const columns = selector => getComputedStyle(document.querySelector(selector))
      .gridTemplateColumns.split(" ").length;
    return {
      sections: document.querySelectorAll("main section").length,
      topics: columns(".topics"),
      steps: columns(".steps"),
      form: columns("form .pair"),
      brokenLinks: Array.from(document.links, a => a.hash).filter(hash =>
        !document.getElementById(hash.slice(1))),
      overflow: Array.from(document.querySelectorAll("h1, h2, h3, p, li, form, .bar"))
        .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.tagName + "#" + el.id)
    };
  });
  assert.deepEqual(layout, {
    sections: 8,
    topics: width <= 608 ? 1 : width <= 1088 ? 2 : 4,
    steps: width <= 608 ? 1 : width <= 1088 ? 2 : 3,
    form: width <= 768 ? 1 : 2,
    brokenLinks: [], overflow: []
  });
  assert.equal(await page.locator("form label").count(), 8);
  assert.ok(await page.locator(".highlight").evaluate(p => getComputedStyle(p).fontFamily.includes("ALS Mirta")));
  const topics = await page.locator("[data-topic]").allTextContents();
  assert.equal(topics.length, 4);
  assert.deepEqual(await page.locator("#topic option").allTextContents().then(o => o.slice(1)), topics);

  await page.locator("[data-topic]").last().click();
  assert.equal(new URL(page.url()).hash, "#contact");
  assert.equal(await page.inputValue("#topic"), topics.at(-1));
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
  await page.fill("#person", "Анна");
  await page.fill("#email", "anna@example.org");
  await page.fill("#people", "12");
  await page.click("form button");
  assert.ok(await page.isVisible("#draft"));
  const draft = await page.inputValue("#draft");
  for (const value of [task, "Анна", "anna@example.org", topics.at(-1), "12"]) {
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
    for (const [width, colorScheme] of [[320, "light"], [390, "dark"], [768, "light"],
      [1024, "dark"], [1280, "light"], [1440, "light"]]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, colorScheme });
      page.setDefaultTimeout(5000);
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
        if (path === "/") await checkLanding(page, width);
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
