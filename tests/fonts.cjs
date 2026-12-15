// Run against a locally served Hugo build. Chromium only needs the published files.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

(async () => {
  const origin = "http://127.0.0.1:1313";
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const [width, colorScheme] of [[320, "light"], [390, "dark"], [1280, "light"]]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, colorScheme });
      const errors = [];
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
        }), "Use Beauty's default reading column");
        assert.ok(await page.locator("h1").evaluate(h => {
          const s = getComputedStyle(h);
          return s.fontFamily.includes("ALS Sourdine") && s.fontWeight === "500" &&
            h.offsetHeight < 1.5 * parseFloat(s.lineHeight);
        }), "Heading must fit one line in Sourdine");
        assert.ok(await page.locator("hgroup p").evaluate(p => getComputedStyle(p).fontFamily.includes("ALS Story")));
      }
      // Exercise characters and styles not present on the launch page.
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
