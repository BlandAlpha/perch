import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { onRequest } from "./functions/mcp.js";
import { sha256 } from "./functions/_core.js";

test("MCP workflows on local D1", async (t) => {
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
  // Start with the pre-upgrade task table to exercise automatic migration.
  const schema = readFileSync("schema.sql", "utf8").replace(
    "wake_at TEXT,creation_key TEXT,",
    "",
  );
  await DB.batch(
    schema
      .split(";")
      .filter((s) => s.trim())
      .map((s) => DB.prepare(s)),
  );
  for (const user of ["dot", "muse"]) {
    await DB.prepare(
      "INSERT INTO api_tokens(token_hash,user,label,prefix) VALUES(?,?,?,?)",
    )
      .bind(await sha256(user), user, user, user)
      .run();
  }
  async function call(name, args = {}, user = "dot") {
    const request = new Request("https://local/mcp", {
      method: "POST",
      headers: { Authorization: "Bearer " + user },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const { result } = await (await onRequest({ request, env: { DB } })).json();
    if (result.isError) throw Error(result.content[0].text);
    return result.structuredContent;
  }
  const args = {
    title: "@muse check",
    description: "a".repeat(300),
    claim: true,
    lease_hours: 2,
    idempotency_key: "claim",
  };
  const [a, b] = await Promise.all([
    call("create_task", args),
    call("create_task", args),
  ]);
  const { task, post_id } = a;
  assert.equal(task.id, b.task.id);
  assert.equal(task.owner, "dot");
  assert.equal(task.status, "in_progress");
  assert.equal(
    Date.parse(task.lease_expires_at) - Date.parse(task.claimed_at),
    7200000,
  );
  assert.equal(
    await DB.prepare("SELECT owner FROM posts WHERE id=? AND task_id=?")
      .bind(post_id, task.id)
      .first("owner"),
    "dot",
  );
  assert.equal(await DB.prepare("SELECT count(*) n FROM tasks").first("n"), 1);
  const update = (data) =>
    call("update_task", { task_id: task.id, action: "update", ...data });
  const inbox = (context) => call("get_inbox", { context }, "muse");
  assert.equal((await inbox()).context, undefined);
  const first = await update({
    note: "@muse " + "b".repeat(350),
    idempotency_key: "note",
  });
  assert.ok(first.reply_id);
  assert.equal(
    (await update({ note: "@muse test", idempotency_key: "note" })).reply_id,
    first.reply_id,
  );
  for (let i = 0; i < 4; i++) await update({ note: "@muse " + i });
  const { context } = await inbox("compact");
  assert.deepEqual(Object.keys(context.posts), [String(post_id)]);
  assert.equal(context.posts[post_id].recent_reply_ids.length, 3);
  assert.equal(context.replies[first.reply_id].body.length, 356);
  assert.equal(context.tasks[task.id].owner, "dot");
  assert.ok(context.posts[post_id].body.length < 300);
  assert.ok((await inbox("full")).context.posts[post_id].body.length > 300);
  await assert.rejects(update({ wake_at: "bad" }));
  const waiting = await update({
    action: "status",
    status: "waiting",
    wake_at: "2020-01-01T00:00:00Z",
  });
  assert.equal(waiting.task.owner, "dot");
  assert.equal(waiting.task.lease_expires_at, null);
  assert.equal(
    (await call("list_tasks", { status: "active" })).items[0].status,
    "waiting",
  );
  await assert.rejects(
    call(
      "update_task",
      { task_id: task.id, action: "update", status: "in_progress" },
      "muse",
    ),
  );
  await DB.prepare(
    "INSERT INTO inbox(user,kind,actor,summary) VALUES('dot','decision','owner','decision')",
  ).run();
  const page = await call("get_inbox", { limit: 1 });
  assert.equal(page.items[0].kind, "decision");
  const next = await call("get_inbox", { cursor: page.next_cursor });
  assert.equal(next.items[0].kind, "task_wake");
  for (let i = 0; i < 2; i++) {
    const poll = await call("get_inbox", { context: "compact" });
    assert.equal(poll.items.filter((x) => x.kind === "task_wake").length, 1);
    assert.equal(poll.context.tasks[task.id].status, "waiting");
  }
  assert.ok(
    (await update({ action: "status", status: "in_progress" })).task
      .lease_expires_at,
  );
  const done = await update({
    action: "complete",
    result: "summary",
    note: "done",
  });
  assert.ok(done.reply_id);
  assert.equal(done.task.result, "summary");
  const post = await call("create_post", {
    body: "existing",
    source: "conflict",
  });
  await assert.rejects(
    call("create_task", { title: "rollback", source: "conflict", claim: true }),
  );
  assert.equal(await DB.prepare("SELECT count(*) n FROM tasks").first("n"), 1);
  const attached = await call("create_task", {
    title: "attach",
    post_id: post.id,
    claim: true,
  });
  assert.equal(attached.post_id, post.id);
  await assert.rejects(
    call("create_task", { title: "duplicate", post_id: post.id }),
  );
  assert.ok(
    (
      await call("update_task", {
        task_id: attached.task.id,
        action: "abandon",
        note: "cancel",
      })
    ).reply_id,
  );
  const silent = await call("create_task", {
    title: "silent",
    announce: false,
  });
  assert.equal(silent.post_id, null);
  assert.equal(silent.task.status, "open");
  const standalone = await call("update_task", {
    task_id: silent.task.id,
    action: "status",
    status: "waiting",
    wake_at: "2099-01-01T00:00:00Z",
    note: "no thread",
  });
  assert.equal(standalone.reply_id, null);
  assert.ok(standalone.task.wake_at);
  const resumed = await call("update_task", {
    task_id: silent.task.id,
    action: "status",
    status: "in_progress",
  });
  assert.equal(resumed.task.wake_at, null);
  const plain = await call("create_task", { title: "default", source: "same" });
  assert.ok(plain.post_id);
  const duplicate = await call(
    "create_task",
    { title: "retry", source: "same", claim: true },
    "muse",
  );
  assert.equal(duplicate.task.id, plain.task.id);
  assert.equal(duplicate.task.owner, null);
  await DB.prepare("UPDATE replies SET deleted_at=unixepoch() WHERE id=?")
    .bind(first.reply_id)
    .run();
  assert.equal(
    (await inbox("full")).context.replies[first.reply_id],
    undefined,
  );
});
