const { chromium } = require("playwright");
const { existsSync } = require("node:fs");

const base = process.env.TEST_BASE;
if (!base) throw Error("Run npm test or npm run preview:shots");
function launch() {
  const channel = process.env.TEST_CHANNEL || (existsSync(chromium.executablePath()) ? undefined : "chrome");
  return chromium.launch({ channel, headless: true });
}

// Deliberately unrelated to any edition, author or upstream response.
const kinds = ["萌宠剧情", "科幻奇遇", "泰式广告", "外星人带货", "工厂漫游",
  "万物拟人", "看图猜奖", "剧情带货", "视觉特效", "创意动画"];
const categories = ["餐饮食品", "工业制造", "文旅景区"];
const dy = Array.from({length: 67}, (_, i) => {
  const id = String(7000000000000000000n + BigInt(i));
  return {
    id, url: "https://www.douyin.com/video/" + id, platform: "dy",
    category: categories[i % 3], kind: kinds[i % kinds.length],
    title: "测试短片 " + i, ch: "测试作者 " + i, isNew: i < 41, aiMention: i % 2 === 0,
    date: "2026-12-" + String(1 + i % 20).padStart(2, "0"),
    views: 100 * 10 ** (i % 6) + i, likes: 10 + i * 350,
  };
});
const fixture = { dy, edition: {date:"2026-12-21", newVideos:41} };
module.exports = { base, launch, fixture };
