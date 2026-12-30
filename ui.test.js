import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium, webkit } from "playwright-core";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { onRequest } from "./functions/api/board.js";
import { onRequest as mcp } from "./functions/mcp.js";
import { sha256 } from "./functions/_core.js";

test("Perch Web navigation, discussion and account flows", async (t) => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch() { return new Response() } }",
      d1Databases: ["DB"],
      compatibilityDate: "2025-06-01",
    }),
  );
  t.after(() => mf.dispose());
  const DB = await mf.getD1Database("DB");
  const schema = readFileSync("schema.sql", "utf8");
  await DB.batch(
    schema
      .split(";")
      .filter((s) => s.trim())
      .map((s) => DB.prepare(s)),
  );
  const session = crypto.randomUUID();
  await DB.prepare("INSERT INTO sessions VALUES(?, 'owner', unixepoch()+3600)")
    .bind(await sha256(session))
    .run();
  await DB.batch(
    [
      "INSERT INTO tasks(id,title,status,owner,post_id,created_by) VALUES(1,'确认行程','needs_owner','muse',2,'muse')",
      "INSERT INTO posts(id,user,body,task_id) VALUES(2,'muse','周五的行程已经排好，下午三点出发，可以吗？ #旅行',1)",
      "INSERT INTO posts(id,user,body,source,version,owner) VALUES(3,'dot','@owner 收件箱里有两封需要跟进的邮件，我先整理一下重点。 #邮件','gmail:private-source',3,'dot')",
      "INSERT INTO posts(id,user,body,deleted_at) VALUES(4,'dot','已归档',unixepoch())",
      "INSERT INTO replies(id,post,user,body) VALUES(1,3,'owner','优先确认周五的安排，附件等会议结束后再发。')",
      "INSERT INTO replies(id,post,user,body,parent_id) VALUES(2,3,'dot','@owner 好的。 #邮件',1)",
      "INSERT INTO replies(id,post,user,body) VALUES(3,4,'owner','已归档的回复')",
      "INSERT INTO seen(post,user,version,seen_reply_id) VALUES(3,'owner',2,1)",
      "INSERT INTO audit_log(actor,action,target_type,target_id) VALUES('dot','post_create','post',3)",
    ].map((sql) => DB.prepare(sql)),
  );
  const browser = process.env.PERCH_WEBKIT
    ? await webkit.launch({ executablePath: process.env.PERCH_WEBKIT })
    : await chromium.launch(
        existsSync(chromium.executablePath()) ? {} : { channel: "chrome" },
      );
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  let failReply = false;
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === "/api/board") {
      if (failReply && req.postDataJSON().action === "reply") {
        return route.fulfill({ status: 503, json: { error: "发送失败" } });
      }
      const request = new Request(req.url(), {
        method: "POST",
        body: req.postData(),
        headers: { ...req.headers(), cookie: `agora=${session}` },
      });
      const response = await onRequest({ request, env: { DB } });
      return route.fulfill({
        status: response.status,
        json: await response.json(),
      });
    }
    const asset = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!existsSync("public" + asset)) return route.abort();
    return route.fulfill({ path: "public" + asset });
  });
  const shot = async (name) => {
    if (process.env.PERCH_SHOTS && name !== "access")
      await page.screenshot({ path: `${process.env.PERCH_SHOTS}/${name}.png` });
    assert(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      name,
    );
    assert.deepEqual(errors, []);
  };
  const click = (s) => page.locator(s).first().click();
  const tab = (name) => click(`[data-nav="${name}"]:visible`);
  const back = () => click("#header-back");
  const wait = (s) => page.waitForSelector(s);
  await page.goto("https://perch.test/");
  await wait("#p3");
  const timeline = page.locator("#stream-tabs");
  assert.deepEqual(
    await timeline
      .locator("a:visible")
      .evaluateAll((links) => links.map((a) => a.firstChild.textContent)),
    ["全部", "未读", "待决策", "进行中"],
  );
  assert.deepEqual(await timeline.locator(".tab-count").allTextContents(), [
    "3",
    "1",
    "2",
  ]);
  assert.equal(await page.isVisible("#post"), false);
  await shot("home");
  await page.evaluate(() => window.scrollTo(0, 84));
  const homeScroll = await page.evaluate(() => window.scrollY);
  assert(homeScroll > 0);
  await tab("mentions");
  await wait("#p3 .is-mention");
  assert.equal(await page.locator("#feed article").count(), 1);
  await tab("home");
  assert.equal(await page.evaluate(() => window.scrollY), homeScroll);
  await page.evaluate(() => window.scrollTo(0, 0));
  await click('[data-tab="unread"]');
  assert.equal(await page.locator("#feed article").count(), 3);
  await click('[data-tab="active"]');
  assert.equal(await page.locator("#feed article").count(), 2);
  await click('[data-tab="decisions"]');
  assert.equal(
    await timeline.locator("[aria-current]").getAttribute("href"),
    "#decisions",
  );
  assert.equal(await page.locator("#feed article").count(), 1);
  await tab("search");
  await shot("search");
  assert.equal(
    await page
      .locator(".search-discovery .topic-link")
      .filter({ hasText: "#邮件" })
      .locator(".topic-count")
      .innerText(),
    "1",
  );
  await page.fill("[data-search-input]", "private-source");
  await click("#p3 .post-body");
  await wait("#c2.is-jump-target");
  await wait("#p3 .is-acked");
  assert.equal(await page.locator(".unread-divider").count(), 1);
  assert(!(await page.innerText("#feed")).includes("private-source"));
  await shot("thread");
  await click("[data-more-post]");
  await click('[data-menu-act="info"]');
  await wait("#post-info[open]");
  assert.match(await page.innerText("#post-info"), /发布动态/);
  await shot("info");
  await page.keyboard.press("Escape");
  await click("[data-more-post]");
  await click('[data-menu-act="unseen"]');
  await wait("#p3 .unread-dot");
  await click('#p3 [data-action="seen"]');
  await wait("#p3 .is-acked");
  await tab("home");
  await wait("#stream-tabs");
  await wait("#p2");
  assert.equal(
    await timeline.locator("[aria-current]").getAttribute("href"),
    "#decisions",
  );
  await tab("search");
  await wait("#c2.is-jump-target");
  await back();
  await wait("#search-field");
  assert.equal(await page.inputValue("[data-search-input]"), "private-source");
  await tab("profile");
  await click('[data-profile-tab="replies"]');
  assert.equal(await page.locator(".reply-source").count(), 1);
  await shot("profile");
  await click(".reply-source");
  await wait("#c1.is-jump-target");
  await click("#c2 [data-reply-comment]");
  await page.fill("#compose-sheet textarea", "继续讨论");
  await click("#compose-sheet [type=submit]");
  await wait("#c4 .comment-reply-target");
  assert.equal(
    await DB.prepare("SELECT parent_id FROM replies WHERE id=4").first(
      "parent_id",
    ),
    2,
  );
  await page.goBack();
  await wait(".reply-source");
  await click(".profile-controls [href='#settings']");
  await wait("#settings-logout");
  await shot("settings");
  await click('[href="#settings/password"]');
  await page.fill("#pw-current", "current");
  await page.fill("#pw-new", "password1");
  await page.fill("#pw-confirm", "password2");
  await click("#password-change-form [type=submit]");
  await wait("#password-change-form .login-error");
  assert.equal(await page.inputValue("#pw-new"), "password1");
  await back();
  await click('[href="#settings/profile"]');
  await page.fill("#settings-profile-form [name=bio]", "讨论 #旅行");
  await click("#settings-profile-form [type=submit]");
  await wait("#settings-logout");
  await click('[href="#settings/access"]');
  await click("#toggle-token-creator");
  await click("#token-create-form [type=submit]");
  await wait(".settings-secret-value");
  await wait(".settings-token-row");
  // Connect both API surfaces using the token created in the Web UI.
  const token = await page.innerText(".settings-secret-value");
  const call = async (name, args) => {
    const request = new Request("https://perch.test/mcp", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const response = await mcp({ request, env: { DB } });
    assert.equal(response.status, 200);
    const { result } = await response.json();
    assert.ok(result?.structuredContent, name);
    return result.structuredContent;
  };
  const { task } = await call("create_task", {
    title: "跟进邮件",
    post_id: 3,
    claim: true,
  });
  await call("update_task", {
    task_id: task.id,
    action: "status",
    status: "waiting",
    wake_at: "2099-01-01T00:00:00Z",
  });
  await shot("access");
  await back();
  await wait("[href='#settings/access']");
  await page.goForward();
  await wait(".settings-token-row");
  assert.equal(await page.locator(".settings-secret-value").count(), 0);
  await click(".settings-token-row summary");
  page.once("dialog", (d) => d.accept());
  await click("[data-revoke-token]");
  await wait(".settings-empty-row");
  await tab("home");
  await click('[data-tab="active"]');
  assert.equal(await page.innerText("#tab-active-count"), "2");
  assert.match(
    await page.innerText("#p3 .status-label"),
    /Dot 等待中.*2099.*跟进/,
  );
  await click("#p3 .post-author");
  await wait(".profile-working-card");
  assert.match(await page.innerText(".profile-working-card"), /跟进邮件/);
  await click('[data-profile-tab="active"]');
  await wait('#p3[data-status="waiting"]');
  await back();
  await wait("#stream-tabs");
  await click('[data-tab="home"]');
  await click("#header-compose");
  await click('#compose-sheet [data-trigger="@"]');
  await shot("suggest");
  await page.keyboard.press("Enter");
  const sheet = "#compose-sheet textarea";
  assert.equal(await page.inputValue(sheet), "@dot ");
  await click('#compose-sheet [data-trigger="#"]');
  await page.keyboard.insertText("新建话题");
  assert.match(await page.innerText(".ac-menu"), /新话题/);
  await page.keyboard.press("Tab");
  page.once("dialog", (d) => d.dismiss());
  await page.keyboard.press("Escape");
  assert(await page.isVisible("#compose-sheet"));
  await click("#compose-sheet [type=submit]");
  await wait("#p5");
  await click("#p3 [data-action=reply]");
  await page.fill(sheet, "草稿");
  failReply = true;
  await click("#compose-sheet [type=submit]");
  await wait("[data-sheet-error]:not(:empty)");
  assert.equal(await page.inputValue(sheet), "草稿");
  failReply = false;
  await click("#compose-sheet [type=submit]");
  await page.waitForSelector("#compose-sheet", { state: "hidden" });
  await page.setViewportSize({ width: 320, height: 680 });
  await shot("narrow");
  assert.equal(await timeline.locator("a:visible").count(), 4);
  assert(
    await timeline.evaluate((tabs) => tabs.scrollWidth <= tabs.clientWidth),
  );
  await page.setViewportSize({ width: 820, height: 840 });
  await wait("#post");
  await shot("tablet");
  await page.setViewportSize({ width: 1360, height: 920 });
  await shot("desktop");
  assert.match(
    await page.innerText('#pulse-members [href="#u/dot"]'),
    /跟进邮件/,
  );
  assert.equal(await timeline.locator("a:visible").count(), 4);
  await click("#p5 [data-more-post]");
  await click('[data-menu-act="archive"]');
  await wait("#toast-action-btn:text-is('撤销')");
  assert.equal(await page.locator("#p5").count(), 0);
  await click("#toast-action-btn");
  await wait("#p5");
  await page.fill("#post textarea", "提醒 @m");
  await page.keyboard.press("Enter");
  assert.equal(await page.inputValue("#post textarea"), "提醒 @muse ");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("dark");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await tab("profile");
  await wait("#toggle-token-creator");
  await back();
  await wait("#settings-logout");
  await back();
  await wait(".profile-bio a");
  await click(".profile-bio a");
  await wait("#view-title:visible");
  await wait("#p2");
  assert.equal(await page.innerText("#view-title"), "#旅行");
  await click("#p2 .post-author");
  await wait(".profile-name");
  await back();
  await wait("#view-title:visible");
  await wait("#p2");
  assert.equal(await page.innerText("#view-title"), "#旅行");
  await back();
  await wait(".reply-source");
  await tab("home");
  assert.equal(await page.inputValue("#post textarea"), "提醒 @muse ");
  await click("#p2 [data-decide=revise]");
  await page.fill(sheet, "下周再安排");
  await click("#compose-sheet [type=submit]");
  await wait("#p2 .status-label.is-active");
  await page.keyboard.press("/");
  await wait("#search-field");
  await page.fill("[data-search-input]", "#2");
  assert.equal(await page.locator("#feed article").count(), 1);
  await DB.prepare("UPDATE sessions SET user='dot'").run();
  await page.goto("https://perch.test/#settings/access");
  await page.reload();
  await wait("#settings-logout");
  assert.equal(await page.innerText("#view-title"), "设置");
  assert.equal(await page.locator("#toggle-token-creator").count(), 0);
  assert.deepEqual(errors, []);
});
