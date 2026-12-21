const { base, launch } = require("./browser.cjs");
(async () => {
  const b = await launch();
  try {
    const page = await b.newPage();
    page.on("pageerror", (e) => console.error(e));
    page.on("console", (m) => {
      if (m.type() === "warning") console.log(m.text());
    });
    await page.route("**/*", (r) =>
      r.request().url().startsWith(base + "/")
        ? r.continue()
        : r.abort(),
    );
    const {edition} = require("../public/sample.json");
    await page.clock.setFixedTime(new Date(edition.date + "T12:00:00+08:00"));
    await page.goto(base + "/");
    await page.waitForSelector(".vw");
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect.getTiming().iterations !== Infinity)
          .map((a) => a.finished),
      ),
    );
    console.log((await page.locator("body").innerText()).slice(0, 450));
    for (const w of [1350, 390]) {
      await page.setViewportSize({ width: w, height: w === 390 ? 1600 : 1300 });
      await page.waitForTimeout(600);
      await page.screenshot({ path: w === 390 ? "docs/mobile.png" : "docs/desktop.png" });
    }
  } finally {
    await b.close();
  }
})();
