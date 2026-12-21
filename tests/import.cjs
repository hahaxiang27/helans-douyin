// Isolated browser with a simulated Monid gateway. No external requests.
const { base, launch, fixture } = require("./browser.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const direct = "/api/v1/douyin/app/v3/fetch_one_video";
const short = direct + "_by_share_url";
const id = "7708000000000000001";
const link = "https://www.douyin.com/video/" + id;
const shared = "复制打开抖音，看看这个作品 https://v.douyin.com/Ex_1-2/?share=private 11/25";
(async () => {
  const browser = await launch();
  try {
    const {dy} = fixture;
    const calls = [], errors = [];
    let mode = "ok", accept = true, polls = 0;
    const setup = async () => {
      const page = await browser.newPage({reducedMotion:"reduce"});
      page.setDefaultTimeout(5000);
      page.on("pageerror", e => errors.push(e.message));
      page.on("dialog", async d => {
        if (!/备份/.test(d.message()) && !d.message().includes("$0.001"))
          errors.push(d.message());
        await (accept ? d.accept() : d.dismiss());
      });
      await page.route("**/*", async route => {
        const req = route.request(), u = new URL(req.url());
        if (u.origin !== base) return route.abort();
        if (u.pathname === "/sample.json") return route.fulfill({json:fixture});
        if (!u.pathname.startsWith("/api/")) return route.continue();
        const reply = (json,status=200) => route.fulfill({json,status});
        if (req.headers()["x-monid-key"] !== "mock-secret") errors.push("key");
        const data = req.postDataJSON() || {};
        const { provider, endpoint, input } = data;
        const detail = {
          aweme_id:mode === "mismatch" ? id : input?.queryParams?.aweme_id || id, desc:"外星人卖钢材 #AI",author:{nickname:"测试工厂"},
          video:{duration:14500}, statistics:{digg_count:1258,play_count:0},
          create_time:Date.parse(mode === "old" ? "2026-06-20" : "2026-11-23")/1000,
        };
        if (mode === "photo") detail.images = [{}];
        if (u.pathname === "/api/runs/test123") {
          polls++;
          return reply({runId:"test123",status:"COMPLETED",output:{data:{aweme_detail:detail}}});
        }
        if (provider !== "douyin" || ![direct,short].includes(endpoint))
          errors.push("unexpected endpoint");
        if (u.pathname === "/api/inspect")
          return reply({endpoint,price:{type:"PER_CALL",amount:{value:0.001,currency:"USD"}}});
        if (u.pathname !== "/api/start") return route.abort();
        calls.push(data);
        if (mode === "balance") return reply({message:"insufficient balance"},402);
        if (mode === "ok" && endpoint === short)
          return reply({runId:"test123", status:"RUNNING"},202);
        return reply({runId:"test234",status:"COMPLETED",providerResponse:{
          httpStatus:200,data:{data:{aweme_detail:detail}}}});
      });
      await page.clock.setFixedTime(new Date("2026-12-21T02:00:00Z"));
      await page.goto(base);
      await page.waitForSelector(".featured");
      return page;
    };
    const page = await setup();
    const button = s => page.locator(s).first().click();
    const paste = text => page.locator("#shareLink").evaluate((el, text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      el.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));
    }, text);
    const note = str => page.locator("#importNote").filter({hasText:str}).waitFor();
    const first = () => page.locator(".vc").first().getAttribute("href");
    await paste("https://www.douyin.com.example.org/video/" + id);
    await note("请粘贴一条");
    await paste(dy[8].url + "?foo=bar");
    await note("未重复");
    assert.equal(await first(),dy[8].url);
    assert.equal(await page.locator("#listTitle").textContent(),dy.length+" 条视频");
    await paste(shared);
    await page.waitForSelector("#keys[open]");
    await page.fill("#key","mock-secret");
    await page.keyboard.press("Escape");
    accept = false;
    await button("#saveLink");
    await note("已取消");
    assert.equal(calls.length,0);
    accept = true;
    await paste(shared);
    await note("已收藏并加入");
    assert.equal(polls,1);
    assert.deepEqual(calls,[{provider:"douyin",endpoint:short,
      input:{queryParams:{share_url:"https://v.douyin.com/Ex_1-2/"}}, maxCost:0.001}]);
    assert.equal(await first(),link);
    assert.equal(await page.locator(".vw").count(),30);
    assert.equal(await page.locator(".vw .video-fav").first().getAttribute("aria-pressed"),"true");
    await button("#bookmarks");
    assert.equal(await page.locator("#favList a").count(),2);
    assert.equal(await page.locator("#favList a").first().getAttribute("href"),link);
    await page.keyboard.press("Escape");
    for (const candidate of [link, shared, "https://www.douyin.com/?modal_id="+id]) {
      await paste(candidate);
      await note("未重复");
      await page.locator("#saveLink:enabled").waitFor();
    }
    assert.equal(calls.length,1);
    for (const [m, msg] of [["balance","余额不足"],["old","近 6 个月内"],["photo","图文作品"],["mismatch","未取得对应"]]) {
      mode = m;
      await page.fill("#shareLink",link.slice(0,-1)+"2");
      await page.press("#shareLink","Enter");
      await note(msg);
      assert.equal(await page.locator("#listTitle").textContent(),dy.length+1+" 条视频");
      assert.equal(calls.at(-1).input.queryParams.aweme_id,id.slice(0,-1)+"2");
    }
    await page.reload();
    await page.waitForSelector(".featured");
    assert.equal(await first(),link);
    await button("#mine");
    assert.equal(await page.locator(".vw").count(),2);
    await button(".video-fav");
    await page.waitForSelector('.vw:first-child .video-fav[aria-pressed=false]');
    await button("#histBtn");
    const download = page.waitForEvent("download");
    await button("#hExp");
    const backup = await fs.readFile(await (await download).path());
    assert.doesNotMatch(backup.toString(),/private|mock-secret|tikhub/i);
    assert.equal(JSON.parse(backup).imports.length,2);
    const restored = await setup();
    await restored.click("#histBtn");
    await restored.locator("#hImp").setInputFiles({name:"backup.json",mimeType:"application/json",buffer:backup});
    await restored.locator("#hNote").filter({hasText:"2 条个人视频"}).waitFor();
    await restored.keyboard.press("Escape");
    await restored.click("#mine");
    assert.equal(await restored.locator(".vw").count(),2);
    assert.equal(await restored.locator(".vw .video-fav").first().getAttribute("aria-pressed"),"false");
    mode = "ok";
    await restored.click("#settings");
    await restored.fill("#key","mock-secret");
    await restored.keyboard.press("Escape");
    const nextId = id.slice(0,-1)+"3";
    await restored.fill("#shareLink","https://www.iesdouyin.com/share/video/"+nextId+"/?foo=bar");
    await restored.click("#saveLink");
    await restored.locator("#importNote").filter({hasText:"已收藏并加入"}).waitFor();
    assert.equal(await restored.locator(".vc").first().getAttribute("href"),
      "https://www.douyin.com/video/"+nextId);
    assert.equal(calls.at(-1).endpoint,direct);
    await restored.route("**/sample.json", route => route.fulfill({status:404,body:"missing"}));
    await restored.reload();
    await restored.waitForSelector(".featured");
    assert.equal(await restored.locator(".vw").count(),3);
    assert.deepEqual(errors,[]);
    console.log("Monid import, quote, paste, duplicate, invalid, failure, recency, storage and backup checks passed.");
  } finally {
    await browser.close();
  }
})().catch(e=>{ console.error(e); process.exitCode=1; });
