const assert = require("node:assert/strict");
const fs = require("node:fs");
const { base, launch } = require("./browser.cjs");
(async () => {
  const file = JSON.parse(fs.readFileSync("public/sample.json", "utf8"));
  const {dy, edition} = file;
  assert.deepEqual(Object.keys(file).sort(), ["dy", "edition"]);
  assert.doesNotMatch(JSON.stringify(file), /tikhub|requestId|里亥服饰|教程|提示词|手把手/i);
  assert(dy.length > 0);
  assert.equal(dy.filter(v => v.isNew).length, edition.newVideos);
  assert.equal(new Set(dy.map(v => v.id)).size, dy.length);
  assert.equal(new Set(dy.map(v => v.ch)).size, dy.length);
  for (const [i, v] of dy.entries()) {
    assert.equal(v.platform, "dy");
    assert.equal(v.isNew, i < edition.newVideos);
    assert.match(v.id, /^\d{15,20}$/);
    assert.equal(v.url, "https://www.douyin.com/video/" + v.id);
    assert(v.date >= edition.start && v.date <= edition.date);
    assert(v.aiMention || ["作者声明", "作品标注"].includes(v.aiEvidence));
    assert(v.views > 0 && v.likes > 0 && v.category && v.kind && v.headline);
    assert.match(v.thumb, /^covers\/\d+\.(jpg|webp)$/);
    assert(v.thumb.startsWith("covers/" + v.id + "."));
  }
  const expected = dy.map(v => v.thumb).sort();
  assert.deepEqual(fs.readdirSync("public/covers").filter(f => !f.startsWith(".")).map(f => "covers/" + f).sort(), expected);
  const browser = await launch();
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    const unexpected = [];
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === base && !/^\/(api|popost)\//.test(url.pathname)) return route.continue();
      unexpected.push(url.pathname);
      return route.abort();
    });
    await page.clock.setFixedTime(new Date(edition.date + "T12:00:00+08:00"));
    await page.goto(base);
    await page.waitForSelector(".featured", {timeout: 5000});
    assert.equal(await page.locator(".vw").count(), Math.min(30, dy.length));
    for (let i=30; i<dy.length; i+=30) await page.click("#more");
    assert.deepEqual(await page.locator(".vc").evaluateAll(nodes => nodes.map(n => n.href)), dy.map(v => v.url));
    const decoded = await page.locator(".vc img").evaluateAll(images => Promise.all(images.map(async image => {
      image.loading = "eager";
      await image.decode();
      return image.getAttribute("src");
    })));
    assert.deepEqual(decoded.sort(), expected);
    assert.deepEqual(unexpected, []);
    console.log("Release catalog verified:", dy.length, "Douyin links and decoded local covers.");
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
