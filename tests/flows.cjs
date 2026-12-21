// Isolated browser profile. Only local static files reach the live server.
const assert = require("node:assert/strict");
const fs = require("fs/promises");
const { base, launch, fixture } = require("./browser.cjs");
(async () => {
  const browser = await launch();
  const page = await browser.newPage({
    reducedMotion: "reduce",
    permissions: ["clipboard-write", "clipboard-read"],
  });
  const errors = [],
    calls = [];
  let accept = true;
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on("dialog", (d) => (accept ? d.accept() : d.dismiss()));
  page.setDefaultTimeout(4000);
  await page.route("**/*", async (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      path = u.pathname;
    if (u.origin !== base) return r.abort();
    const ok = (json) => r.fulfill({ json });
    if (path === "/api/balance") return ok({ balance: { value: 12.5 } });
    if (path === "/popost/me")
      return ok({ success: true, data: { credits: { balance: 42 } } });
    if (path === "/popost/links/parse")
      return ok({
        success: true,
        data: {
          task: {
            status: "succeeded",
            chargedCredits: 6,
            post: {
              id: "source123",
              platform: "douyin",
              kind: "video",
              title: "测试原帖",
              images: [],
              stats: { views: 900 },
            },
          },
        },
      });
    if (path === "/popost/inspirations/source123/video")
      return ok({ data: { url: "https://example.org/test.mp4" } });
    if (path === "/api/start") {
      const { provider, endpoint } = req.postDataJSON();
      calls.push(endpoint);
      if (
        provider !== "douyin" ||
        endpoint !== "/api/v1/douyin/search/fetch_general_search_v2"
      )
        errors.push(endpoint);
      function post(id, date, likes, author, desc, play_count) {
        return {
          aweme_info: {
            aweme_id: id,
            desc,
            author: { uid: author, nickname: author },
            statistics: { digg_count: likes, play_count },
            create_time: date
              ? Date.parse(date + "T00:05:00+08:00") / 1000
              : null,
          },
        };
      }
      const data = {
        business_data: [
          post("1", "2026-06-20", 9999, "同作者", "超期"),
          post("2", "2026-06-21", 1200, "同作者", "钢材工厂外星人带货"),
          post("3", "2026-12-21", 10, "同作者", "低赞"),
          post("4", "2026-12-21", 10001, "新作者", "泰式广告火锅", 10000000),
          post("5", "2026-12-22", 900, "未来", "未来视频"),
          post("6", "2024-08-01", 10000, "旧", "旧视频"),
          post("7", null, 999, "无", "无日期"),
          post("8", "2026-11-01", 900, "讲师", "制作教程"),
        ],
      };
      return ok({
        runId: "mock123",
        status: "COMPLETED",
        providerResponse: { data, httpStatus: 200 },
        cost: { value: 0 },
      });
    }
    if (/^\/(api|popost)\//.test(path)) {
      errors.push(path);
      return r.abort();
    }
    return r.continue();
  });
  const el = (s) => page.locator(s).first(),
    click = (s) => el(s).click(),
    fill = (s, t) => el(s).fill(t),
    show = (s) => el(s).waitFor({ state: "visible" }),
    escape = () => page.keyboard.press("Escape");
  const download = async (s) => {
    const d = page.waitForEvent("download");
    await click(s);
    return fs.readFile(await (await d).path());
  };
  try {
    await page.clock.setFixedTime(new Date("2026-12-21T02:00:00Z"));
    const rows = fixture.dy;
    const fresh = rows.filter((v) => v.isNew);
    const kinds = (x) => [x.kind, ...(x.also || [])];
    await page.route("**/sample.json", r => r.fulfill({json:fixture}));
    await page.goto(base);
    await show(".featured");
    assert.doesNotMatch(
      await page.locator("body").textContent(),
      /推荐选题|按平台查看|YouTube|小红书|TikTok|平台分布/,
    );
    assert.match(await el("#stat").textContent(), /2026-06-21/);
    assert.equal(
      await el("#author").getAttribute("href"),
      "https://www.helansgetai.com/",
    );
    const cards = page.locator(".vw");
    const links = () =>
      page.locator(".vc").evaluateAll((nodes) => nodes.map((x) => x.href));
    const checkSize = async () => {
      const sizes = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        innerWidth,
        ...[...document.querySelectorAll(".vw,.th")].map(
          (el) => el.offsetWidth / el.offsetHeight,
        ),
      ]);
      assert.equal(sizes[0], sizes[1]);
      assert(
        sizes.slice(2).every((x) => Math.abs(x - 0.75) < 0.008),
        sizes,
      );
    };
    for (const width of [320, 360, 375, 390, 768, 820, 831, 1024, 1025, 1100, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await checkSize();
      const requests = [];
      const observe = req => requests.push(req.url());
      page.on("request", observe);
      await click("#gmv");
      await show("#gmvInfo[open]");
      assert.match(await el("#gmvInfo").textContent(), /蝉妈妈/);
      assert.match(await el("#gmvInfo").textContent(), /当前版本未接入/);
      if (width === 390) await escape();
      else await click("#gmvInfo .close-dialog");
      assert(await el("#gmvInfo").isHidden());
      page.off("request", observe);
      assert.deepEqual(requests, []);
    }
    assert.equal(await cards.count(), 30);
    assert((await el("#more").textContent()).includes("还剩 " + (rows.length - 30) + " 条"));
    await click("#more");
    assert.equal(await cards.count(), 60);
    assert((await el("#more").textContent()).includes("还剩 " + (rows.length - 60) + " 条"));
    await cards.nth(30).locator(".rp-open").click();
    assert((await el(".rpo").inputValue()).includes(rows[30].url));
    for (let n = 60; n < rows.length; n += 30) {
      await click("#more");
      assert.equal(await cards.count(), Math.min(n + 30, rows.length));
    }
    assert(await el("#more").isHidden());
    assert((await el(".rpo").inputValue()).includes(rows[30].url));
    assert.deepEqual(
      await links(),
      rows.map((x) => x.url),
    );
    assert.equal(await cards.count(), rows.length);
    const colors = await page
      .locator(".chip.heat")
      .evaluateAll((nodes) => nodes.map((el) => getComputedStyle(el).color));
    assert(new Set(colors).size >= 5);
    await click('#chart [data-kind="外星人带货"]');
    assert.equal(await cards.count(), rows.filter(x => kinds(x).includes("外星人带货")).length);
    assert(await el("#more").isHidden());
    assert(
      (await links()).includes(
        rows.find(v => v.kind === "外星人带货").url,
      ),
    );
    await click("#seeAll");
    assert.equal(await page.locator("#kind [data-value]").count(), new Set(rows.flatMap(kinds)).size + 1);
    await click('#industry [data-value="工业制造"]');
    const industry = rows.filter((x) => x.category === "工业制造");
    assert.equal(await cards.count(), industry.length);
    if (await el("#expand").isVisible()) await click("#expand");
    assert.deepEqual(
      new Set(
        await page
          .locator("#kind [data-value]")
          .evaluateAll((ns) => ns.map((n) => n.dataset.value)),
      ),
      new Set(["", ...industry.flatMap((x) => [x.kind, ...(x.also || [])])]),
    );
    await click('#kind [data-value="科幻奇遇"]');
    const selected = industry.filter((x) => x.kind === "科幻奇遇");
    assert.deepEqual(
      await links(),
      selected.map((x) => x.url),
    );
    assert.doesNotMatch(await page.content(), /tikhub/i);
    const csv = (await download("#dl")).toString();
    assert.doesNotMatch(csv, /tikhub/i);
    assert(csv.includes(selected[0].url) && !csv.includes(rows[0].url));
    await click("#reset");
    await click("#demoFlag");
    assert.equal(await el("#demoFlag").getAttribute("aria-pressed"), "true");
    for (let i = 30; i < fresh.length; i += 30) await click("#more");
    assert.deepEqual(await links(), fresh.map(x => x.url));
    assert(await el("#more").isHidden());
    await click("#reset");
    assert.equal(await el("#demoFlag").getAttribute("aria-pressed"), "false");
    await click("#aiOnly");
    const mentioned = rows.filter(x => x.aiMention);
    assert.equal(await el("#listTitle").textContent(), mentioned.length + " 条视频");
    assert.equal(await cards.count(), 30);
    for (let i = 30; i < mentioned.length; i += 30) await click("#more");
    assert.equal(await cards.count(), mentioned.length);
    assert(await el("#more").isHidden());
    await click("#reset");
    for (const k of ["views", "date", "likes"]) {
      await click('#feedOrder [data-value="' + k + '"]');
      const sorted = [...rows].sort((a, b) =>
        k === "date" ? b.date.localeCompare(a.date) : b[k] - a[k],
      );
      assert.deepEqual(
        await links(),
        sorted.slice(0, 30).map((x) => x.url),
      );
    }
    await click("[data-v=list]");
    await show(".lw");
    await click(".lw .rp-open");
    await fill(".rpt", "工厂询盘");
    assert((await el(".rpo").inputValue()).includes("工厂询盘"));
    assert(
      (await el(".rpo").inputValue()).includes(
        await el(".li").getAttribute("href"),
      ),
    );
    await click(".rp-skip");
    await click(".rp-cp");
    await show(".rp-cp.ok");
    await click("[data-v=card]");
    const favoriteUrl = await el(".video-fav").getAttribute("data-id");
    await click(".video-fav");
    await show(".video-fav[aria-pressed=true]");
    await click("#bookmarks");
    await show("#favList a");
    await escape();
    await click("#remix");
    await fill("#rpUrl", "https://douyin.com.example.net/123");
    await click("#rpAnyQ");
    await show(".err-box");
    await fill("#rpUrl", "复制 https://v.douyin.com/123/ 打开抖音");
    await click("#rpAnyQ");
    await show("#rpAnyOut .rpo");
    await click("#desk");
    await click("#advanced");
    await fill("#terms", "短剧");
    await click("#dyTopics button");
    await click("#prefs .close-dialog");
    assert.equal(await el("#kw").inputValue(), "短剧，外星人带货");
    await click("#go");
    await fill("#key", "test-key");
    await fill("#pkey", "test-pkey");
    await click("#bal");
    await show('#balv:has-text("12.50")');
    await click("#pbal");
    await show('#pbalv:has-text("42")');
    await escape();
    accept = false;
    await click("#go");
    assert.equal(calls.length, 0);
    accept = true;
    await click("#go");
    await show("#go:enabled");
    assert.equal(calls.length, 2);
    assert.equal(await cards.count(), 2);
    assert.equal(await el(".vt").textContent(), "泰式广告火锅");
    await show(".views.h5");
    await show(".views.hnone");
    await click('#industry [data-value="工业制造"]');
    assert.deepEqual(await links(), ["https://www.douyin.com/video/2"]);
    await click("#demo");
    await show("#demoFlag");
    await click("#remix");
    await click("#rpAnyF button[type=submit]");
    await show("#rpAnyOut video");
    await click("#rpAnyOut .rp-fav");
    await show(".rp-fav[aria-pressed=true]");
    await click("#bookmarks");
    await show(".hr-open");
    await escape();
    await click("#histBtn");
    await click("[data-h=R]");
    await click("#hrFo");
    await show(".hr-open");
    await click(".hr-open");
    await show("#rpAnyOut .rp-tt");
    await click("#histBtn");
    const backup = await download("#hExp");
    assert.doesNotMatch(backup.toString(), /tikhub/i);
    assert(!backup.toString().includes("test-key"));
    assert(!backup.toString().includes("test-pkey"));
    assert.equal(JSON.parse(backup).runs.length, 1);
    await el("#hImp").setInputFiles({
      name: "backup.json",
      mimeType: "application/json",
      buffer: backup,
    });
    await show('#hNote:has-text("导入了")');
    await escape();
    await page.reload();
    await show(".featured");
    // Returning to the mixed feed may move the most-liked post to a later page.
    const favoriteIndex = rows.findIndex((x) => x.url === favoriteUrl);
    assert(favoriteIndex >= 0);
    for (let i = 30; i <= favoriteIndex; i += 30) await click("#more");
    await show('.video-fav[data-id="' + favoriteUrl + '"][aria-pressed=true]');
    assert.equal(await el("#key").inputValue(), "");
    await click("#histBtn");
    await click("[data-h=S]");
    await click(".h-open");
    await show("#demo");
    assert.equal(await cards.count(), 2);
    await page.clock.setFixedTime(new Date("2026-12-22T00:01:00+08:00"));
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    assert.equal(await cards.count(), 1);
    await page.clock.setFixedTime(new Date("2027-08-31T00:01:00+08:00"));
    await click("#demo");
    await show(".empty-state");
    assert.match(await el("#stat").textContent(), /2027-02-28/);
    assert.deepEqual(errors, []);
    console.log(
      "Douyin library, 11 viewport sizes, date boundaries, filters, exports, remix, favorites and mock collection passed.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
