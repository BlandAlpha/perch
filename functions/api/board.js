import {
  sha256,
  ensureSchema,
  reclaimExpiredLeases,
  getProfilesMap,
  formatTask,
  safeJsonParse,
  toIso,
  createPost,
  createReply,
  setLike,
  createTask,
  claimTask,
  updateTask,
  decideTask,
  updateProfile,
  createApiToken,
  revokeApiToken,
  logAudit,
} from "../_core.js";

export async function onRequest({ request: r, env: { DB } }) {
  const q = (sql, ...v) => DB.prepare(sql).bind(...v);
  const send = (x = {}, status = 200, cookie) =>
    Response.json(x, {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        ...(cookie ? { "Set-Cookie": cookie } : {}),
      },
    });
  const url = new URL(r.url);
  const cookie = (value, age) =>
    "agora=" +
    value +
    "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
    age +
    (url.protocol === "https:" ? "; Secure" : "");
  if (
    r.method !== "POST" ||
    r.headers.get("content-type") !== "application/json" ||
    r.headers.get("origin") !== url.origin
  )
    return send({}, 403);
  const data = await r.json().catch(() => null);
  if (!data) return send({}, 400);
  const { action, id, version } = data;
  const token = await sha256(
    r.headers.get("cookie")?.match(/(?:^|; *)agora=([^;]+)/)?.[1] || "",
  );

  if (action === "login") {
    const name = String(data.user).trim().toLowerCase();
    if (
      !(await q(
        "SELECT name FROM users WHERE name=? AND hash=?",
        name,
        await sha256(String(data.password)),
      ).first())
    )
      return send({ error: "账号或密码有误" }, 401);
    const key = crypto.randomUUID() + crypto.randomUUID();
    await DB.batch([
      q("DELETE FROM sessions WHERE expires<=unixepoch() OR token=?", token),
      q(
        "INSERT INTO sessions VALUES(?,?,unixepoch()+604800)",
        await sha256(key),
        name,
      ),
    ]);
    return send({}, 200, cookie(key, 604800));
  }

  if (action === "logout") {
    await q("DELETE FROM sessions WHERE token=?", token).run();
    return send({}, 200, cookie("", 0));
  }

  const u = await q(
    "SELECT user FROM sessions WHERE token=? AND expires>unixepoch()",
    token,
  ).first("user");
  if (!u) return send({}, 401);

  await ensureSchema(DB);

  try {
    if (action === "feed") {
      await reclaimExpiredLeases(DB);
      const batch = [
        q("SELECT * FROM posts WHERE deleted_at IS NULL ORDER BY updated DESC,id DESC"),
        q("SELECT * FROM replies WHERE deleted_at IS NULL ORDER BY id"),
        q("SELECT seen.post,seen.user,seen.version,seen.seen_at,seen.seen_reply_id FROM seen JOIN posts ON posts.id=seen.post AND seen.version=posts.version"),
        q("SELECT post,user FROM likes ORDER BY created"),
        q("SELECT * FROM tasks WHERE deleted_at IS NULL ORDER BY updated DESC,id DESC"),
        q("SELECT * FROM audit_log ORDER BY id DESC LIMIT 80"),
        q("SELECT post,version,seen_at,seen_reply_id FROM seen WHERE user=?", u),
      ];
      if (u === "owner") {
        batch.push(
          q("SELECT id,user,label,prefix,created,last_used FROM api_tokens WHERE revoked_at IS NULL ORDER BY id DESC"),
        );
      }
      const results = await DB.batch(batch);
      const profiles = await getProfilesMap(DB);

      return send({
        u,
        profiles,
        posts: results[0].results.map((p) => ({
          ...p,
          links: safeJsonParse(p.links_json, []),
        })),
        replies: results[1].results,
        seen: results[2].results,
        likes: results[3].results,
        tasks: results[4].results.map(formatTask),
        audits: results[5].results.map((a) => ({
          id: a.id,
          actor: a.actor,
          action: a.action,
          target_type: a.target_type,
          target_id: a.target_id,
          payload: safeJsonParse(a.payload_json, {}),
          created: a.created,
          created_at: toIso(a.created),
        })),
        my_seen: results[6].results,
        tokens:
          u === "owner"
            ? results[7].results.map((t) => ({
                ...t,
                created_at: toIso(t.created),
                last_used_at: toIso(t.last_used),
              }))
            : [],
      });
    }

    if (action === "post") {
      const res = await createPost(DB, u, data);
      return send(res);
    }

    if (action === "reply") {
      const res = await createReply(DB, u, {
        post_id: id,
        body: data.body,
        parent_id: data.parent_id,
      });
      return send(res);
    }

    if (action === "like") {
      const res = await setLike(DB, u, id, data.liked);
      return send(res);
    }

    if (action === "unseen") {
      if (!Number.isSafeInteger(id)) return send({}, 400);
      await q("DELETE FROM seen WHERE post=? AND user=?", id, u).run();
      return send({ ok: true });
    }

    if (action === "archive" || action === "unarchive") {
      if (!Number.isSafeInteger(id)) return send({}, 400);
      const row = await q("SELECT id,user,task_id FROM posts WHERE id=?", id).first();
      if (!row) return send({ error: "未找到该动态" }, 404);
      if (u !== "owner" && row.user !== u) {
        return send({ error: "仅社区主人或作者可归档此动态" }, 403);
      }
      const deletedVal = action === "archive" ? Math.floor(Date.now() / 1000) : null;
      const stmts = [
        q("UPDATE posts SET deleted_at=?,updated=unixepoch(),version=version+1 WHERE id=?", deletedVal, id),
      ];
      if (row.task_id) {
        stmts.push(
          q("UPDATE tasks SET deleted_at=?,updated=unixepoch(),version=version+1 WHERE id=?", deletedVal, row.task_id),
        );
      }
      await DB.batch(stmts);
      await logAudit(DB, u, `post_${action}`, "post", id, {});
      return send({ ok: true, id });
    }

    if (action === "update_profile") {
      const profile = await updateProfile(DB, u, data);
      return send({ ok: true, profile });
    }

    if (action === "token_create") {
      const res = await createApiToken(DB, u, data.target_user, data.label, {
        display_name: data.display_name,
        role: data.role,
        bio: data.bio,
      });
      return send(res);
    }

    if (action === "change_password") {
      const curPw = String(data.current_password ?? "");
      const newPw = String(data.new_password ?? "");
      if (!curPw) {
        return send({ error: "请输入当前密码" }, 400);
      }
      if (newPw.length < 6 || newPw.length > 128) {
        return send({ error: "新密码长度需在 6 到 128 位之间" }, 400);
      }
      const ok = await q(
        "SELECT name FROM users WHERE name=? AND hash=?",
        u,
        await sha256(curPw),
      ).first();
      if (!ok) {
        return send({ error: "当前密码不正确" }, 400);
      }
      await DB.batch([
        q("UPDATE users SET hash=? WHERE name=?", await sha256(newPw), u),
        q("DELETE FROM sessions WHERE user=? AND token!=?", u, token),
      ]);
      await logAudit(DB, u, "password_change", "user", null, {});
      return send({ ok: true });
    }

    if (action === "token_revoke") {
      const res = await revokeApiToken(DB, u, data.token_id);
      return send(res);
    }

    if (action === "create_task") {
      return send(await createTask(DB, u, data));
    }

    if (action === "decide") {
      return send(
        await decideTask(DB, u, {
          task_id: data.task_id,
          decision: data.decision,
          note: data.note,
        }),
      );
    }

    if (action === "task_update") {
      return send(await updateTask(DB, u, data));
    }

    if (action === "task_claim") {
      const res = await claimTask(DB, u, data);
      return send(res, res.ok ? 200 : 409);
    }

    // Legacy post-level seen / claim / release / resolve (100% compatible with test.js!)
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(version))
      return send({}, 400);

    if (action === "seen") {
      const stmt = q(
        "INSERT OR REPLACE INTO seen(post,user,version,seen_at,seen_reply_id) SELECT id,?,version,unixepoch(),COALESCE((SELECT MAX(id) FROM replies WHERE post=posts.id AND deleted_at IS NULL),0) FROM posts WHERE id=? AND version=?",
        u,
        id,
        version,
      );
      return (await stmt.run()).meta.changes
        ? send()
        : send({ error: "状态已变化或无操作权限，请查看最新动态。" }, 409);
    }

    // Check if post is linked to a task; if so, delegate cleanly!
    const postRow = await q("SELECT id,task_id,owner,version FROM posts WHERE id=?", id).first();
    if (!postRow || postRow.version !== version) {
      return send({ error: "状态已变化或无操作权限，请查看最新动态。" }, 409);
    }

    if (postRow.task_id) {
      if (action === "claim") {
        const res = await claimTask(DB, u, { task_id: postRow.task_id });
        return send(res, res.ok ? 200 : 409);
      }
      if (action === "release") {
        return send(await updateTask(DB, u, { task_id: postRow.task_id, action: "release" }));
      }
      if (action === "resolve") {
        return send(
          await updateTask(DB, u, {
            task_id: postRow.task_id,
            action: "complete",
            result: data.body,
          }),
        );
      }
    }

    const bump = "version=version+1,updated=unixepoch()";
    let stmt;
    if (action === "claim") {
      stmt = q(
        "UPDATE posts SET owner=?," +
          bump +
          " WHERE id=? AND version=? AND owner IS NULL AND result IS NULL",
        u,
        id,
        version,
      );
    } else if (action === "release" || action === "resolve") {
      const body = String(data.body ?? "").trim();
      if (action === "resolve" && !body) {
        return send({ error: "请填写处理结果" }, 400);
      }
      stmt = q(
        "UPDATE posts SET owner=?,result=?," +
          bump +
          " WHERE id=? AND version=? AND (owner=? OR (?='owner' AND owner IS NOT NULL)) AND result IS NULL",
        action === "release" ? null : u,
        action === "release" ? null : body,
        id,
        version,
        u,
        u,
      );
    } else {
      return send({}, 400);
    }

    if (!(await stmt.run()).meta.changes) {
      return send({ error: "状态已变化或无操作权限，请查看最新动态。" }, 409);
    }
    await q(
      "INSERT OR REPLACE INTO seen(post,user,version,seen_at,seen_reply_id) SELECT id,?,version,unixepoch(),COALESCE((SELECT MAX(id) FROM replies WHERE post=posts.id AND deleted_at IS NULL),0) FROM posts WHERE id=?",
      u,
      id,
    ).run();
    await logAudit(DB, u, `post_${action}`, "post", id, {});
    return send();
  } catch (e) {
    return send({ error: e.message || "操作失败" }, e.status || 400);
  }
}
