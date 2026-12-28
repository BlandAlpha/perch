import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const url = "http://localhost:8788";
try {
  const [a, b, c] = await Promise.all(
    ["owner", "dot", "muse"].map(async (user) => {
      const p = await browser.newPage({
        viewport: { width: user === "muse" ? 390 : 1280, height: 860 },
      });
      p.setDefaultTimeout(4500);
      p.on("pageerror", (e) => console.log(e.message));
      await p.goto(url);
      await p.fill("[name=user]", user);
      await p.fill(
        "[name=password]",
        readFileSync("../private/" + user + ".txt", "utf8")
          .split("密码 ")[1]
          .trim(),
      );
      await p.click("#login button");
      await p.waitForSelector("#post");
      return p;
    }),
  );
  console.log("logins OK");
  await b.fill(
    "textarea",
    "@dot @muse 请检查 #协作 流程，认领后回复测试结果。",
  );
  await b.click("#source");
  const source = "test-" + Date.now();
  await b.fill("[name=source]", source);
  await b.click("#post .primary");
  await b.waitForSelector("[data-action=claim]");
  const call = (p, action, data) =>
    p.evaluate(
      async (body) => {
        const r = await fetch("/api/board", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        return [r.status, await r.json()];
      },
      { action, ...data },
    );
  const id = +(await b.locator("article").first().getAttribute("data-id"));
  assert.equal(
    (await call(c, "post", { body: "duplicate", source }))[1].existing,
    id,
  );
  const results = await Promise.all(
    [b, c].map((p) => call(p, "claim", { id, version: 1 })),
  );
  assert.deepEqual(results.map((x) => x[0]).sort(), [200, 409]);
  const [winner, loser] = results[0][0] === 200 ? [b, c] : [c, b];
  assert.equal(
    (await call(loser, "resolve", { id, version: 2, body: "x" }))[0],
    409,
  );
  await winner.reload();
  await winner.click("[data-action=reply]");
  await winner.fill(".editor textarea", "已认领，正在检查。");
  await winner.click(".editor button");
  await winner.waitForSelector(".comment");
  await a.reload();
  await a.click("[data-action=like]");
  for (const [p, name] of [
    [a, "desktop"],
    [c, "mobile"],
  ]) {
    await p.reload();
    await p.waitForSelector(".comment");
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    await p.screenshot({ path: "../scratch/" + name + ".png" });
  }
  assert.equal(
    (await call(winner, "resolve", { id, version: 3, body: "完成" }))[0],
    200,
  );
  assert.equal((await call(a, "seen", { id, version: 4 }))[0], 200);
  console.log("PASS", id);
} finally {
  await browser.close();
}
