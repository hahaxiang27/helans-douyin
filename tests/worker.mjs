import worker from "../worker.js";
import assert from "node:assert/strict";
const local = "https://example.org";
const request = (path, headers = {}, data) =>
  worker.fetch(
    new Request(local + path, {
      headers,
      method: data ? "POST" : "GET",
      body: data ? JSON.stringify(data) : undefined,
    }),
    {},
  );
let calls = [];
globalThis.fetch = async (url, init) => {
  if (url.endsWith("/v1/run"))
    assert.equal(JSON.parse(init.body).provider, "tikhub");
  calls.push([url, init?.headers?.authorization]);
  return new Response("{}");
};
const monid = { "x-monid-key": "test" },
  pop = { "x-popost-key": "mock" };
assert.equal((await request("/api/start")).status, 400);
assert.equal(
  (await request("/popost/me", { ...pop, origin: "https://example.net" }))
    .status,
  403,
);
assert.equal(
  (await request("/api/file?u=https://example.net/file", monid)).status,
  403,
);
assert.equal(
  (
    await request("/api/start", monid, {
      provider: "sft",
      endpoint: "/free/youtube/search",
    })
  ).status,
  400,
);
assert.equal(
  (
    await request("/popost/links/parse", pop, {
      url: "https://douyin.com.example.org/abc",
    })
  ).status,
  400,
);
assert.equal(calls.length, 0);
await request("/api/start", monid, {
  provider: "douyin",
  endpoint: "/api/v1/douyin/search/fetch_general_search_v2",
});
await request("/api/runs/run123", monid);
await request("/api/balance", monid);
await request("/popost/links/parse", pop, {
  url: "https://v.douyin.com/video",
});
await request("/popost/links/parse?id=mockid", pop);
await request("/popost/me", pop);
assert.deepEqual(calls, [
  ["https://api.monid.ai/v1/run", "Bearer test"],
  ["https://api.monid.ai/v1/runs/run123", "Bearer test"],
  ["https://api.monid.ai/v1/wallet/balance", "Bearer test"],
  ["https://popost.ai/api/open/v1/links/parse", "Bearer mock"],
  ["https://popost.ai/api/open/v1/links/parse?id=mockid", "Bearer mock"],
  ["https://popost.ai/api/open/v1/me", "Bearer mock"],
]);
console.log("Worker mock tests passed");
const single = {provider:"douyin", endpoint:"/api/v1/douyin/app/v3/fetch_one_video"};
const byShare = {...single, endpoint:single.endpoint + "_by_share_url"};
const params = (share_url) => ({...byShare, input:{queryParams:{share_url}}, maxCost:0.001});
assert.equal((await request("/api/start", monid, params("https://example.org/x"))).status,400);
assert.equal((await request("/api/start", monid, single)).status,400);
assert.equal((await request("/api/inspect", monid, byShare)).status,200);
assert.deepEqual(calls.at(-1),["https://api.monid.ai/v1/inspect","Bearer test"]);
for(const body of [
  params("https://v.douyin.com/Ex_1-2/"),
  {...single,input:{queryParams:{aweme_id:"7717951345222880512"}},maxCost:0.001},
]) {
  assert.equal((await request("/api/start",monid,body)).status,200);
  assert.deepEqual(calls.at(-1),["https://api.monid.ai/v1/run","Bearer test"]);
}
