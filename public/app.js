{
  const $ = (s) => document.querySelector(s);
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const fmt = (n) =>
    n == null
      ? "–"
      : n >= 1e8
        ? (n / 1e8).toFixed(1) + " 亿"
        : n >= 1e4
          ? Math.floor(n / 1000) / 10 + "万"
          : String(n);
  const mmss = (s) =>
    s == null
      ? ""
      : Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0");
  const list = (v) =>
    v
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  // popost 复刻：默认开启
  const RP = true;
  document.body.classList.toggle("rp", RP);
  const F = ["kw"];
  const saved = JSON.parse(localStorage.getItem("lr-form") || "{}");
  F.forEach((id) => {
    if (saved[id] != null) $("#" + id).value = saved[id];
  });
  if (saved.dy) $("#kw").value = saved.dy;
  if (saved.uniqueDy != null) $("#uniqueDy").checked = saved.uniqueDy;
  const sk = localStorage.getItem("lr-key");
  if (sk) {
    $("#key").value = sk;
    $("#remember").checked = true;
  }
  const spk = localStorage.getItem("lr-pkey");
  if (spk) {
    $("#pkey").value = spk;
    $("#premember").checked = true;
  }
  function persist() {
    const o = {};
    F.forEach((id) => (o[id] = $("#" + id).value));
    o.uniqueDy = $("#uniqueDy").checked;
    localStorage.setItem("lr-form", JSON.stringify(o));
    if ($("#remember").checked && $("#key").value)
      localStorage.setItem("lr-key", $("#key").value.trim());
    else localStorage.removeItem("lr-key");
    if ($("#premember").checked && $("#pkey").value)
      localStorage.setItem("lr-pkey", $("#pkey").value.trim());
    else localStorage.removeItem("lr-pkey");
    plan();
    keyUi();
  }
  document
    .querySelectorAll("#kw,#uniqueDy")
    .forEach((el) => el.addEventListener("input", persist));
  ["#key", "#pkey"].forEach((id) => {
    const el = $(id);
    if (!el.closest("aside")) el.addEventListener("input", persist);
  });
  $("#remember").addEventListener("change", persist);
  $("#premember").addEventListener("change", persist);

  $("#terms").oninput = () => {
    $("#kw").value = $("#terms").value;
    persist();
  };
  $("#dyTopics").onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    $("#kw").value = [
      ...new Set([...list($("#kw").value), button.textContent.trim()]),
    ].join("，");
    persist();
  };
  function jobs() {
    const J = [];
    new Set(list($("#kw").value)).forEach((q) =>
      J.push({
        src: "dy",
        paid: 0.01,
        label: `抖音搜「${q}」`,
        provider: "douyin",
        endpoint: "/api/v1/douyin/search/fetch_general_search_v2",
        input: {
          body: {
            keyword: q,
            sort_type: "1",
            content_type: "1",
            publish_time: "0",
            filter_duration: "0",
            cursor: 0,
            search_id: "",
            backtrace: "",
          },
        },
        q,
      }),
    );
    return { J };
  }
  let D = { dy: [], runs: [] },
    busy = false,
    DEMO = true;
  function plan() {
    const n = jobs().J.length;
    $("#terms").value = $("#kw").value;
    $("#plan").textContent = n
      ? `预计调用 ${n} 次 · $${(n * 0.01).toFixed(2)}`
      : "请输入抖音关键词";
    $("#sources").textContent = n
      ? `抖音 · 预计 $${(n * 0.01).toFixed(2)} · 确认后采集`
      : "多个关键词用逗号分隔";
    $("#go").disabled = busy || importing;
  }
  const key = () => $("#key").value.trim();
  const api = async (path, opt = {}) => {
    const r = await fetch(path, {
      ...opt,
      headers: {
        "Content-Type": "application/json",
        "X-Monid-Key": key(),
        ...(opt.headers || {}),
      },
    });
    let j = null;
    try {
      j = await r.json();
    } catch {}
    return { status: r.status, j };
  };
  const OVERFLOW = [
    "download_link",
    "content_type",
    "link_expires_at",
    "file_expires_at",
  ];
  async function runMonid(provider, endpoint, input, maxCost) {
    try {
      let { status, j } = await api("/api/start", {
        method: "POST",
        body: JSON.stringify({ provider, endpoint, input, maxCost }),
      });
      if (!j || !j.runId)
        return {
          ok: false,
          error:
            (j?.error?.message || j?.message || j?.error || "HTTP " + status) +
            (status === 401
              ? "（Key 不对）"
              : status === 402
                ? "（余额不足）"
                : ""),
          cost: 0,
        };
      const t0 = Date.now();
      while (
        !["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"].includes(j.status) &&
        Date.now() - t0 < 240000
      ) {
        await new Promise((z) => setTimeout(z, 1500));
        const g = await api("/api/runs/" + encodeURIComponent(j.runId));
        if (g.j && g.j.runId) j = g.j;
      }
      const pr = j.providerResponse || {},
        hs = pr.httpStatus || 0;
      let out = pr.data ?? j.output ?? pr.error;
      if (out && typeof out === "object" && !Array.isArray(out)) {
        const v = Object.values(out);
        if (
          v.length === 1 &&
          v[0] &&
          typeof v[0] === "object" &&
          Object.keys(v[0]).every((k) => OVERFLOW.includes(k)) &&
          v[0].download_link &&
          !/image|gif|svg/i.test(v[0].content_type || "")
        ) {
          const f = await api(
            "/api/file?u=" + encodeURIComponent(v[0].download_link),
          );
          out = f.j;
        }
      }
      const ok = j.status === "COMPLETED" && hs < 400;
      return {
        ok,
        httpStatus: hs,
        cost: Number(j.cost?.value) || 0,
        output: ok ? out : null,
        error: ok
          ? null
          : out?.message ||
            out?.error?.message ||
            (typeof out?.error === "string" ? out.error : null) ||
            j.status ||
            "失败",
      };
    } catch (e) {
      return {
        ok: false,
        error:
          location.protocol === "file:"
            ? "请通过网址打开，不要直接双击文件"
            : "网络出错：" + e.message,
        cost: 0,
      };
    }
  }
  const zh = (e) => {
    e = String(e || "失败");
    const m = e.match(/Rate limited\. Retry after (\d+)s/i);
    if (m) return `免费额度暂时用完，约 ${Math.ceil(m[1] / 60)} 分钟后恢复`;
    if (/temporarily unavailable/i.test(e)) return "接口暂时不可用";
    if (/Nothing was found/i.test(e)) return "没有找到内容";
    if (/key|授权|鉴权/i.test(e)) return "请检查采集密钥和权限";
    if (/BLOCKED/i.test(e)) return "Monid 工作区限制了这次调用";
    if (/balance|余额|insufficient/i.test(e)) return "采集账户余额不足";
    return "采集请求失败，请检查接口设置或稍后重试";
  };
  let total = 0,
    doneN = 0;
  async function call(label, provider, endpoint, input, paid) {
    const line = document.createElement("div");
    line.innerHTML = `<span class="s run">…</span><span>${esc(label)}${paid ? " · 付费" : ""}</span><span class="c"></span>`;
    $("#log").append(line);
    $("#log").scrollTop = 1e9;
    let r = await runMonid(provider, endpoint, input);
    if (
      !paid &&
      !r.ok &&
      /temporarily unavailable|timed out/i.test(r.error || "")
    ) {
      line.querySelector(".c").textContent = "暂时不可用，3 秒后重试…";
      await new Promise((z) => setTimeout(z, 3000));
      r = await runMonid(provider, endpoint, input);
    }
    D.runs.push({
      label,
      provider,
      endpoint,
      ok: r.ok,
      status: r.httpStatus,
      cost: r.cost || 0,
      err: r.ok ? null : zh(r.error),
    });
    const s = line.querySelector(".s");
    s.textContent = r.ok ? "✓" : "✗";
    s.className = "s " + (r.ok ? "ok" : "err");
    line.querySelector(".c").textContent = r.ok
      ? "$" + (r.cost || 0).toFixed(5)
      : zh(r.error).slice(0, 60);
    doneN++;
    $("#prog i").style.width =
      Math.min(100, (doneN / Math.max(total, 1)) * 100) + "%";
    stat();
    return r.ok ? r.output : null;
  }
  async function pool(tasks, n = 3) {
    const q = [...tasks];
    await Promise.all(
      Array.from({ length: n }, async () => {
        while (q.length) await q.shift()();
      }),
    );
  }

  function norm(j, o) {
    if (j.src === "dy")
      (findKey(o, "business_data") || []).forEach((b) => {
        const v = b?.data?.aweme_info || b?.aweme_info;
        if (!v?.aweme_id) return;
        if (
          v.images?.length ||
          v.image_post_info ||
          !Number.isFinite(+v.create_time) ||
          !v.create_time
        )
          return;
        if (
          $("#uniqueDy").checked &&
          /教程|教你|制作技巧|手把手|提示词|经验复盘|剪辑教学|拍摄教学|工作流|制作流程|一键生成|培训课|零基础|怎么制作|如何制作|新手入门|变现玩法/.test(
            v.desc || "",
          )
        )
          return;
        const s = v.statistics || {},
          t = String(v.desc || "")
            .split("\n")[0]
            .trim();
        D.dy.push({
          title: (t.replace(/#\S+/g, "").trim() || t).slice(0, 80),
          ch: v.author?.nickname || "",
          creatorId: String(
            v.author?.uid || v.author?.sec_uid || v.author?.unique_id || "",
          ),
          platform: "dy",
          source: "Monid",
          views: s.play_count > 0 ? +s.play_count : null,
          aiMention: aiPattern.test(v.desc || ""),
          likes: s.digg_count ?? null,
          collects: s.collect_count ?? null,
          shares: s.share_count ?? null,
          comments: s.comment_count ?? null,
          ...classify(v.desc, j.q),
          dur: v.duration ? Math.round(v.duration / 1000) : null,
          url: `https://www.douyin.com/video/${v.aweme_id}`,
          thumb: v.video?.cover?.url_list?.[0] || "",
          date: dayOf(Number(v.create_time) * 1000),
          q: j.q,
        });
      });
  }
  const findKey = (o, k) => {
    if (!o || typeof o !== "object") return null;
    if (Array.isArray(o[k])) return o[k];
    for (const v of Object.values(o)) {
      const r = findKey(v, k);
      if (r) return r;
    }
    return null;
  };
  const dedupe = (a, k = "url") => {
    const s = new Set();
    return a.filter((x) => !s.has(x[k]) && s.add(x[k]));
  };
  function closePops() {
    document.querySelector("dialog[open]")?.close();
  }
  function notice(text) {
    const t = $("#toast");
    t.textContent = text;
    t.hidden = false;
    clearTimeout(t.timer);
    t.timer = setTimeout(() => (t.hidden = true), 2300);
  }
  function keyUi() {
    $("#settings i").classList.toggle("ready", !!key() || !!pkey());
  }
  function openKey() {
    $("#keys").showModal();
    $("#key").focus();
  }
  $("#gmv").onclick = () => $("#gmvInfo").showModal();
  $("#settings").onclick = openKey;
  $("#advanced").onclick = () => $("#prefs").showModal();
  document.querySelectorAll("dialog").forEach((d) => {
    d.onclick = (e) => {
      if (e.target.closest(".close,.close-dialog")) d.close();
    };
  });
  $("#desk").onclick = () => {
    setTab("M");
    scrollTo(0, 0);
  };
  $("#remix").onclick = () => {
    setTab("R");
    scrollTo(0, 0);
    $("#rpUrl").focus();
  };
  $("#bookmarks").onclick = () => library(true);
  $("#histBtn").onclick = () => library(false);
  function library(fav) {
    $("#histPop").classList.toggle("onlyFav", fav);
    hTab("S");
    $("#histPop").showModal();
    $("#histPop").scrollTop = 0;
    refreshHist();
  }
  $("#search").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy || importing) return;
    const tasks = jobs().J,
      paid = tasks.filter((j) => j.paid);
    if (!tasks.length) {
      notice("请输入抖音关键词");
      $("#kw").focus();
      return;
    }
    if (!key()) {
      openKey();
      $("#balv").textContent = "开始采集前，请先填写 Monid Key";
      return;
    }
    if (
      paid.length &&
      !confirm(
        "本次包含付费采集，预计 $" +
          paid.reduce((s, j) => s + j.paid, 0).toFixed(5) +
          "，以服务商实际扣费为准。确认继续？\n" +
          paid.map((j) => j.label).join("\n"),
      )
    )
      return;

    busy = true;
    DEMO = false;
    CUR_RUN = null;
    D = { dy: [], runs: [] };
    total = tasks.length;
    doneN = 0;
    $("#log").replaceChildren();
    $("#logBox").open = true;
    $("#prog").classList.remove("hidden");
    $("#prog i").style.width = "2%";
    $("#outTitle").textContent = "正在采集抖音视频…";
    for (const id of ["kw", "go", "advanced", "demo", "shareLink", "saveLink"])
      $("#" + id).disabled = true;
    resetFilters();
    $("#out").scrollIntoView();
    try {
      await pool(
        tasks.map((j) => async () => {
          const o = await call(
            j.label,
            j.provider,
            j.endpoint,
            j.input,
            j.paid,
          );
          if (o) norm(j, o);
        }),
      );
      D.dy = recent(D.dy.sort((a, b) => (b.likes || 0) - (a.likes || 0)));
      if ($("#uniqueDy").checked) {
        const authors = new Set();
        D.dy = D.dy.filter((v) => {
          const id = v.creatorId || v.ch.trim().toLowerCase() || v.url;
          return !authors.has(id) && authors.add(id);
        });
      }
      $("#outTitle").textContent = runTitle();
      $("#logBox").open = !D.dy.length || D.runs.some((r) => !r.ok);
      if (D.dy.length) await saveRun();
    } catch (err) {
      $("#outTitle").textContent = "采集失败，请检查调用记录";
      $("#logBox").open = true;
    } finally {
      busy = false;
      for (const id of ["kw", "go", "advanced", "demo", "shareLink", "saveLink"])
        $("#" + id).disabled = false;
      $("#prog").classList.add("hidden");
      render();
    }
  });
  function stat() {
    const t = D.runs.reduce((a, r) => a + r.cost, 0),
      bad = D.runs.filter((r) => !r.ok).length;
    const calls = D.runs.length;
    $("#stat").textContent =
      DEMO && !calls
        ? ""
        : calls +
          " 次调用 · $" +
          t.toFixed(5) +
          (bad ? " · " + bad + " 次失败" : "");
    $("#logBox").classList.toggle("hidden", DEMO && !calls);
    $("#logSum").textContent =
      DEMO && !calls
        ? "示例数据，未调用接口"
        : `调用记录 · ${calls} 次${bad ? `，${bad} 次出错` : ""}（花费以 Monid 后台为准）`;
  }

  // Douyin publication dates and the rolling cutoff both use China Standard Time.
  function dayOf(ms) {
    const d = new Date(ms + 8 * 3600000);
    return Number.isFinite(+d) ? d.toISOString().slice(0, 10) : "";
  }
  function period() {
    const end = dayOf(Date.now());
    const [y, m, d] = end.split("-").map(Number);
    const last = new Date(Date.UTC(y, m - 6, 0)).getUTCDate();
    return { start: dayOf(Date.UTC(y, m - 7, Math.min(d, last))), end };
  }
  const aiPattern = /(?<![a-z])ai|aigc|即梦|豆包生成|可灵|seedance|生成式/i;
  const industries = [
    ["工业制造", /钢材|钢铁|纸箱|工厂|制造|塑料|机械|建材|五金|焊接|工业/],
    ["餐饮食品", /美食|餐饮|饭店|餐厅|火锅|水果|零食|饮料|奶茶|咖啡|白酒|烧烤/],
    ["服饰美妆", /鞋|衣服|服装|美妆|护肤|口红|防晒|羽绒服/],
    ["家居日用", /家居|家具|椅子|沙发|床垫|洗衣液|清洁|日用/],
    ["汽车出行", /汽车|新车|车展|电动车|新能源车|出行/],
    ["数码家电", /手机|数码|电脑|耳机|家电|冰箱|空调|洗衣机/],
    ["宠物户外", /宠物|猫粮|狗粮|萌宠|户外|露营/],
    ["本地生活", /探店|到店|门店|团购|酒店|景区|旅行|同城/],
    ["品牌创意", /品牌|创意广告/],
  ];
  const formats = [
    ["外星人带货", /外星|外星人科普/],
    ["泰式广告", /泰式|泰国.*广告/],
    ["万物拟人", /拟人|成精/],
    ["看图猜奖", /有奖|猜奖|猜图|看图猜/],
    ["科幻奇遇", /科幻|飞船|宇宙/],
    ["萌宠剧情", /萌宠|猫咪|狗狗/],
    ["职场喜剧", /职场|打工人/],
    ["悬疑反转", /悬疑|反转/],
    ["反差营销", /反差/],
    ["古装穿越", /古装|穿越/],
    ["视觉特效", /特效/],
    ["搞笑动画", /动画/],
    ["剧情带货", /剧情|短剧/],
  ];
  function classify(text = "", q = "") {
    const match = (rules) =>
      [text, q]
        .map((t) => rules.find(([, re]) => re.test(t))?.[0])
        .find(Boolean);
    return {
      category: match(industries) || "其他行业",
      kind: match(formats) || "其他形式",
    };
  }
  function recent(rows = []) {
    const { start, end } = period();
    return dedupe(
      rows.filter(
        (v) =>
          rpOk(v) &&
          (!v.platform || v.platform === "dy") &&
          typeof v.date === "string" &&
          v.date >= start &&
          v.date <= end &&
          dayOf(Date.parse(v.date)) === v.date,
      ),
    ).map((v) => {
      if (!v.kind || !v.category)
        return {
          ...classify(v.title, v.q),
          aiMention: aiPattern.test(v.title),
          ...v,
        };
      return v;
    });
  }
  const tierNames = ["不足 1千", "1千+", "1万+", "10万+", "100万+", "1000万+"];
  const tier = (n) =>
    n == null
      ? "none"
      : [1000, 10000, 100000, 1000000, 10000000].filter((t) => n >= t).length;
  $(".legend").innerHTML =
    "<span>播放 / 赞</span>" +
    tierNames.map((l, i) => `<span class="heat h${i}">${l}</span>`).join("");
  const filters = { industry: "", kind: "", feedOrder: "mix" };
  const orders = [
    ["mix", "综合推荐"],
    ["views", "播放最多"],
    ["likes", "点赞最多"],
    ["date", "最新发布"],
  ];
  const PAGE_SIZE = 30;
  let mineOnly = false,
    newOnly = false,
    expanded = false,
    limit = PAGE_SIZE,
    lastDate = "",
    shown = [];
  function resetFilters(kind = "") {
    Object.assign(filters, { industry: "", kind, feedOrder: "mix" });
    mineOnly = newOnly = false;
    $("#aiOnly").checked = false;
    expanded = false;
    limit = PAGE_SIZE;
    render();
  }
  const kindsOf = (v) => [v.kind, ...(Array.isArray(v.also) ? v.also : [])];
  function counts(rows, key) {
    const groups = new Map();
    for (const row of rows) {
      for (const value of key === "kind" ? kindsOf(row) : [row[key]])
        groups.set(value, (groups.get(value) || 0) + 1);
    }
    return [...groups].sort((a, b) => b[1] - a[1]);
  }
  function distribution(rows) {
    const groups = counts(rows, "kind"),
      max = groups[0]?.[1] || 1;
    const picks = [
      "外星人带货",
      "泰式广告",
      "万物拟人",
      "科幻奇遇",
      "看图猜奖",
      "萌宠剧情",
    ];
    const rank = (k) => (picks.includes(k) ? picks.indexOf(k) : picks.length);
    $("#kindN").textContent = groups.length + " 种";
    $("#chart").innerHTML = groups
      .sort(([a], [b]) => rank(a) - rank(b))
      .slice(0, 6)
      .map(
        (
          [k, n],
          i,
        ) => `<button data-kind="${esc(k)}" aria-pressed="${filters.kind === k}">
        <span class="index">0${i + 1}</span>${esc(k)}<span class="rail"><i style="width:${(100 * n) / max}%"></i></span><b>${n} 条</b><span aria-hidden="true">↗</span></button>`,
      )
      .join("");
  }
  function choices(id, pairs) {
    $("#" + id).innerHTML = pairs
      .map(
        ([v, label, n]) =>
          `<button type="button" data-filter="${id}" data-value="${esc(v)}" aria-pressed="${v === filters[id]}">${esc(label)}${n == null ? "" : `<small>${n}</small>`}</button>`,
      )
      .join("");
  }
  function facet(id, rows, key) {
    const groups = counts(rows, key);
    if (!groups.some(([name]) => name === filters[id])) filters[id] = "";
    const collapse = id === "kind" && groups.length > 7;
    const visible = collapse && !expanded ? groups.slice(0, 7) : groups;
    if (filters[id] && !visible.some(([k]) => k === filters[id]))
      visible[6] = groups.find(([k]) => k === filters[id]);
    choices(id, [
      ["", "全部", rows.length],
      ...visible.map(([k, n]) => [k, k, n]),
    ]);
    if (collapse)
      $("#kind").insertAdjacentHTML(
        "beforeend",
        `<button id="expand" aria-expanded="${expanded}">${expanded ? "收起 ↑" : "全部 " + groups.length + " 种 ↓"}</button>`,
      );
  }
  function sourceRows() {
    return shown;
  }
  function render() {
    lastDate = period().end;
    stat();
    $("#demo").classList.toggle("hidden", DEMO);
    $("#demoFlag").classList.toggle("hidden", !DEMO);
    const all = recent(D.dy);
    distribution(all);
    const fresh = DEMO ? all.filter((v) => v.isNew) : [];
    if (!fresh.length) newOnly = false;
    if (DEMO) {
      $("#stat").textContent = period().start + " 至 " + lastDate;
      $("#demoFlag").textContent = (newOnly ? "仅看新增 " : "本期新增 ") + fresh.length + " 条";
      $("#demoFlag").disabled = !fresh.length;
      $("#demoFlag").setAttribute("aria-pressed", String(newOnly));
    }
    const mine = DEMO ? all.filter((v) => v.imported) : [];
    if (!mine.length) mineOnly = false;
    $("#mine").classList.toggle("hidden", !mine.length);
    $("#mine").textContent = "我的导入 " + mine.length;
    $("#mine").setAttribute("aria-pressed", String(mineOnly));
    let rows = mineOnly ? mine : newOnly ? fresh : all;
    if ($("#aiOnly").checked) rows = rows.filter((v) => v.aiMention);
    facet("industry", rows, "category");
    if (filters.industry)
      rows = rows.filter((v) => v.category === filters.industry);
    facet("kind", rows, "kind");
    if (filters.kind)
      rows = rows.filter((v) => kindsOf(v).includes(filters.kind));
    choices("feedOrder", orders);
    const by = filters.feedOrder;
    if (by === "date") rows.sort((a, b) => b.date.localeCompare(a.date));
    else if (by !== "mix") rows.sort((a, b) => (b[by] ?? -1) - (a[by] ?? -1));
    shown = rows;
    $("#dl").disabled = !rows.length;
    $("#listTitle").textContent = busy ? "采集中" : rows.length + " 条视频";
    $("#listNote").textContent = rows.length
      ? new Set(rows.map((v) => v.ch).filter(Boolean)).size +
        " 位作者 · " +
        (filters.kind ? 1 : new Set(rows.flatMap(kindsOf)).size) +
        " 种形式"
      : "";
    $("#list").innerHTML = rows.length
      ? `<div class="${VIEW === "card" ? "wall featured" : "lst"}">${rows.slice(0, limit).map(videoCard).join("")}</div>`
      : `<p class="empty-state">${busy ? "正在获取抖音视频…" : all.length ? "当前条件下没有视频，请重置筛选。" : "近 6 个月暂无符合条件的抖音视频，可以更换关键词采集。"}</p>`;
    syncFavButtons();
    updateMore();
  }
  function updateMore() {
    const remaining = Math.max(0, shown.length - limit);
    $("#more").classList.toggle("hidden", !remaining);
    $("#more").textContent = "加载更多 · 还剩 " + remaining + " 条";
  }
  function videoCard(x, i) {
    const title = esc(x.headline || x.title || "抖音视频");
    const details = `<span>${x.ch ? "@" + esc(x.ch) : "抖音"}</span><time>${esc(x.date)}</time>`;
    const stats = [
      ["views", "播放"],
      ["likes", "赞"],
      ["shares", "分享"],
      ["comments", "评论"],
      ["collects", "收藏"],
    ];
    const full = stats
      .filter(([k]) => x[k] != null)
      .map(([k, l]) => l + " " + Number(x[k]).toLocaleString("zh-CN"))
      .join(" · ");
    const metrics = stats
      .slice(0, VIEW === "card" ? 2 : 5)
      .map(([k, l], index) => {
        if (index > 1 && x[k] == null) return "";
        const n = x[k] == null ? null : Number(x[k]);
        return `<span class="chip ${k} ${index < 2 ? "heat h" + tier(n) : ""}" title="${l} ${n?.toLocaleString("zh-CN") ?? "未提供"}">${l} ${fmt(n)}</span>`;
      })
      .join("");
    const link = `href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" title="${esc(x.title)}&#10;${esc(full)}"`;
    const star = `<button class="video-fav" data-id="${esc(x.url)}"></button>`;
    const body = `<div class="vt">${title}</div><div class="byline">${details}</div><div class="chips">${metrics}</div>`;
    if (VIEW === "list")
      return `<div class="lw"><a ${link} class="li"><span class="rk">${i + 1}</span><div><span class="feedSource">${esc(x.category)} · ${esc(filters.kind || x.kind)}</span>${body}</div></a>${star}${rpBtn(i, x)}</div>`;
    const img = /^(covers\/[0-9]+\.(jpg|webp|png)$|https:\/\/)/i.test(
      x.thumb || "",
    )
      ? `<img loading="lazy" alt="" src="${esc(x.thumb)}" referrerpolicy="no-referrer" onerror="this.remove()">`
      : "";
    return `<article class="vw">
      <a class="vc" ${link}><div class="th">${img}<span class="rk">${esc(filters.kind || x.kind)}</span>
      <div class="vb"><div class="card-type">${esc(x.category)}${x.dur ? " · " + mmss(x.dur) : ""}</div>${body}</div></div></a>
      ${star}${rpBtn(i, x)}</article>`;
  }
  $("#filters").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "reset") return resetFilters();
    if (b.id === "expand") expanded = !expanded;
    else {
      const key = b.dataset.filter;
      filters[key] = b.dataset.value;
      if (key === "industry") {
        filters.kind = "";
        expanded = false;
      }
      limit = PAGE_SIZE;
    }
    render();
  };
  $("#mine").onclick = () => {
    mineOnly = !mineOnly;
    newOnly = false;
    limit = PAGE_SIZE;
    render();
  };
  $("#demoFlag").onclick = () => {
    mineOnly = false;
    newOnly = !newOnly;
    limit = PAGE_SIZE;
    render();
  };
  $("#aiOnly").onchange = () => {
    limit = PAGE_SIZE;
    render();
  };
  $("#more").onclick = () => {
    const start = limit;
    if (start >= shown.length) return;
    limit += PAGE_SIZE;
    const batch = shown
      .slice(start, limit)
      .map((x, i) => videoCard(x, start + i));
    $("#list > div").insertAdjacentHTML("beforeend", batch.join(""));
    syncFavButtons();
    updateMore();
  };
  $(".seg").onclick = (e) => {
    const b = e.target.closest("[data-v]");
    if (!b) return;
    VIEW = b.dataset.v;
    document
      .querySelectorAll("[data-v]")
      .forEach((btn) => btn.classList.toggle("on", btn === b));
    render();
  };
  $("#chart").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    resetFilters(b.dataset.kind);
    $("#out").scrollIntoView();
  };
  $("#seeAll").onclick = () => {
    expanded = true;
    filters.industry = filters.kind = "";
    mineOnly = newOnly = false;
    $("#aiOnly").checked = false;
    limit = PAGE_SIZE;
    render();
    $("#out").scrollIntoView();
  };
  $("#dl").onclick = () => {
    const a = document.createElement("a");
    const csv = [
      [
        "标题",
        "行业",
        "形式",
        "作者",
        "发布日期",
        "播放",
        "点赞",
        "分享",
        "评论",
        "收藏",
        "抖音链接",
        "本次新增",
        "AI 依据",
        "统计日期",
        "个人导入",
      ],
      ...recent(shown).map((x) => [
        x.headline || x.title,
        x.category,
        kindsOf(x).join("、"),
        x.ch,
        x.date,
        x.views,
        x.likes,
        x.shares,
        x.comments,
        x.collects,
        x.url,
        x.isNew == null ? "" : x.isNew ? "是" : "否",
        x.aiEvidence,
        x.measured,
        x.imported ? "是" : "",
      ]),
    ]
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(v ?? "")
                .replace(/^([=+@-])/, "'$1")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
    a.download = "抖音爆款-" + period().end + ".csv";
    a.href = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  let catalog = [];
  function showCatalog(imports) {
    DEMO = true;
    CUR_RUN = null;
    const personal = imports.sort((a,b) => b.ts - a.ts).map(x => x.video);
    D = { dy: recent([...personal, ...catalog]), runs: [] };
    $("#outTitle").textContent = "抖音爆款视频库";
    resetFilters();
  }
  async function loadDemo() {
    if (busy || importing) return;
    let editionDate;
    try {
      const response = await fetch("sample.json", { cache: "no-store" });
      if (!response.ok) throw new Error("Catalog unavailable");
      const data = await response.json();
      if (!Array.isArray(data.dy)) throw new Error("Invalid catalog");
      catalog = data.dy;
      editionDate = data.edition?.date;
    } catch {
      notice("精选库加载失败，仍可浏览已导入的视频。");
    }
    const imports = await DB.all("imports").catch(() => {
      importNote("无法读取个人视频库，请检查浏览器存储权限或关闭旧版标签页后刷新。", "error");
      return [];
    });
    if (busy) return;
    $("#demoFlag").title = (editionDate ? editionDate + " 更新，" : "") + "点击切换是否只看新增成片";
    showCatalog(imports);
  }
  $("#demo").onclick = loadDemo;
  function checkDate() {
    if (!busy && lastDate && lastDate !== period().end) {
      render();
      refreshHist();
    }
  }
  document.addEventListener("visibilitychange", checkDate);
  setInterval(checkDate, 60000);

  const RP_PF = ["抖音竖屏视频", "抖音原片比例"];
  const RP_LG = [
    ["中文", "中文"],
    ["英文", "英文"],
    ["与原帖一致", "与原帖一致的语言"],
  ];
  const RP_SPEC = {
    抖音竖屏视频: ["9:16", "时长 30～60 秒"],
  };
  const PPF = { douyin: "抖音" };
  const RP_ST = {
    idle: "未开始",
    run: "进行中",
    done: "完成",
    fail: "失败",
    skip: "已跳过",
  };
  const RP_ME = "（在这里写你的主题）";
  const RP_SND = [
    [
      "先问我",
      "拆解时把原片的声音逐段写出来（旁白、口播说了什么，有没有配乐和音效），先问我保留还是换掉，不要自己决定去掉",
    ],
    [
      "保留原声",
      "保留原片的声音（旁白、口播、配乐），成片直接用原片音轨，画面跟着原声的节奏走",
    ],
    [
      "保留台词，换成自己的声音",
      "把原片的旁白、口播逐句写出来，按同样的节奏和语气改成我的内容，重新配音；配乐换成同风格的",
    ],
    ["全部换掉", "原片的声音全部换成新的：新台词、新配音、同风格的新配乐"],
  ];
  const sleep = (ms) => new Promise((z) => setTimeout(z, ms));
  const rpOk = (x) => {
    try {
      const u = new URL(x.url);
      return (
        /^https?:$/.test(u.protocol) &&
        /(^|\.)(douyin|iesdouyin)\.com$/i.test(u.hostname)
      );
    } catch {
      return false;
    }
  };
  const IC_RP =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
  const rpBtn = (i, x) =>
    RP && rpOk(x)
      ? `<button class="mini soft rp-open" type="button" data-i="${i}">${IC_RP}复刻同款</button>`
      : "";
  const guessSrc = () => "抖音";
  const urlIn = (t) => {
    const m = String(t || "").match(
      /https?:\/\/[^\s，。！？、"'<>「」【】（）()]+/i,
    );
    return m ? m[0].replace(/[.,;:!?]+$/, "") : "";
  };
  const busyBtn = (b, t) => {
    b.disabled = true;
    b.innerHTML = `<span class="spin" aria-hidden="true"></span>${esc(t)}`;
  };
  const freeBtn = (b, t) => {
    b.disabled = false;
    b.textContent = t;
  };
  const opt = (el) => ({
    me: el.querySelector(".rpt").value.trim(),
    pf: el.querySelector(".rp-pf").value,
    lg: el.querySelector(".rp-lg").value,
    snd: el.querySelector(".rp-snd").value,
  });

  // 目标平台对应的比例、时长/页数、交付物
  function rpSpec(c, pf) {
    const p = c.post,
      img = p?.images?.[0],
      isImg = p?.kind === "images";
    if (pf !== "抖音原片比例") {
      const [r, l] = RP_SPEC[pf] || ["与原内容一致", "时长与原内容相近"];
      return {
        pfl: pf,
        ratio: r,
        len: l,
        deliver: "MP4 和可编辑工程",
      };
    }
    let ratio = "与原内容一致",
      q = c.vr || (img?.width && img?.height ? img.width / img.height : 0);
    if (q) {
      ratio = q < 0.7 ? "9:16" : q < 0.9 ? "3:4" : q < 1.15 ? "1:1" : "16:9";
    }
    return {
      pfl: `抖音`,
      ratio,
      len: isImg ? `${p.images.length} 页左右` : "时长与原视频相近",
      deliver: isImg ? "图片和可编辑工程" : "MP4 和可编辑工程",
    };
  }
  function rpText(c, el) {
    const { me, pf, lg, snd } = opt(el),
      s = rpSpec(c, pf),
      isImg = c.post?.kind === "images";
    const look = isImg
      ? "封面钩子、一共几页、每页放什么、版式和文字层级、配图风格"
      : "开头几秒的钩子、一共几个镜头（是不是一镜到底）、人物动作、画面文字、口播和音乐";
    return `参考内容：${c.url}\n用 popost 复刻做同款爆款，我的内容是：${me || RP_ME}\n第一步先拆解原${isImg ? "帖" : "片"}，不要直接生成：先用第一次刷到的观众视角说一遍，为什么会停下、看到哪里想继续；再拆${look}；分析产品何时出场、卖点如何验证、结尾如何引导咨询或下单，区分实见与推测；列出「这条独有的」和「可以照着用的」，再列「保留什么、换掉什么」给我确认。\n${isImg ? "" : "原片的声音：" + snd + "。\n"}${isImg ? "" : "画面里有写实真人脸的话，先提醒我选视频模型（Seedance 系列对写实人脸较难过审，MAGI-2、HappyWan 更容易通过），列出各自报价让我选。\n"}默认换掉：原人物、原文案、品牌${isImg ? "和原图" : ""}。\n目标平台：${s.pfl}，比例 ${s.ratio}，${s.len}，${isImg ? "图上文字" : "口播、字幕和画面文案"}用${lg}。\n确认方案并报价后再生成，交付 ${s.deliver}。`;
  }
  const setSt = (el, n, s) => {
    const t = el.querySelector(`.rp-st[data-n="${n}"]`);
    t.dataset.s = s;
    t.querySelector(".ss").textContent = RP_ST[s];
  };
  function rpSync(el) {
    const c = el._c,
      o = el.querySelector(".rpo");
    if (c.mode === "tpl") {
      o.value = rpText(c, el);
      return;
    }
    // AI 或手动改过的指令：只替换「我的内容是」这一句
    const me = el.querySelector(".rpt").value.trim() || RP_ME;
    o.value = o.value.replace(
      /^(用 popost 复刻.*?我的内容是：).*$/m,
      (_, a) => a + me,
    );
  }

  function rpMake(c) {
    const el = document.createElement("div");
    el.className = "rpp";
    el._c = Object.assign(c, { mode: "tpl" });
    const short = c.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 64);
    el.innerHTML = `<div class="rp-h"><b>复刻同款</b><span class="src"><span class="rp-srcl">${esc(c.src)}</span> · <a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(short)}</a></span><button class="mini ghost rp-fav hidden" type="button" aria-pressed="false">☆ 收藏</button><button class="mini ghost rp-x" type="button" aria-label="收起复刻面板">×</button></div>
    <div class="rp-steps">${["解析预览", "编辑指令"].map((t, i) => `<span class="rp-st" data-n="${i + 1}" data-s="idle"><span class="ix">${i + 1}</span>${t}<span class="ss">未开始</span></span>`).join('<i class="rp-arrow" aria-hidden="true"></i>')}</div>
    <div class="rp-b">
      <div class="rp-sec"><div class="rp-form"><textarea class="in rpt" aria-label="我的内容是" placeholder="填写产品、目标客户和希望观众采取的行动，例如让仓库主管来询价加厚周转箱"></textarea>
        <div class="cvr"><label>输出规格 <select class="in cvs rp-pf" aria-label="输出规格">${RP_PF.map((v) => `<option>${esc(v)}</option>`).join("")}</select></label>
        <label>语言 <select class="in cvs rp-lg" aria-label="语言">${RP_LG.map(([n, v]) => `<option value="${esc(v)}">${esc(n)}</option>`).join("")}</select></label>
        <label>原片声音 <select class="in cvs rp-snd" aria-label="原片声音怎么处理">${RP_SND.map(([n, v]) => `<option value="${esc(v)}">${esc(n)}</option>`).join("")}</select></label></div></div></div>
      <div class="rp-sec rp-s1"><div class="rp-sh"><h4><span class="ix">1</span>解析预览</h4><div class="acts"><button class="mini pri rp-parse" type="button">解析 · 约 6～10 算力</button><button class="mini ghost rp-skip" type="button">不解析，直接生成指令</button></div></div>
        <p class="rp-msg">用 popost 读出原帖的封面、视频、文案和数据；同一链接解析过不会再扣算力。</p><div class="rp-o1"></div></div>
      <div class="rp-sec rp-s3"><div class="rp-sh"><h4><span class="ix">2</span>编辑指令</h4><span class="rp-msg rp-mode">按通用模板生成，可以直接改</span><div class="acts"><button class="mini pri rp-cp" type="button">一键复制</button></div></div>
        <textarea class="in rpo" aria-label="复刻指令" spellcheck="false"></textarea>
        <p class="rp-tip">复制后粘贴到 Claude Code、Codex 等 Agent 里：Agent 会下载原视频、逐镜头拆解，和你确认方案、报价后再生成。还没装 popost 的话，先看上面的三步。</p></div>
    </div>`;
    rpSync(el);
    return el;
  }

  function openRp(b) {
    const w = b.closest(".vw,.lw"),
      i = b.dataset.i,
      id = `rpp-dy-${i}`,
      old = $("#" + id);
    $("#list")
      .querySelectorAll(".rpp")
      .forEach((p) => {
        if (p !== old) p.remove();
      });
    $("#list")
      .querySelectorAll(".vw.on,.lw.on")
      .forEach((x) => x.classList.remove("on"));
    if (old) {
      old.remove();
      return;
    }
    const x = sourceRows()[+i],
      el = rpMake({
        url: x.url,
        src: "抖音",
        x,
      });
    el.id = id;
    w.after(el);
    w.classList.add("on");
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    el.querySelector(".rpt").focus({ preventScroll: true });
  }
  function closeRp(el) {
    const w = el.previousElementSibling;
    if (w?.classList.contains("on")) w.classList.remove("on");
    el.remove();
  }
  function rpSkip(el) {
    if (el.querySelector('.rp-st[data-n="1"]').dataset.s !== "done")
      setSt(el, 1, "skip");
    const m = el.querySelector(".rp-s1 .rp-msg");
    m.className = "rp-msg";
    m.textContent = "已跳过解析：下面的指令按模板生成，复制就能用。";
    el.querySelector(".rp-s3").scrollIntoView({
      block: "nearest",
      behavior: "smooth",
    });
    el.querySelector(".rp-cp").focus({ preventScroll: true });
  }

  // popost 接口（经本站转发）
  const pkey = () => $("#pkey").value.trim();
  const ppApi = async (path, o = {}) => {
    const r = await fetch("/popost" + path, {
      ...o,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Popost-Key": pkey(),
      },
    });
    let j = null;
    try {
      j = await r.json();
    } catch {}
    return { status: r.status, j };
  };
  const PP_ERR = {
    LINK_UNSUPPORTED: "这个平台或链接类型暂时不支持",
    LINK_PARSE_FAILED:
      "原帖没解析出来：可能链接失效、需要登录或被平台限制，换一条试试",
    INVALID_REQUEST: "链接格式不对，检查是不是完整的帖子链接",
    UNAUTHORIZED: "popost Key 不对或已失效",
    INSUFFICIENT_CREDITS: "popost 算力不够了",
    RATE_LIMITED: "请求太频繁，稍等一会儿再试",
    NO_KEY: "请在接口设置中填写 popost Key",
  };
  function ppErr(status, j, task) {
    const e = task?.error ?? j?.error ?? null,
      code =
        (e && typeof e === "object"
          ? e.code
          : typeof e === "string"
            ? e
            : "") ||
        task?.errorCode ||
        "",
      msg =
        (e && typeof e === "object" ? e.message : "") ||
        task?.errorMessage ||
        "";
    const t =
      PP_ERR[code] ||
      (status === 401
        ? PP_ERR.UNAUTHORIZED
        : status === 402
          ? PP_ERR.INSUFFICIENT_CREDITS
          : status === 429
            ? PP_ERR.RATE_LIMITED
            : status >= 500
              ? "popost 暂时不可用，稍后再试"
              : msg ||
                (status ? "请求失败（HTTP " + status + "）" : "解析失败"));
    return code && !/^[A-Z_]+$/.test(t) ? `${t}（${code}）` : t;
  }

  const ST_L = [
    ["views", "播放"],
    ["likes", "赞"],
    ["saves", "收藏"],
    ["comments", "评论"],
    ["shares", "转发"],
  ];
  function rpPostHtml(p) {
    const im = p.images || [],
      cv = im[0],
      wide = cv && cv.width > cv.height * 1.1,
      text = String(p.text || "").trim(),
      title = String(p.title || "").trim();
    const au = p.author || {},
      prof = /^https:\/\//.test(au.profileUrl || "") ? au.profileUrl : "",
      date = (p.publishedAt || "").slice(0, 10);
    const st = ST_L.filter(([k]) => p.stats?.[k] != null)
      .map(([k, n]) => `<div><b>${fmt(p.stats[k])}</b><span>${n}</span></div>`)
      .join("");
    return `<div class="rp-post${wide ? " wide" : ""}">
    <div class="rp-media"><div class="rp-mv">${cv ? `<img src="${esc(cv.url)}" alt="原帖封面" referrerpolicy="no-referrer">` : '<p class="rp-mnote" style="color:#fff;padding:24px">没有封面</p>'}</div>
      ${
        im.length > 1
          ? `<div class="rp-thumbs">${im
              .slice(0, 12)
              .map(
                (x, i) =>
                  `<img src="${esc(x.url)}" alt="第 ${i + 1} 张" loading="lazy" referrerpolicy="no-referrer">`,
              )
              .join(
                "",
              )}</div><p class="rp-mnote">共 ${im.length} 张，点小图切换</p>`
          : ""
      }
      ${p.kind === "video" ? '<p class="rp-mnote rp-vn">正在取原视频…</p>' : ""}</div>
    <div class="rp-meta">
      <div class="rp-tags"><span class="tag blue">${esc(PPF[p.platform] || p.platform || "原帖")}</span><span class="tag">${p.kind === "video" ? "视频" : "图文"}</span>${date ? `<span class="tag">${esc(date)}</span>` : ""}</div>
      ${au.name || au.handle ? `<div class="rp-au">${prof ? `<a href="${esc(prof)}" target="_blank" rel="noopener">` : ""}<b>${esc(au.name || "")}</b> ${au.handle ? "@" + esc(String(au.handle).replace(/^@/, "")) : ""}${prof ? "</a>" : ""}</div>` : ""}
      ${title && title !== text.slice(0, title.length) ? `<p class="rp-tt">${esc(title)}</p>` : ""}
      ${text ? `<p class="rp-text">${esc(text)}</p>${text.length > 140 || text.split("\n").length > 5 ? '<button class="mini ghost rp-more" type="button">展开全文</button>' : ""}` : ""}
      ${
        p.tags?.length
          ? `<div class="rp-hash">${p.tags
              .slice(0, 10)
              .map((t) => "#" + esc(String(t).replace(/^#/, "")))
              .join(" ")}</div>`
          : ""
      }
      ${st ? `<div class="rp-stats">${st}</div>` : ""}
    </div></div>`;
  }

  async function rpParse(el) {
    const c = el._c;
    if (c.busy) return;
    const m = el.querySelector(".rp-s1 .rp-msg"),
      o = el.querySelector(".rp-o1"),
      b = el.querySelector(".rp-parse"),
      sk = el.querySelector(".rp-skip");
    if (!pkey()) {
      m.className = "rp-msg";
      m.innerHTML =
        '<span style="color:var(--red)">先在右上角填 popost API Key</span>，或者点「不解析，直接生成指令」。';
      $("#keys").showModal();
      $("#pkey").focus();
      return;
    }
    if (!confirm("使用 popost 解析原帖，预计消耗 6～10 算力，确认解析？"))
      return;
    c.busy = 1;
    busyBtn(b, "解析中…");
    setSt(el, 1, "run");
    o.innerHTML = '<div class="rp-prog"><i></i></div>';
    const bar = o.querySelector("i"),
      t0 = Date.now(),
      tick = () => {
        const s = Math.round((Date.now() - t0) / 1000);
        m.className = "rp-msg";
        m.textContent = `解析中 · 已等 ${s} 秒`;
        bar.style.width = Math.min(95, 8 + s / 1.6) + "%";
      };
    tick();
    let task = null,
      err = "";
    try {
      let r = await ppApi("/links/parse", {
        method: "POST",
        body: JSON.stringify({ url: c.url }),
      });
      task = r.j?.data?.task;
      if (!r.j?.success || !task) err = ppErr(r.status, r.j);
      while (
        !err &&
        /queued|running|pending|processing/i.test(task.status || "") &&
        Date.now() - t0 < 190000
      ) {
        await sleep(2000);
        tick();
        r = await ppApi("/links/parse?id=" + encodeURIComponent(task.id));
        if (r.j?.data?.task) task = r.j.data.task;
        else if (r.status >= 400 && r.status < 500 && r.status !== 429)
          err = ppErr(r.status, r.j);
      }
      if (!err && task.status !== "succeeded")
        err =
          task.status === "failed"
            ? ppErr(0, null, task)
            : "等了 3 分钟还没解析完，过一会儿再点一次（解析过的链接不会重复扣算力）";
    } catch (e) {
      err =
        location.protocol === "file:"
          ? "请通过网址打开，不要直接双击文件"
          : "网络出错：" + e.message;
    }
    c.busy = 0;
    if (err || !task?.post) {
      setSt(el, 1, "fail");
      o.innerHTML = `<div class="err-box">${esc(err || "没拿到原帖内容")}</div>`;
      m.textContent = "可以再试一次，或者点「不解析，直接生成指令」。";
      freeBtn(b, "重新解析");
      return;
    }
    const p = (c.post = task.post);
    c.src = PPF[p.platform] || c.src;
    el.querySelector(".rp-srcl").textContent = c.src;
    const ch = Number(task.chargedCredits) || 0;
    m.className = "rp-msg ok";
    m.textContent = ch
      ? `解析完成 · 本次扣 ${ch} 算力`
      : "解析完成 · 这条之前解析过，没有再扣算力";
    o.innerHTML = rpPostHtml(p);
    setSt(el, 1, "done");
    b.classList.add("hidden");
    sk.classList.add("hidden");
    rpSync(el);
    rpSave(el);
    rpVideo(el);
  }
  async function rpVideo(el) {
    const c = el._c,
      p = c.post,
      o = el.querySelector(".rp-o1");
    if (p.kind === "video" && p.id) {
      const vn = o.querySelector(".rp-vn");
      try {
        const v = await ppApi(
            `/inspirations/${encodeURIComponent(p.id)}/video`,
          ),
          u = v.j?.data?.url;
        if (/^https:\/\//.test(u || "")) {
          const mv = o.querySelector(".rp-mv"),
            poster = p.images?.[0]?.url || "";
          mv.innerHTML = `<video controls playsinline preload="metadata"${poster ? ` poster="${esc(poster)}"` : ""} src="${esc(u)}"></video>`;
          vn.textContent = "原视频链接 1 小时内有效，只在这里播放，不会保存";
          // 封面和视频比例可能不同（B 站常见横版封面 + 竖屏视频），以视频为准
          mv.querySelector("video").addEventListener(
            "loadedmetadata",
            (e) => {
              const v = e.target;
              if (!v.videoWidth || !v.videoHeight) return;
              c.vr = v.videoWidth / v.videoHeight;
              o.querySelector(".rp-post")?.classList.toggle("wide", c.vr > 1.1);
              if (c.mode === "tpl") rpSync(el);
            },
            { once: true },
          );
        } else vn.textContent = "拿不到原视频，只显示封面";
      } catch {
        vn.textContent = "拿不到原视频，只显示封面";
      }
    }
  }

  async function copyRp(b) {
    const el = b.closest(".rpp"),
      t = el.querySelector(".rpo").value;
    let ok = false;
    try {
      await navigator.clipboard.writeText(t);
      ok = true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = t;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;left:-9999px;top:0";
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand("copy");
      } catch {}
      ta.remove();
    }
    b.textContent = ok ? "已复制" : "复制失败，请手动选中";
    b.classList.toggle("ok", ok);
    if (ok) setSt(el, 2, "done");
    clearTimeout(b._t);
    b._t = setTimeout(() => {
      b.textContent = "一键复制";
      b.classList.remove("ok");
    }, 1500);
  }

  document.addEventListener("click", (e) => {
    const t = e.target,
      o = t.closest(".rp-open");
    if (o) {
      openRp(o);
      return;
    }
    const el = t.closest(".rpp");
    if (!el) return;
    if (t.closest(".rp-x")) closeRp(el);
    else if (t.closest(".rp-parse")) rpParse(el);
    else if (t.closest(".rp-skip")) rpSkip(el);
    else if (t.closest(".rp-fav")) rpFav(el);
    else if (t.closest(".rp-cp")) copyRp(t.closest(".rp-cp"));
    else if (t.closest(".rp-more")) {
      const x = el.querySelector(".rp-text"),
        b = t.closest(".rp-more");
      b.textContent = x.classList.toggle("open") ? "收起" : "展开全文";
    } else if (t.matches(".rp-thumbs img")) {
      const m = el.querySelector(".rp-mv img");
      if (m) m.src = t.src;
    }
  });
  document.addEventListener("input", (e) => {
    const el = e.target.closest(".rpp");
    if (!el) return;
    rpUpd(el);
    if (e.target.matches(".rpo")) {
      el._c.mode = "edited";
      el.querySelector(".rp-mode").textContent = "已手动修改";
      return;
    }
    if (e.target.matches(".rpt")) rpSync(el);
  });
  document.addEventListener("change", (e) => {
    const el = e.target.closest(".rpp");
    if (!el || !e.target.matches(".rp-pf,.rp-lg,.rp-snd")) return;
    rpUpd(el);
    if (el._c.mode === "tpl") rpSync(el);
    else
      el.querySelector(".rp-mode").textContent =
        "选项改了：你改过指令，请在指令里手动改对应那一行";
  });

  // 粘贴任意链接
  function rpAny(parse) {
    const raw = $("#rpUrl").value,
      u = urlIn(raw),
      out = $("#rpAnyOut");
    if (!rpOk({ url: u })) {
      out.innerHTML =
        '<div class="err-box">请粘贴有效的抖音视频链接或分享文案。</div>';
      $("#rpUrl").focus();
      return;
    }
    if (u !== raw.trim()) $("#rpUrl").value = u;
    const el = rpMake({ url: u, src: guessSrc(u), x: null });
    el.id = "rpp-any";
    out.innerHTML = "";
    out.append(el);
    if (parse) rpParse(el);
    else rpSkip(el);
  }
  $("#rpAnyF").addEventListener("submit", (e) => {
    e.preventDefault();
    rpAny(true);
  });
  $("#rpAnyQ").addEventListener("click", () => rpAny(false));
  document.addEventListener("click", async (e) => {
    const b = e.target.closest(".cp-cmd");
    if (!b) return;
    const t = b.previousElementSibling.textContent;
    try {
      await navigator.clipboard.writeText(t);
    } catch {
      window.prompt("复制下面的命令", t);
      return;
    }
    b.textContent = "已复制";
    setTimeout(() => (b.textContent = "复制"), 1500);
  });
  $("#rpSetup").open = localStorage.getItem("lr-setup") === "1";
  $("#rpSetup").addEventListener("toggle", () =>
    localStorage.setItem("lr-setup", $("#rpSetup").open ? "1" : "0"),
  );

  // popost 余额
  const TIER = { free: "免费版", pro: "Pro", plus: "Plus", team: "团队版" };
  $("#pbal").addEventListener("click", async () => {
    if (!pkey()) {
      $("#pkey").focus();
      return;
    }
    const v = $("#pbalv");
    v.textContent = "查询中…";
    try {
      const r = await ppApi("/me"),
        d = r.j?.data;
      v.innerHTML =
        r.j?.success && d
          ? `算力 <b>${esc(d.credits?.balance ?? "–")}</b>${d.plan?.tier ? ` · ${esc(TIER[d.plan.tier] || d.plan.tier)}` : ""}`
          : `<span style="color:var(--red)">${esc(ppErr(r.status, r.j))}</span>`;
    } catch {
      v.innerHTML = '<span style="color:var(--red)">查询失败</span>';
    }
  });

  // ---------- 余额 ----------
  $("#bal").addEventListener("click", async () => {
    if (!key()) {
      $("#key").focus();
      return;
    }
    $("#balv").textContent = "查询中…";
    try {
      const r = (await api("/api/balance")).j || {};
      const v = r.balance?.value ?? r.value;
      $("#balv").innerHTML =
        v != null
          ? `余额 <b>$${Number(v).toFixed(2)}</b>`
          : '<span style="color:var(--red)">查询失败，检查 Key</span>';
    } catch {
      $("#balv").textContent = "查询失败";
    }
  });

  // ---------- 结果标签 ----------
  function setTab(t) {
    const r = t === "R";
    $("#paneR").classList.toggle("hidden", !r);
    $("#desk").classList.toggle("active", !r);
    $("#remix").classList.toggle("active", r);
    $("#hero").classList.toggle("hidden", r);
    $("#out").classList.toggle("hidden", r);
  }
  let CUR_RUN = null,
    VIEW = "card",
    FAV = new Set();
  const DB = (() => {
    let o;
    const open = () =>
      o ||
      (o = new Promise((res, rej) => {
        const r = indexedDB.open("lr-history", 3);
        r.onupgradeneeded = () => {
          const d = r.result;
          ["runs", "favs", "rps", "imports"].forEach((n) => {
            if (!d.objectStoreNames.contains(n))
              d.createObjectStore(n, { keyPath: "id" });
          });
        };
        r.onblocked = () => rej(new Error("请关闭其他旧版视频库页面后刷新。"));
        r.onsuccess = () => {
          r.result.onversionchange = () => r.result.close();
          res(r.result);
        };
        r.onerror = () => rej(r.error);
      }));
    const tx = async (st, mode, fn) => {
      const d = await open();
      return new Promise((res, rej) => {
        const t = d.transaction(st, mode),
          q = fn(Array.isArray(st) ? t : t.objectStore(st));
        t.oncomplete = () => res(q?.result);
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error);
      });
    };
    return {
      saveImport: (r) => tx(["imports", "favs"], "readwrite", (t) => {
        t.objectStore("imports").put(r);
        t.objectStore("favs").put({
          id: r.id, video: r.video, ts: r.ts,
          t: r.video.headline || r.video.title, title: r.video.ch,
        });
      }),
      all: (st) => tx(st, "readonly", (s) => s.getAll()),
      get: (st, id) => tx(st, "readonly", (s) => s.get(id)),
      put: (st, v) => tx(st, "readwrite", (s) => s.put(v)),
      del: (st, id) => tx(st, "readwrite", (s) => s.delete(id)),
    };
  })();
  // Only send the video ID or the clean short link. Never forward the share text.
  const videoId = /^[0-9]{15,20}$/;
  const videoUrl = (id) => "https://www.douyin.com/video/" + id;
  function importTarget(text) {
    try {
      const u = new URL(urlIn(text));
      if (!rpOk({ url: u.href }) || u.username || u.password || u.port) return null;
      const short = u.hostname === "v.douyin.com" &&
        u.pathname.match(/^\/([a-zA-Z0-9_-]{2,100})\/?$/);
      if (short) return { short: "https://v.douyin.com/" + short[1] + "/" };
      const id = u.pathname.match(/^\/(?:share\/)?video\/(\d+)\/?$/)?.[1] ||
        u.searchParams.get("modal_id");
      return videoId.test(id) ? { id } : null;
    } catch {
      return null;
    }
  }

  function singlePost(output) {
    let node = output;
    // The result can be the work itself or wrapped by the endpoint.
    for (let i = 0; node && i < 6; i++) {
      if (Array.isArray(node)) node = node.length === 1 ? node[0] : null;
      if (node?.aweme_id) return node;
      node = node?.aweme_detail ?? node?.aweme_details ?? node?.aweme_list ??
        node?.aweme_info ?? node?.data ?? node?.result;
    }
    return null;
  }

  function importedVideo(output, expected) {
    const v = singlePost(output);
    if (!v || !videoId.test(v.aweme_id) || typeof v.aweme_id !== "string" ||
        (expected && v.aweme_id !== expected))
      throw new Error("未取得对应的抖音作品，请检查原帖是否公开。");
    if (v.images?.length || v.image_post_info || !v.video)
      throw new Error("只支持抖音视频，图文作品无法入库。");
    const date = dayOf(Number(v.create_time) * 1000);
    if (!date || !v.create_time) throw new Error("作品缺少发布日期，无法入库。");
    const caption = String(v.desc || "").trim();
    const st = v.statistics || {};
    const count = (n) => n != null && Number.isFinite(+n) && +n >= 0 ? +n : null;
    const ms = count(v.video.duration || v.duration);
    const cover = [v.video.cover, v.video.origin_cover]
      .flatMap(c => c?.url_list || [])
      .find(u => /^https:\/\//i.test(u) && !/\.heic/i.test(u));
    return {
      id: v.aweme_id, url: videoUrl(v.aweme_id), platform: "dy", date,
      title: caption || "抖音视频 · " + v.aweme_id,
      headline: (caption.split("\n")[0].replace(/#\S+/g, "").trim() ||
        caption || "抖音视频 · " + v.aweme_id).slice(0, 80),
      ch: String(v.author?.nickname || "抖音用户"),
      ...classify(caption), aiMention: aiPattern.test(caption),
      views: st.play_count > 0 ? count(st.play_count) : null,
      likes: count(st.digg_count), shares: count(st.share_count),
      comments: count(st.comment_count), collects: count(st.collect_count),
      dur: ms ? Math.round(ms / 1000) : null, thumb: cover || "",
      measured: period().end,
    };
  }

  const importNote = (message, state = "") => {
    $("#importNote").textContent = message;
    $("#importNote").dataset.state = state;
  };
  async function resolveImport(target) {
    const endpoint = "/api/v1/douyin/app/v3/fetch_one_video" +
      (target.short ? "_by_share_url" : "");
    const provider = "douyin";
    const queryParams = target.short ? { share_url: target.short } : { aweme_id: target.id };
    importNote("正在查询 Monid 本次报价…");
    const { status, j } = await api("/api/inspect", {
      method: "POST", body: JSON.stringify({ provider, endpoint }),
    });
    if (status === 401 || status === 403)
      throw new Error("Monid 密钥或权限无效，请检查接口设置。");
    const price = j?.price, amount = price?.amount?.value;
    if (status !== 200 || j?.endpoint !== endpoint || price?.type !== "PER_CALL" ||
        price.amount?.currency !== "USD" || !Number.isFinite(amount) || amount < 0)
      throw new Error("未取得可用的 Monid 单次报价，未发起付费解析。");
    if (amount && !confirm(
      "通过 Monid 解析 1 条抖音视频，预计费用 $" + amount + "。\n" +
      (target.short || videoUrl(target.id)) +
      "\n确认后自动收藏并加入视频库。超期或非视频作品无法入库，解析仍可能计费。"
    )) {
      importNote("已取消，未发起付费解析。");
      return null;
    }
    importNote("正在解析视频，请勿重复提交…");
    const r = await runMonid(provider, endpoint, { queryParams }, amount);
    if (!r.ok) throw new Error(zh(r.error) + "，未入库。");
    return importedVideo(r.output, target.id);
  }

  let importing = false, initialLoad;
  async function saveLink() {
    if (busy || importing) return;
    const input = $("#shareLink");
    const target = importTarget(input.value);
    if (!target || (input.value.match(/https?:\/\//gi) || []).length !== 1) {
      importNote("请粘贴一条抖音视频链接或含链接的分享文案。", "error");
      return;
    }
    input.value = target.short || videoUrl(target.id);
    importing = true;
    input.readOnly = true;
    $("#go").disabled = true;
    busyBtn($("#saveLink"), "处理中");
    let pending;
    try {
      await initialLoad;
      const imports = await DB.all("imports");
      const known = imports.find(x => target.id ? x.video.id === target.id :
        x.aliases.includes(target.short));
      const id = target.id || known?.video.id;
      const local = id && [known?.video, ...catalog, ...D.dy].find(x => x?.url === videoUrl(id));
      let video = local;
      if (!video) {
        if (!key()) {
          openKey();
          $("#balv").textContent = "请填写 Monid Key，关闭后点击「收藏并入库」。";
          importNote("链接已保留，设置 Monid 密钥后点击「收藏并入库」。");
          return;
        }
        video = await resolveImport(target);
        if (!video) return;
      }
      if (!recent([video]).length)
        throw new Error("作品不在近 6 个月内，未加入收藏或视频库。");
      const match = imports.find(x => x.id === video.url);
      video = catalog.find(x => x.url === video.url) || match?.video || video;
      const aliases = [...new Set([...(match?.aliases || []), target.short].filter(Boolean))];
      // Preserve insertion order even when imports share the same clock tick.
      const now = Date.now();
      const ts = imports.reduce((next, entry) =>
        entry.ts >= now && entry.ts < now + 60000 ? Math.max(next, entry.ts + 1) : next, now);
      const record = { id: video.url, ts, aliases,
        video: { ...video, id: video.url.split("/").pop(), imported: true } };
      delete record.video.source;
      pending = record;
      await DB.saveImport(record);
      pending = null;
      input.value = "";
      showCatalog([record, ...imports.filter(x => x.id !== record.id)]);
      await refreshHist();
      importNote((local ? "已收藏并置顶，未重复调用接口" : "已收藏并加入视频库") +
        " · " + (video.headline || video.title).slice(0, 32), "ok");
    } catch (e) {
      importNote(pending || e instanceof DOMException
        ? "浏览器未能保存作品，请检查存储空间和权限。"
        : e instanceof TypeError ? "网络连接异常，请先查看 Monid 调用记录再重试。"
        : e.message || "导入失败，请稍后重试。", "error");
    } finally {
      importing = false;
      input.readOnly = false;
      $("#go").disabled = busy;
      freeBtn($("#saveLink"), "收藏并入库");
    }
  }
  $("#linkImport").onsubmit = (e) => {
    e.preventDefault();
    saveLink();
  };
  $("#shareLink").addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text/plain");
    if (!text || importing || busy) return;
    e.preventDefault();
    $("#shareLink").value = text;
    saveLink();
  });

  const when = (t) => {
    const d = new Date(t),
      n = new Date(),
      hm = d.toTimeString().slice(0, 5),
      day = 86400000,
      z = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(),
      g = (z(n) - z(d)) / day;
    return g === 0
      ? "今天 " + hm
      : g === 1
        ? "昨天 " + hm
        : `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, "0")} ${hm}`;
  };
  const runTitle = () => "抖音采集 · " + list($("#kw").value).join("、");
  const formNow = () => {
    const o = {};
    F.forEach((id) => (o[id] = $("#" + id).value));
    o.uniqueDy = $("#uniqueDy").checked;
    return o;
  };
  async function saveRun() {
    CUR_RUN = {
      id: Date.now(),
      ts: Date.now(),
      title: runTitle(),
      form: formNow(),
      D,
      topics: [],
      covers: {},
    };
    try {
      await DB.put("runs", CUR_RUN);
      navigator.storage?.persist?.();
      refreshHist();
    } catch (e) {
      CUR_RUN = null;
      console.warn("历史记录没存上", e);
    }
  }
  async function refreshHist() {
    let runs = [],
      favs = [],
      rps = [];
    try {
      [runs, favs, rps] = await Promise.all([
        DB.all("runs"),
        DB.all("favs"),
        DB.all("rps"),
      ]);
    } catch {
      $("#hList").innerHTML =
        '<p class="h-empty">这个浏览器不支持本地存储（可能是无痕模式），历史记录用不了。</p>';
      return;
    }

    runs = runs.filter((r) => recent(r.D?.dy).length);
    favs = favs.filter((f) => recent([f.video]).length);
    rps = rps.filter(
      (r) =>
        rpOk(r) &&
        (!r.post?.publishedAt ||
          recent([
            { url: r.url, date: String(r.post.publishedAt).slice(0, 10) },
          ]).length),
    );
    runs.sort((a, b) => b.ts - a.ts);
    favs.sort((a, b) => b.ts - a.ts);
    FAV = new Set(favs.map((f) => f.id));
    $("#histN").textContent = runs.length + rps.length || "";
    rpList(rps);
    $("#hnS").textContent = runs.length || "";
    if (!HT_PICK) {
      HT_PICK = 1;
      if (!runs.length && rps.length) hTab("R");
    }
    syncFavButtons();
    const n = (r) => recent(r.D.dy).length,
      c = (r) => (r.D?.runs || []).reduce((a, x) => a + (x.cost || 0), 0);
    $("#hList").innerHTML = runs.length
      ? runs
          .map(
            (
              r,
            ) => `<div class="h-it${CUR_RUN?.id === r.id ? " on" : ""}"><div class="m"><b>${esc(r.title)}</b>${CUR_RUN?.id === r.id ? ' <span class="tag blue">当前</span>' : ""}
    <div class="s">${when(r.ts)} · ${n(r)} 条抖音视频 · 花费 $${c(r).toFixed(5)}</div></div>
    <button class="mini h-open" type="button" data-id="${r.id}"${CUR_RUN?.id === r.id ? " disabled" : ""}>${CUR_RUN?.id === r.id ? "已打开" : "打开"}</button><button class="mini ghost x h-del" type="button" data-id="${r.id}" aria-label="删除这条记录">×</button></div>`,
          )
          .join("")
      : '<p class="h-empty">还没有记录。每次采集完会自动存一条，下次打开还在。</p>';
    $("#favN").textContent = favs.length
      ? `跨所有记录 · ${favs.length} 条`
      : "";
    $("#favCp").classList.toggle("hidden", !favs.length);
    $("#favList").innerHTML = favs.length
      ? favs
          .map(
            (f) =>
              `<div class="fv"><i>★</i><b><a href="${esc(f.video.url)}" target="_blank" rel="noopener noreferrer">${esc(f.t)}</a></b><span>${esc(f.title)} · ${esc(f.video.date)}</span><button class="mini ghost fv-del" type="button" data-id="${esc(f.id)}">取消</button></div>`,
          )
          .join("")
      : '<p class="h-empty">点击视频右上角的星标，即可收藏近 6 个月的作品。</p>';
  }
  function syncFavButtons() {
    document.querySelectorAll(".video-fav").forEach((b) => {
      const on = FAV.has(b.dataset.id);
      b.setAttribute("aria-pressed", on);
      b.setAttribute("aria-label", on ? "取消收藏" : "收藏视频");
      b.textContent = on ? "★" : "☆";
    });
  }
  $("#list").addEventListener("click", async (e) => {
    const b = e.target.closest(".video-fav");
    if (!b) return;
    const id = b.dataset.id,
      video = sourceRows().find((v) => v.url === id);
    if (!video) return;
    b.disabled = true;
    try {
      if (FAV.has(id)) await DB.del("favs", id);
      else
        await DB.put("favs", {
          id,
          video,
          t: video.headline || video.title,
          title: video.ch,
          ts: Date.now(),
        });
      await refreshHist();
    } catch {
      notice("收藏失败，请检查浏览器存储权限");
    }
    b.disabled = false;
  });
  async function openRun(id) {
    const r = await DB.get("runs", id);
    if (!r) return;
    closePops();
    D = {
      dy: recent(r.D.dy),
      runs: r.D.runs.filter((x) => x.endpoint?.includes("/douyin/")),
    };
    CUR_RUN = r;
    DEMO = false;
    $("#kw").value = r.form?.dy || r.form?.kw || "";
    $("#uniqueDy").checked = r.form?.uniqueDy !== false;
    persist();
    $("#outTitle").textContent = runTitle();
    $("#prog").classList.add("hidden");
    $("#logBox").open = false;
    $("#log").innerHTML = (D.runs || [])
      .map(
        (x) =>
          `<div><span class="s ${x.ok ? "ok" : "err"}">${x.ok ? "✓" : "✗"}</span><span>${esc(x.label)}</span><span class="c">${x.ok ? "$" + (x.cost || 0).toFixed(5) : esc(zh(x.err).slice(0, 60))}</span></div>`,
      )
      .join("");
    setTab("M");
    resetFilters();
    refreshHist();
    $("#out").scrollIntoView({ block: "start" });
  }
  $("#histPop").addEventListener("click", async (e) => {
    const o = e.target.closest(".h-open"),
      d = e.target.closest(".h-del"),
      f = e.target.closest(".fv-del");
    if (o && !busy && !importing) openRun(+o.dataset.id);
    if (d && confirm("删除这条记录？删除后找不回来。")) {
      await DB.del("runs", +d.dataset.id);
      if (CUR_RUN?.id === +d.dataset.id) CUR_RUN = null;
      refreshHist();
    }
    if (f) {
      await DB.del("favs", f.dataset.id);
      FAV.delete(f.dataset.id);
      refreshHist();
      syncFavButtons();
    }
  });
  $("#favCp").addEventListener("click", async () => {
    const fs = (await DB.all("favs"))
      .filter((f) => recent([f.video]).length)
      .sort((a, b) => b.ts - a.ts);
    const md = fs
      .map((x) => `[${x.t}](${x.video.url}) · ${x.title} · ${x.video.date}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(md);
      $("#favCp").textContent = "已复制";
    } catch {
      window.prompt("复制下面的内容", md);
    }
    setTimeout(() => ($("#favCp").textContent = "全部复制为 Markdown"), 1500);
  });
  const CV = Object.fromEntries(
    ["16:9", "9:16", "3:4", "4:3", "1:1", "2.35:1", "5:2"].map((k) => [
      k,
      true,
    ]),
  );
  // 备份：图片转成文本存进 JSON
  const b2d = (b) =>
    new Promise((r) => {
      const f = new FileReader();
      f.onload = () => r(f.result);
      f.readAsDataURL(b);
    });
  $("#hExp").addEventListener("click", async () => {
    const runs = await DB.all("runs"),
      favs = await DB.all("favs"),
      imports = await DB.all("imports"),
      rps = await DB.all("rps");
    for (const r of runs) {
      for (const item of r.D?.runs || []) {
        if (item.endpoint?.includes("/douyin/")) item.provider = "douyin";
      }
    }
    for (const f of favs) if (f.video?.platform === "dy") delete f.video.source;
    for (const r of runs)
      for (const a of Object.values(r.covers || {}))
        for (const c of a) if (c.b instanceof Blob) c.b = await b2d(c.b);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [JSON.stringify({ app: "topic-radar", v: 3, runs, favs, rps, imports })],
        { type: "application/json" },
      ),
    );
    a.download = `抖音历史备份-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  });
  $("#hImp").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!["topic-radar", "viral-topic-distill"].includes(j.app)) throw 0;
      if (!confirm("将合并备份，相同编号的本地记录会被覆盖。确认导入？"))
        return;
      for (const r of j.runs || []) {
        if (
          !Number.isSafeInteger(r.id) ||
          !Array.isArray(r.topics) ||
          !Array.isArray(r.D?.runs) ||
          !r.D.runs.every((x) => Number.isFinite(x.cost)) ||
          !r.D ||
          !Array.isArray(r.D.dy)
        )
          throw 0;
        for (const [i, a] of Object.entries(r.covers || {})) {
          if (
            !/^\d+$/.test(i) ||
            !a.every(
              (c) =>
                Object.hasOwn(CV, c.r) &&
                /^data:image\/(png|jpeg|webp);base64,/.test(c.b),
            )
          )
            throw 0;
        }
      }
      for (const x of j.imports || []) {
        const v = x.video;
        if (!v?.imported || v.platform !== "dy" || !videoId.test(v.id) ||
            x.id !== videoUrl(v.id) || x.id !== v.url || !Number.isFinite(x.ts) ||
            !Array.isArray(x.aliases) || !x.aliases.every(a => a && importTarget(a)?.short === a) ||
            typeof v.title !== "string" || typeof v.ch !== "string" ||
            typeof v.category !== "string" || typeof v.kind !== "string")
          throw 0;
      }
      for (const x of j.rps || [])
        if (!/^https?:\/\//.test(x.url) || !x.post || typeof x.id !== "string")
          throw 0;
      for (const r of j.runs || []) {
        for (const a of Object.values(r.covers || {}))
          for (const c of a)
            if (typeof c.b === "string") c.b = await (await fetch(c.b)).blob();
        await DB.put("runs", r);
      }
      for (const x of j.favs || []) await DB.put("favs", x);
      for (const x of j.imports || []) await DB.put("imports", x);
      if (j.imports?.length && DEMO) showCatalog(await DB.all("imports"));
      for (const x of j.rps || []) if (x?.id) await DB.put("rps", x);
      $("#hNote").textContent =
        `导入了 ${(j.runs || []).length} 条采集记录、${(j.rps || []).length} 条复刻记录、${(j.favs || []).length} 条收藏、${(j.imports || []).length} 条个人视频。`;
    } catch {
      $("#hNote").textContent = "导入失败：不是这个工具导出的备份文件。";
    }
    refreshHist();
  });
  // ---------- 复刻记录：每次解析成功存一条，按链接去重 ----------
  let HT = "S",
    HR_FO = false,
    HT_PICK = 0;
  async function rpSave(el) {
    const c = el._c;
    if (!c.post) return;
    try {
      const old = await DB.get("rps", c.url);
      const r = {
        id: c.url,
        url: c.url,
        src: c.src,
        post: c.post,
        ts: Date.now(),
        ...opt(el),
        fav: !!old?.fav,
      };
      await DB.put("rps", r);
      c.saved = 1;
      rpFavUi(el, r.fav);
      refreshHist();
    } catch (e) {
      console.warn("复刻记录没存上", e);
    }
  }
  function rpFavUi(el, on) {
    const b = el.querySelector(".rp-fav");
    if (!b) return;
    b.classList.remove("hidden");
    b.classList.toggle("on", on);
    b.textContent = on ? "★ 已收藏" : "☆ 收藏";
    b.setAttribute("aria-pressed", on);
  }
  async function rpFav(el) {
    const c = el._c;
    if (!c.saved) return;
    try {
      const r = await DB.get("rps", c.url);
      if (!r) return;
      r.fav = !r.fav;
      await DB.put("rps", r);
      rpFavUi(el, r.fav);
      refreshHist();
    } catch {}
  }
  function rpUpd(el) {
    const c = el._c;
    if (!c.saved) return;
    clearTimeout(c._u);
    c._u = setTimeout(async () => {
      try {
        const r = await DB.get("rps", c.url);
        if (r) {
          Object.assign(r, opt(el));
          await DB.put("rps", r);
        }
      } catch {}
    }, 600);
  }
  const rpTitle = (p) => {
    const t =
      String(p?.title || "").trim() ||
      String(p?.text || "")
        .trim()
        .split("\n")[0];
    return t.slice(0, 60) || "（没有标题）";
  };
  function rpList(rps) {
    rps.sort((a, b) => b.ts - a.ts);
    const fc = rps.filter((r) => r.fav).length,
      ls =
        HR_FO || $("#histPop").classList.contains("onlyFav")
          ? rps.filter((r) => r.fav)
          : rps;
    $("#hnR").textContent = rps.length || "";
    $("#hrFo").textContent = `★ 只看收藏${fc ? " " + fc : ""}`;
    $("#hRp").innerHTML = ls.length
      ? ls
          .map((r) => {
            const p = r.post || {},
              cv = p.images?.[0]?.url || "",
              id = esc(r.id);
            return `<div class="h-it">${/^https:\/\//.test(cv) ? `<img class="hr-th" src="${esc(cv)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.outerHTML='<span class=&quot;hr-th ph&quot;>无图</span>'">` : '<span class="hr-th ph">无图</span>'}
    <div class="m"><b>${esc(rpTitle(p))}</b><div class="s">${esc(PPF[p.platform] || r.src || "")} · ${p.kind === "video" ? "视频" : "图文"} · ${when(r.ts)}${p.author?.name ? " · " + esc(p.author.name) : ""}</div></div>
    <button class="mini ghost st hr-fav${r.fav ? " on" : ""}" type="button" data-id="${id}" aria-label="${r.fav ? "取消收藏" : "收藏"}" aria-pressed="${!!r.fav}">${r.fav ? "★" : "☆"}</button><button class="mini hr-open" type="button" data-id="${id}">打开</button><button class="mini ghost x hr-del" type="button" data-id="${id}" aria-label="删除这条复刻记录">×</button></div>`;
          })
          .join("")
      : `<p class="h-empty">${HR_FO || $("#histPop").classList.contains("onlyFav") ? "还没有收藏的复刻。打开一条记录，点右上角「☆ 收藏」。" : "还没有复刻记录。解析成功的爆款会自动存在这里，下次打开还在。"}</p>`;
  }
  function hTab(t) {
    HT = t;
    document.querySelectorAll(".h-tabs [data-h]").forEach((b) => {
      const on = b.dataset.h === t;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on);
    });
    $("#hList").classList.toggle("hidden", t !== "S");
    $("#hFav").classList.toggle("hidden", t !== "S");
    $("#hRp").classList.toggle("hidden", t !== "R");
    $("#hrFo").classList.toggle("hidden", t !== "R");
  }
  async function openRpRec(id) {
    const r = await DB.get("rps", id);
    if (!r) return;
    closePops();

    $("#rpUrl").value = r.url;
    setTab("R");
    const el = rpMake({ url: r.url, src: r.src || guessSrc(r.url), x: null });
    el.id = "rpp-any";
    el._c.post = r.post;
    el._c.saved = 1;
    el.querySelector(".rpt").value = r.me || "";
    [
      [".rp-pf", r.pf],
      [".rp-lg", r.lg],
      [".rp-snd", r.snd],
    ].forEach(([q, v]) => {
      const s = el.querySelector(q);
      if (v != null && [...s.options].some((o) => o.value === v)) s.value = v;
    });
    const out = $("#rpAnyOut");
    out.innerHTML = "";
    out.append(el);
    el.querySelector(".rp-o1").innerHTML = rpPostHtml(r.post);
    setSt(el, 1, "done");
    el.querySelector(".rp-parse").classList.add("hidden");
    el.querySelector(".rp-skip").classList.add("hidden");
    const m = el.querySelector(".rp-s1 .rp-msg");
    m.className = "rp-msg ok";
    m.textContent = `从历史记录打开 · ${when(r.ts)} 解析的，没有再扣算力`;
    rpSync(el);
    rpFavUi(el, !!r.fav);
    el.scrollIntoView({ block: "start" });
    if (r.post?.kind === "video") {
      if (pkey()) rpVideo(el);
      else {
        const vn = el.querySelector(".rp-vn");
        if (vn) vn.textContent = "填上 popost Key 后重新打开，可以播放原视频";
      }
    }
  }
  $("#histPop").addEventListener("click", async (e) => {
    const t = e.target;
    const tb = t.closest(".h-tabs [data-h]");
    if (tb) {
      hTab(tb.dataset.h);
      return;
    }
    if (t.closest("#hrFo")) {
      HR_FO = !HR_FO;
      $("#hrFo").classList.toggle("on", HR_FO);
      $("#hrFo").setAttribute("aria-pressed", HR_FO);
      refreshHist();
      return;
    }
    const o = t.closest(".hr-open"),
      d = t.closest(".hr-del"),
      f = t.closest(".hr-fav");
    if (o) openRpRec(o.dataset.id);
    if (d && confirm("删除这条复刻记录？删除后找不回来。")) {
      await DB.del("rps", d.dataset.id);
      const el = $("#rpp-any");
      if (el?._c.url === d.dataset.id) {
        el._c.saved = 0;
        el.querySelector(".rp-fav")?.classList.add("hidden");
      }
      refreshHist();
    }
    if (f) {
      try {
        const r = await DB.get("rps", f.dataset.id);
        if (r) {
          r.fav = !r.fav;
          await DB.put("rps", r);
          const el = $("#rpp-any");
          if (el?._c.url === r.id) rpFavUi(el, r.fav);
        }
      } catch {}
      refreshHist();
    }
  });

  if (
    matchMedia("(any-hover:hover) and (prefers-reduced-motion:no-preference)")
      .matches
  ) {
    document.addEventListener("pointermove", (e) => {
      const current = e.target.closest(".bento-card,.home-terminal");
      const previous = $("[data-pointer-over]");
      if (previous !== current) previous?.removeAttribute("data-pointer-over");
      if (!current) return;
      current.dataset.pointerOver = "";
      const rect = current.getBoundingClientRect();
      current.style.setProperty("--card-light-x", e.clientX - rect.left + "px");
      current.style.setProperty("--card-light-y", e.clientY - rect.top + "px");
    });
    const title = $("h1");
    for (const t of [title.firstChild, $("h1 em").firstChild]) {
      t.replaceWith(
        ...[...t.textContent].map((c, i) => {
          const el = document.createElement("span");
          el.className = "home-type-letter";
          el.style.setProperty(
            "--type-index",
            i + (t === title.firstChild ? 0 : 10),
          );
          el.textContent = c;
          return el;
        }),
      );
    }
    title.dataset.typeActive = "";
  }
  plan();
  keyUi();
  refreshHist();
  initialLoad = loadDemo();
}
