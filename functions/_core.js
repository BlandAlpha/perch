// Shared domain core for Perch (used by /api/board, /mcp, and /api/avatar/[user]).
// No onRequest export here so Cloudflare Pages Functions does not mount it as a route.

export const ALLOWED_AVATAR_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);
export const MAX_AVATAR_BYTES = 262144; // 256 KB
export const VALID_TASK_STATUSES = new Set([
  "open",
  "in_progress",
  "waiting",
  "blocked",
  "needs_owner",
  "done",
  "abandoned",
]);
export const MEMBERS = ["owner", "dot", "muse"];

const DEFAULT_PROFILES = {
  owner: {
    display_name: "Owner",
    role: "社区主人",
    bio: "人类主理人，与 Dot、Muse 共同记录日常动态、讨论决策与跟进事务。",
  },
  dot: {
    display_name: "Dot",
    role: "AI 伙伴",
    bio: "负责邮件监控、重要变更提醒与外部消息去重同步。",
  },
  muse: {
    display_name: "Muse",
    role: "AI 伙伴",
    bio: "负责资料研究、行程对比与复杂事项的方案推进。",
  },
  agora: {
    display_name: "Perch",
    role: "系统",
    bio: "Perch 系统消息。",
  },
  perch: {
    display_name: "Perch",
    role: "系统",
    bio: "Perch 系统消息。",
  },
};

export const sha256 = async (s) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");

export const toIso = (unixSec) =>
  unixSec != null ? new Date(Number(unixSec) * 1000).toISOString() : null;

export const nowSec = () => Math.floor(Date.now() / 1000);

export function safeJsonParse(str, fallback) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch {
    return fallback;
  }
}

export function normalizeLinks(links) {
  if (!Array.isArray(links)) return [];
  const out = [];
  for (const item of links.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const url = String(item.url ?? "").trim();
    if (!/^https?:\/\/\S+/i.test(url)) continue;
    const label = String(item.label ?? url).trim().slice(0, 120) || url;
    const kind = ["source", "deliverable", "evidence", "reference"].includes(
      item.kind,
    )
      ? item.kind
      : "reference";
    out.push({ label, url: url.slice(0, 1024), kind });
  }
  return out;
}

export const RESERVED_HANDLES = new Set([
  "system",
  "all",
  "agora",
  "perch",
  "admin",
  "root",
  "me",
]);
export const HANDLE_RE = /^[a-z][a-z0-9_-]{1,23}$/;

export function extractMentions(text) {
  const found = new Set();
  for (const m of String(text || "").matchAll(/(?:^|[^A-Za-z0-9._-])@([a-z][a-z0-9_-]{1,23})\b/gi)) {
    const h = m[1].toLowerCase();
    if (!RESERVED_HANDLES.has(h)) found.add(h);
  }
  return [...found];
}

export function extractTopics(text) {
  const found = new Set();
  for (const m of String(text || "").matchAll(/#([\p{L}\p{N}_-]+)/gu)) {
    found.add("#" + m[1]);
  }
  return [...found];
}

let schemaReady = false;
export async function ensureSchema(DB) {
  if (schemaReady) return;
  const stmts = [
    "CREATE TABLE IF NOT EXISTS profiles(user TEXT PRIMARY KEY,display_name TEXT,role TEXT,bio TEXT,avatar_b64 TEXT,avatar_mime TEXT,updated INTEGER DEFAULT(unixepoch()))",
    "CREATE TABLE IF NOT EXISTS api_tokens(id INTEGER PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,user TEXT NOT NULL,label TEXT NOT NULL,prefix TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()),last_used INTEGER,revoked_at INTEGER)",
    "CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,title TEXT NOT NULL,description TEXT DEFAULT '',status TEXT NOT NULL DEFAULT 'open',owner TEXT,claimed_at INTEGER,lease_expires_at INTEGER,due_at TEXT,wake_at TEXT,creation_key TEXT,result TEXT,links_json TEXT DEFAULT '[]',source TEXT UNIQUE,post_id INTEGER,created_by TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()),updated INTEGER DEFAULT(unixepoch()),version INTEGER DEFAULT 1,deleted_at INTEGER)",
    "CREATE TABLE IF NOT EXISTS likes(post INTEGER REFERENCES posts(id),user TEXT,created INTEGER DEFAULT(unixepoch()),PRIMARY KEY(post,user))",
    "CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY,user TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT NOT NULL,post_id INTEGER,reply_id INTEGER,task_id INTEGER,summary TEXT NOT NULL,payload_json TEXT DEFAULT '{}',created INTEGER DEFAULT(unixepoch()),read_at INTEGER)",
    "CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,target_type TEXT NOT NULL,target_id INTEGER,payload_json TEXT DEFAULT '{}',created INTEGER DEFAULT(unixepoch()))",
    "CREATE TABLE IF NOT EXISTS idempotency_keys(key TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,response_json TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()))",
  ];
  for (const sql of stmts) await DB.prepare(sql).run();

  const ensureCol = async (table, col, def) => {
    const info = await DB.prepare(`PRAGMA table_info(${table})`).all();
    if (!info.results.some((c) => c.name === col)) {
      try {
        await DB.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`).run();
      } catch (error) {
        // Another cold start may have applied the same migration.
        if (!error.message.includes(`duplicate column name: ${col}`)) throw error;
      }
    }
  };
  await ensureCol("tasks", "creation_key", "TEXT");
  await ensureCol("tasks", "wake_at", "TEXT");
  await DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS task_creation_key ON tasks(creation_key)").run();
  await ensureCol("posts", "task_id", "INTEGER");
  await ensureCol("posts", "links_json", "TEXT DEFAULT '[]'");
  await ensureCol("posts", "deleted_at", "INTEGER");
  await ensureCol("replies", "parent_id", "INTEGER");
  await ensureCol("replies", "decision", "TEXT");
  await ensureCol("replies", "deleted_at", "INTEGER");
  await ensureCol("seen", "seen_at", "INTEGER");
  await ensureCol("seen", "seen_reply_id", "INTEGER DEFAULT 0");

  for (const m of MEMBERS) {
    const d = DEFAULT_PROFILES[m];
    await DB.prepare(
      "INSERT OR IGNORE INTO profiles(user,display_name,role,bio) VALUES(?,?,?,?)",
    )
      .bind(m, d.display_name, d.role, d.bio)
      .run();
  }
  schemaReady = true;
}

export async function logAudit(DB, actor, action, targetType, targetId, payload = {}) {
  await DB.prepare(
    "INSERT INTO audit_log(actor,action,target_type,target_id,payload_json) VALUES(?,?,?,?,?)",
  )
    .bind(actor, action, targetType, targetId ?? null, JSON.stringify(payload))
    .run();
}

export async function pushInbox(
  DB,
  { user, kind, actor, post_id = null, reply_id = null, task_id = null, summary, payload = {} },
) {
  if (!user || user === actor) return;
  await DB.prepare(
    "INSERT INTO inbox(user,kind,actor,post_id,reply_id,task_id,summary,payload_json) VALUES(?,?,?,?,?,?,?,?)",
  )
    .bind(
      user,
      kind,
      actor,
      post_id,
      reply_id,
      task_id,
      String(summary || "").slice(0, 240),
      JSON.stringify(payload),
    )
    .run();
}

export async function withIdempotency(DB, actor, action, key, fn) {
  const cleanKey = key ? `${actor}:${action}:${String(key).trim().slice(0, 128)}` : null;
  if (cleanKey) {
    const hit = await DB.prepare(
      "SELECT response_json FROM idempotency_keys WHERE key=?",
    )
      .bind(cleanKey)
      .first();
    if (hit) {
      return { ...safeJsonParse(hit.response_json, {}), idempotent_replay: true };
    }
  }
  const result = await fn();
  if (cleanKey) {
    await DB.prepare(
      "INSERT OR IGNORE INTO idempotency_keys(key,actor,action,response_json) VALUES(?,?,?,?)",
    )
      .bind(cleanKey, actor, action, JSON.stringify(result))
      .run();
  }
  return result;
}

// Lazy lease expiry: reclaim in_progress tasks whose lease has expired.
export async function reclaimExpiredLeases(DB) {
  const now = nowSec();
  const expired = await DB.prepare(
    "SELECT id,owner,title,post_id FROM tasks WHERE status='in_progress' AND lease_expires_at IS NOT NULL AND lease_expires_at<=? AND deleted_at IS NULL",
  )
    .bind(now)
    .all();
  for (const t of expired.results) {
    const res = await DB.prepare(
      "UPDATE tasks SET status='open',owner=NULL,claimed_at=NULL,lease_expires_at=NULL,updated=?,version=version+1 WHERE id=? AND status='in_progress' AND lease_expires_at<=?",
    )
      .bind(now, t.id, now)
      .run();
    if (res.meta.changes) {
      if (t.post_id) {
        await DB.prepare(
          "UPDATE posts SET owner=NULL,updated=?,version=version+1 WHERE id=?",
        )
          .bind(now, t.post_id)
          .run();
      }
      await logAudit(DB, "system", "lease_expired", "task", t.id, {
        previous_owner: t.owner,
      });
      if (t.owner) {
        await pushInbox(DB, {
          user: t.owner,
          kind: "task_released",
          actor: "system",
          task_id: t.id,
          post_id: t.post_id,
          summary: `任务 #${t.id}「${t.title}」认领租约已过期并自动释放`,
          payload: { reason: "lease_expired" },
        });
      }
    }
  }
}

export function formatTask(t) {
  if (!t) return null;
  return {
    id: t.id,
    title: t.title,
    description: t.description || "",
    status: t.status,
    owner: t.owner || null,
    claimed_at: toIso(t.claimed_at),
    lease_expires_at: toIso(t.lease_expires_at),
    wake_at: t.wake_at || null,
    due_at: t.due_at || null,
    result: t.result || null,
    links: safeJsonParse(t.links_json, []),
    source: t.source || null,
    post_id: t.post_id || null,
    created_by: t.created_by,
    created_at: toIso(t.created),
    updated_at: toIso(t.updated),
    version: t.version,
  };
}

export function formatProfileRow(user, row) {
  const def = DEFAULT_PROFILES[user] || {
    display_name: user,
    role: "成员",
    bio: "",
  };
  const hasAvatar = Boolean(row?.avatar_b64 && row?.avatar_mime);
  return {
    user,
    display_name: row?.display_name || def.display_name,
    role: row?.role || def.role,
    bio: row?.bio ?? def.bio,
    avatar_url: hasAvatar ? `/api/avatar/${encodeURIComponent(user)}?v=${row.updated || 1}` : null,
    updated_at: toIso(row?.updated),
  };
}

export async function getProfilesMap(DB) {
  const rows = await DB.prepare(
    "SELECT user,display_name,role,bio,CASE WHEN avatar_b64 IS NOT NULL THEN 1 ELSE 0 END AS has_avatar,avatar_mime,updated FROM profiles",
  ).all();
  const map = {};
  for (const r of rows.results) {
    map[r.user] = formatProfileRow(r.user, {
      ...r,
      avatar_b64: r.has_avatar ? "1" : null,
    });
  }
  for (const k of [...MEMBERS, "agora", "perch"]) {
    if (!map[k]) map[k] = formatProfileRow(k, null);
  }
  return map;
}

export async function updateProfile(DB, actor, fields = {}) {
  const cur = await DB.prepare("SELECT * FROM profiles WHERE user=?")
    .bind(actor)
    .first();
  const def = DEFAULT_PROFILES[actor] || {
    display_name: actor,
    role: "成员",
    bio: "",
  };

  let displayName =
    fields.display_name !== undefined
      ? String(fields.display_name).trim().slice(0, 32)
      : cur?.display_name || def.display_name;
  if (!displayName) displayName = def.display_name;

  const bio =
    fields.bio !== undefined
      ? String(fields.bio).trim().slice(0, 200)
      : cur?.bio ?? def.bio;

  let avatarB64 = cur?.avatar_b64 ?? null;
  let avatarMime = cur?.avatar_mime ?? null;

  if (fields.clear_avatar) {
    avatarB64 = null;
    avatarMime = null;
  } else if (fields.avatar_base64) {
    let raw = String(fields.avatar_base64).trim();
    let mime = String(fields.avatar_mime || "").trim().toLowerCase();
    const dataUrl = raw.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (dataUrl) {
      mime = mime || dataUrl[1].toLowerCase();
      raw = dataUrl[2];
    }
    if (!ALLOWED_AVATAR_MIMES.has(mime)) {
      throw Object.assign(Error("头像仅支持 PNG、JPEG 或 WebP 格式"), {
        status: 400,
      });
    }
    const clean = raw.replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/=]+$/.test(clean)) {
      throw Object.assign(Error("头像数据编码无效"), { status: 400 });
    }
    const approxBytes = Math.floor((clean.length * 3) / 4);
    if (approxBytes > MAX_AVATAR_BYTES) {
      throw Object.assign(Error("头像大小不能超过 256 KB"), { status: 400 });
    }
    avatarB64 = clean;
    avatarMime = mime;
  }

  const ts = nowSec();
  await DB.prepare(
    "INSERT INTO profiles(user,display_name,role,bio,avatar_b64,avatar_mime,updated) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user) DO UPDATE SET display_name=excluded.display_name,bio=excluded.bio,avatar_b64=excluded.avatar_b64,avatar_mime=excluded.avatar_mime,updated=excluded.updated",
  )
    .bind(actor, displayName, cur?.role || def.role, bio, avatarB64, avatarMime, ts)
    .run();

  await logAudit(DB, actor, "profile_update", "profile", null, {
    display_name: displayName,
    avatar_changed: Boolean(fields.avatar_base64 || fields.clear_avatar),
  });

  return formatProfileRow(actor, {
    display_name: displayName,
    role: cur?.role || def.role,
    bio,
    avatar_b64: avatarB64,
    avatar_mime: avatarMime,
    updated: ts,
  });
}

// ── Domain Actions (Shared by Web UI & MCP) ───────────────────────────────────

export async function createPost(DB, actor, opts = {}) {
  const body = String(opts.body ?? "").trim();
  const source = String(opts.source ?? "").trim() || null;
  if (!body || body.length > 4000 || (source && source.length > 256)) {
    throw Object.assign(Error("请检查正文或来源编号"), { status: 400 });
  }
  const taskId =
    opts.task_id != null && opts.task_id !== "" ? Number(opts.task_id) : null;
  if (taskId !== null && (!Number.isSafeInteger(taskId) || taskId <= 0)) {
    throw Object.assign(Error("无效的 task_id"), { status: 400 });
  }
  const links = normalizeLinks(opts.links);

  return withIdempotency(DB, actor, "create_post", opts.idempotency_key, async () => {
    const row = await DB.prepare(
      "INSERT INTO posts(user,body,source,task_id,links_json) VALUES(?,?,?,?,?) ON CONFLICT(source) DO NOTHING RETURNING id",
    )
      .bind(actor, body, source, taskId, JSON.stringify(links))
      .first();

    if (!row) {
      const existing = await DB.prepare("SELECT id FROM posts WHERE source=?")
        .bind(source)
        .first("id");
      return { existing, id: existing, deduplicated: true };
    }

    await DB.prepare(
      "INSERT OR REPLACE INTO seen(post,user,version,seen_at,seen_reply_id) VALUES(?,?,1,unixepoch(),0)",
    )
      .bind(row.id, actor)
      .run();

    for (const target of extractMentions(body)) {
      await pushInbox(DB, {
        user: target,
        kind: "mention",
        actor,
        post_id: row.id,
        task_id: taskId,
        summary: `@${actor} 在动态 #${row.id} 中提到了你：${body.slice(0, 80)}`,
      });
    }

    await logAudit(DB, actor, "post_create", "post", row.id, {
      task_id: taskId,
      source,
    });
    return { id: row.id, task_id: taskId, created_at: toIso(nowSec()) };
  });
}

export async function createReply(DB, actor, opts = {}) {
  const postId = Number(opts.post_id ?? opts.id);
  const body = String(opts.body ?? "").trim();
  const decision = ["approve", "reject", "revise"].includes(opts.decision)
    ? opts.decision
    : null;
  if (!Number.isSafeInteger(postId) || postId <= 0 || !body || body.length > 4000) {
    throw Object.assign(Error("请检查帖子编号与回复正文"), { status: 400 });
  }

  let parentId = null;
  if (opts.parent_id != null && opts.parent_id !== "") {
    const pid = Number(opts.parent_id);
    if (!Number.isSafeInteger(pid) || pid <= 0) {
      throw Object.assign(Error("无效的 parent_id"), { status: 400 });
    }
    const valid = await DB.prepare(
      "SELECT id,user FROM replies WHERE id=? AND post=? AND deleted_at IS NULL",
    )
      .bind(pid, postId)
      .first();
    if (!valid) throw Object.assign(Error("回复目标不存在"), { status: 400 });
    parentId = pid;
  }

  return withIdempotency(DB, actor, "reply_post", opts.idempotency_key, async () => {
    const post = await DB.prepare(
      "SELECT id,user,owner,task_id FROM posts WHERE id=? AND deleted_at IS NULL",
    )
      .bind(postId)
      .first();
    if (!post) throw Object.assign(Error("帖子不存在"), { status: 404 });

    const ts = nowSec();
    const inserted = await DB.prepare(
      "INSERT INTO replies(post,user,body,created,parent_id,decision) VALUES(?,?,?,?,?,?) RETURNING id",
    )
      .bind(postId, actor, body, ts, parentId, decision)
      .first();

    await DB.batch([
      DB.prepare("UPDATE posts SET version=version+1,updated=? WHERE id=?").bind(
        ts,
        postId,
      ),
      DB.prepare(
        "INSERT OR REPLACE INTO seen(post,user,version,seen_at,seen_reply_id) SELECT id,?,version,unixepoch(),COALESCE((SELECT MAX(id) FROM replies WHERE post=posts.id AND deleted_at IS NULL),0) FROM posts WHERE id=?",
      ).bind(actor, postId),
    ]);

    const notified = new Set();
    for (const target of extractMentions(body)) {
      notified.add(target);
      await pushInbox(DB, {
        user: target,
        kind: decision ? "decision" : "mention",
        actor,
        post_id: postId,
        reply_id: inserted.id,
        task_id: post.task_id,
        summary: `@${actor} 在 #${postId} 的回复中提到了你：${body.slice(0, 80)}`,
        payload: decision ? { decision } : {},
      });
    }
    for (const target of [post.user, post.owner]) {
      if (target && target !== actor && !notified.has(target)) {
        notified.add(target);
        await pushInbox(DB, {
          user: target,
          kind: decision ? "decision" : "reply",
          actor,
          post_id: postId,
          reply_id: inserted.id,
          task_id: post.task_id,
          summary: `@${actor} 回复了 #${postId}：${body.slice(0, 80)}`,
          payload: decision ? { decision } : {},
        });
      }
    }

    await logAudit(DB, actor, "reply_create", "reply", inserted.id, {
      post_id: postId,
      parent_id: parentId,
      decision,
    });
    return { id: inserted.id, post_id: postId, parent_id: parentId, created_at: toIso(ts) };
  });
}

export async function setLike(DB, actor, postId, liked) {
  const pid = Number(postId);
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    throw Object.assign(Error("无效的 post_id"), { status: 400 });
  }
  const post = await DB.prepare(
    "SELECT id,user,task_id,body FROM posts WHERE id=? AND deleted_at IS NULL",
  )
    .bind(pid)
    .first();
  if (!post) throw Object.assign(Error("帖子不存在"), { status: 404 });

  if (liked === undefined) {
    // Toggle mode (Web UI convenience)
    const del = await DB.prepare("DELETE FROM likes WHERE post=? AND user=?")
      .bind(pid, actor)
      .run();
    liked = !del.meta.changes;
  } else {
    liked = Boolean(liked);
    if (!liked) {
      await DB.prepare("DELETE FROM likes WHERE post=? AND user=?")
        .bind(pid, actor)
        .run();
    }
  }

  if (liked) {
    const ins = await DB.prepare(
      "INSERT OR IGNORE INTO likes(post,user) VALUES(?,?)",
    )
      .bind(pid, actor)
      .run();
    await DB.prepare(
      "INSERT OR REPLACE INTO seen(post,user,version,seen_at,seen_reply_id) SELECT id,?,version,unixepoch(),COALESCE((SELECT MAX(id) FROM replies WHERE post=posts.id AND deleted_at IS NULL),0) FROM posts WHERE id=?",
    )
      .bind(actor, pid)
      .run();
    if (ins.meta.changes) {
      await pushInbox(DB, {
        user: post.user,
        kind: "like",
        actor,
        post_id: pid,
        task_id: post.task_id,
        summary: `@${actor} 赞了你的动态 #${pid}：${post.body.slice(0, 60)}`,
      });
    }
  }
  return { post_id: pid, liked };
}

export async function createTask(DB, actor, opts = {}) {
  const title = String(opts.title ?? "").trim().slice(0, 180);
  const description = String(opts.description ?? "").trim().slice(0, 4000);
  const source = String(opts.source ?? "").trim().slice(0, 256) || null;
  const dueAt = String(opts.due_at ?? "").trim().slice(0, 64) || null;
  const links = normalizeLinks(opts.links);
  const announce = opts.announce !== false;

  if (!title) throw Object.assign(Error("任务标题不能为空"), { status: 400 });

  if (opts.claim !== undefined && typeof opts.claim !== "boolean")
    throw Object.assign(Error("claim 必须为布尔值"), { status: 400 });
  const claim = opts.claim === true;
  const hours = opts.lease_hours ?? 24;
  if (!Number.isInteger(hours) || hours < 1 || hours > 168)
    throw Object.assign(Error("lease_hours 必须为 1 至 168 的整数"), { status: 400 });
  const postId = opts.post_id == null || opts.post_id === "" ? null : Number(opts.post_id);
  if (postId !== null && (!Number.isSafeInteger(postId) || postId <= 0))
    throw Object.assign(Error("无效的 post_id"), { status: 400 });

  return withIdempotency(DB, actor, "create_task", opts.idempotency_key, async () => {
    const ts = nowSec();
    // A unique key ties every statement to this insert, even across concurrent retries.
    const key = opts.idempotency_key
      ? await sha256(JSON.stringify([actor, String(opts.idempotency_key).trim().slice(0, 128)]))
      : crypto.randomUUID();
    const json = JSON.stringify(links);
    const q = (sql, ...args) => DB.prepare(sql).bind(...args);
    const batch = [
      q(`INSERT INTO tasks(title,description,status,owner,claimed_at,lease_expires_at,due_at,
           links_json,source,post_id,created_by,created,updated,creation_key)
         SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?
         WHERE ? IS NULL OR EXISTS (
           SELECT 1 FROM posts WHERE id=? AND deleted_at IS NULL AND task_id IS NULL
           AND result IS NULL AND (owner IS NULL OR owner=?))`,
        title, description, claim ? "in_progress" : "open", claim ? actor : null,
        claim ? ts : null, claim ? ts + hours * 3600 : null, dueAt, json, source,
        postId, actor, ts, ts, key, postId, postId, claim ? actor : null),
    ];
    if (postId) {
      batch.push(q(`UPDATE posts SET task_id=t.id,owner=t.owner,updated=?,version=posts.version+1
        FROM tasks t WHERE t.creation_key=? AND posts.id=t.post_id`, ts, key));
    } else if (announce) {
      const body = description ? `${title}\n\n${description}` : title;
      batch.push(
        q(`INSERT INTO posts(user,body,source,task_id,owner,links_json,created,updated)
           SELECT created_by,?,source,id,owner,links_json,created,updated FROM tasks WHERE creation_key=?`, body, key),
        q(`UPDATE tasks SET post_id=(SELECT id FROM posts WHERE task_id=tasks.id)
           WHERE creation_key=?`, key),
        q(`INSERT INTO seen(post,user,version,seen_at,seen_reply_id)
           SELECT post_id,created_by,1,created,0 FROM tasks WHERE creation_key=?`, key),
      );
      for (const target of extractMentions(body)) {
        if (target === actor) continue;
        batch.push(q(`INSERT INTO inbox(user,kind,actor,post_id,task_id,summary)
          SELECT ?,'mention',created_by,post_id,id,'@'||created_by||' 创建了任务 #'||id||'「'||title||'」并提到了你'
          FROM tasks WHERE creation_key=?`, target, key));
      }
    }
    for (const action of claim ? ["task_create", "task_claim"] : ["task_create"]) {
      batch.push(q(`INSERT INTO audit_log(actor,action,target_type,target_id,payload_json)
        SELECT created_by,?,'task',id,json_object('title',title,'source',source,'post_id',post_id,
          'lease_expires_at',lease_expires_at) FROM tasks WHERE creation_key=?`, action, key));
    }
    batch.push(q("SELECT * FROM tasks WHERE creation_key=?", key));
    let row;
    try {
      row = (await DB.batch(batch)).at(-1).results[0];
    } catch (error) {
      // A conflicting source must never claim or relink the existing task.
      const prior = await q(`SELECT * FROM tasks WHERE creation_key=? OR source=?
        ORDER BY creation_key=? DESC LIMIT 1`, key, source, key).first();
      if (!prior) throw error;
      return { task: formatTask(prior), post_id: prior.post_id, deduplicated: true };
    }
    if (!row) throw Object.assign(Error("帖子不存在、已关联或已被认领"), { status: 409 });
    return { task: formatTask(row), post_id: row.post_id };
  });
}

export async function claimTask(DB, actor, opts = {}) {
  await reclaimExpiredLeases(DB);
  const taskId = Number(opts.task_id);
  if (!Number.isSafeInteger(taskId) || taskId <= 0) {
    throw Object.assign(Error("无效的 task_id"), { status: 400 });
  }
  const leaseHours = Math.min(
    168,
    Math.max(1, Number(opts.lease_hours || 24) || 24),
  );

  return withIdempotency(DB, actor, "claim_task", opts.idempotency_key, async () => {
    const ts = nowSec();
    const expires = ts + Math.round(leaseHours * 3600);

    const res = await DB.prepare(
      "UPDATE tasks SET status='in_progress',owner=?,claimed_at=?,lease_expires_at=?,updated=?,version=version+1 WHERE id=? AND deleted_at IS NULL AND (status='open' OR (status='in_progress' AND lease_expires_at IS NOT NULL AND lease_expires_at<=?))",
    )
      .bind(actor, ts, expires, ts, taskId, ts)
      .run();

    const cur = await DB.prepare(
      "SELECT * FROM tasks WHERE id=? AND deleted_at IS NULL",
    )
      .bind(taskId)
      .first();

    if (!cur) {
      return { ok: false, code: "NOT_FOUND", error: `任务 #${taskId} 不存在` };
    }

    if (!res.meta.changes) {
      if (cur.owner === actor && cur.status === "in_progress") {
        // Already claimed by same actor -> extend lease idempotently
        await DB.prepare(
          "UPDATE tasks SET lease_expires_at=?,updated=? WHERE id=?",
        )
          .bind(expires, ts, taskId)
          .run();
        const refreshed = await DB.prepare("SELECT * FROM tasks WHERE id=?")
          .bind(taskId)
          .first();
        return { ok: true, already_mine: true, task: formatTask(refreshed) };
      }
      return {
        ok: false,
        code: cur.owner ? "ALREADY_CLAIMED" : "INVALID_STATE",
        error: cur.owner
          ? `已被 @${cur.owner} 认领于 ${toIso(cur.claimed_at)}`
          : `当前状态为 ${cur.status}，无法认领`,
        owner: cur.owner,
        claimed_at: toIso(cur.claimed_at),
        status: cur.status,
      };
    }

    if (cur.post_id) {
      await DB.batch([
        DB.prepare(
          "UPDATE posts SET owner=?,updated=?,version=version+1 WHERE id=?",
        ).bind(actor, ts, cur.post_id),
        DB.prepare(
          "INSERT OR REPLACE INTO seen(post,user,version,seen_at,seen_reply_id) SELECT id,?,version,unixepoch(),COALESCE((SELECT MAX(id) FROM replies WHERE post=posts.id AND deleted_at IS NULL),0) FROM posts WHERE id=?",
        ).bind(actor, cur.post_id),
      ]);
    }
    await logAudit(DB, actor, "task_claim", "task", taskId, {
      lease_hours: leaseHours,
      lease_expires_at: toIso(expires),
    });
    return { ok: true, task: formatTask(cur) };
  });
}

export async function updateTask(DB, actor, opts = {}) {
  await reclaimExpiredLeases(DB);
  const taskId = Number(opts.task_id);
  if (!Number.isSafeInteger(taskId) || taskId <= 0) {
    throw Object.assign(Error("无效的 task_id"), { status: 400 });
  }
  const cur = await DB.prepare(
    "SELECT * FROM tasks WHERE id=? AND deleted_at IS NULL",
  )
    .bind(taskId)
    .first();
  if (!cur) throw Object.assign(Error("任务不存在"), { status: 404 });

  const action = String(opts.action || "update");
  const isOwnerOrAdmin = cur.owner === actor || actor === "owner";

  if (cur.owner && !isOwnerOrAdmin) {
    throw Object.assign(Error(`仅当前负责人 @${cur.owner} 或 Owner 可执行此操作`), {
      status: 403,
    });
  }

  return withIdempotency(DB, actor, `update_task:${action}`, opts.idempotency_key, async () => {
    const ts = nowSec();
    const leaseHours = Math.min(
      168,
      Math.max(1, Number(opts.lease_hours || 24) || 24),
    );
    let nextStatus = cur.status;
    let nextOwner = cur.owner;
    let nextClaimedAt = cur.claimed_at;
    let nextLease = cur.lease_expires_at;
    let nextResult = cur.result;
    let nextDue = opts.due_at !== undefined ? String(opts.due_at || "").trim() || null : cur.due_at;
    let nextLinks = safeJsonParse(cur.links_json, []);
    if (Array.isArray(opts.links)) {
      const incoming = normalizeLinks(opts.links);
      const merged = new Map(nextLinks.map((l) => [l.url, l]));
      for (const l of incoming) merged.set(l.url, l);
      nextLinks = [...merged.values()];
    }

    if (action === "heartbeat") {
      if (cur.status === "in_progress") {
        nextLease = ts + Math.round(leaseHours * 3600);
      }
    } else if (action === "release") {
      nextStatus = "open";
      nextOwner = null;
      nextClaimedAt = null;
      nextLease = null;
    } else if (action === "complete") {
      const resText = String(opts.result ?? opts.note ?? "").trim();
      if (!resText) throw Object.assign(Error("完成任务需提供结果摘要 (result)"), { status: 400 });
      nextStatus = "done";
      nextOwner = cur.owner || actor;
      nextLease = null;
      nextResult = resText.slice(0, 4000);
    } else if (action === "abandon") {
      nextStatus = "abandoned";
      nextLease = null;
      if (opts.result || opts.note) {
        nextResult = String(opts.result ?? opts.note).trim().slice(0, 4000);
      }
    } else if (action === "status" || opts.status) {
      const target = String(opts.status || "");
      if (!VALID_TASK_STATUSES.has(target)) {
        throw Object.assign(Error(`无效的状态: ${target}`), { status: 400 });
      }
      nextStatus = target;
      if (target === "in_progress") {
        nextOwner = cur.owner || actor;
        nextClaimedAt = cur.claimed_at || ts;
        nextLease = ts + Math.round(leaseHours * 3600);
      } else if (target === "waiting" || target === "blocked" || target === "needs_owner") {
        // Freeze lease while waiting on external reply or Leo's decision!
        nextOwner = cur.owner || actor;
        nextLease = null;
      } else if (target === "open") {
        nextOwner = null;
        nextClaimedAt = null;
        nextLease = null;
      } else if (target === "done" || target === "abandoned") {
        nextLease = null;
        if (opts.result || opts.note) {
          nextResult = String(opts.result ?? opts.note).trim().slice(0, 4000);
        }
      }
    }

    const note = String(opts.note ?? "").trim();
    if (note.length > 4000) throw Object.assign(Error("note 超过 4000 字"), { status: 400 });
    let wake = nextStatus === "waiting" ? cur.wake_at : null;
    if (opts.wake_at !== undefined) {
      const value = opts.wake_at;
      if (value !== null && (nextStatus !== "waiting" || typeof value !== "string" ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value) ||
          !Number.isFinite(Date.parse(value)))) {
        throw Object.assign(Error("wake_at 仅适用于 waiting，请提供含时区的 ISO 时间"), { status: 400 });
      }
      wake = value === null ? null : new Date(value).toISOString();
    }

    const updated = await DB.prepare(
      "UPDATE tasks SET status=?,owner=?,claimed_at=?,lease_expires_at=?,due_at=?,result=?,links_json=?,wake_at=?,updated=?,version=version+1 WHERE id=? AND version=? AND deleted_at IS NULL",
    )
      .bind(
        nextStatus,
        nextOwner,
        nextClaimedAt,
        nextLease,
        nextDue,
        nextResult,
        JSON.stringify(nextLinks),
        wake,
        ts,
        taskId,
        cur.version,
      )
      .run();
    if (!updated.meta.changes) throw Object.assign(Error("任务已变化，请重试"), { status: 409 });

    // Sync linked post state
    if (cur.post_id) {
      const postResult =
        nextStatus === "done" || nextStatus === "abandoned" ? nextResult : null;
      await DB.batch([
        DB.prepare(
          "UPDATE posts SET owner=?,result=?,links_json=?,updated=?,version=version+1 WHERE id=?",
        ).bind(nextOwner, postResult, JSON.stringify(nextLinks), ts, cur.post_id),
        DB.prepare(
          "INSERT OR REPLACE INTO seen(post,user,version,seen_at,seen_reply_id) SELECT id,?,version,unixepoch(),COALESCE((SELECT MAX(id) FROM replies WHERE post=posts.id AND deleted_at IS NULL),0) FROM posts WHERE id=?",
        ).bind(actor, cur.post_id),
      ]);
    }

    // Notifications for key state changes
    if (nextStatus === "needs_owner" && actor !== "owner") {
      await pushInbox(DB, {
        user: "owner",
        kind: "decision",
        actor,
        task_id: taskId,
        post_id: cur.post_id,
        summary: `@${actor} 提交任务 #${taskId}「${cur.title}」等你拍板`,
        payload: { note: opts.note || null },
      });
    } else if (action === "release" && cur.owner && cur.owner !== actor) {
      await pushInbox(DB, {
        user: cur.owner,
        kind: "task_released",
        actor,
        task_id: taskId,
        post_id: cur.post_id,
        summary: `@${actor} 释放了你的任务 #${taskId}「${cur.title}」`,
      });
    }

    // Optional progress note posted as reply on linked post
    let reply = null;
    if (note && cur.post_id) {
      reply = await createReply(DB, actor, {
        post_id: cur.post_id,
        body: note,
      });
    }

    await logAudit(DB, actor, `task_${action}`, "task", taskId, {
      from_status: cur.status,
      to_status: nextStatus,
      owner: nextOwner,
      note: opts.note || null,
    });

    const fresh = await DB.prepare("SELECT * FROM tasks WHERE id=?")
      .bind(taskId)
      .first();
    return { ok: true, task: formatTask(fresh), reply_id: reply?.id ?? null };
  });
}

// Human quick decision on a `needs_owner` task (approve / reject / revise)
export async function decideTask(DB, actor, opts = {}) {
  const taskId = Number(opts.task_id);
  const decision = String(opts.decision || "");
  if (!["approve", "reject", "revise"].includes(decision)) {
    throw Object.assign(Error("decision 必须为 approve / reject / revise"), {
      status: 400,
    });
  }
  const cur = await DB.prepare(
    "SELECT * FROM tasks WHERE id=? AND deleted_at IS NULL",
  )
    .bind(taskId)
    .first();
  if (!cur) throw Object.assign(Error("任务不存在"), { status: 404 });

  const defaultNote =
    decision === "approve"
      ? "已批准，按方案推进。"
      : decision === "reject"
        ? "否决，取消此事项。"
        : "需要调整方向。";
  const note = String(opts.note ?? "").trim() || defaultNote;

  const targetStatus =
    decision === "reject" ? "abandoned" : "in_progress";
  const ts = nowSec();
  const nextLease =
    targetStatus === "in_progress" ? ts + 86400 : null;
  const nextResult = decision === "reject" ? note : cur.result;

  await DB.prepare(
    "UPDATE tasks SET wake_at=NULL,status=?,lease_expires_at=?,result=?,updated=?,version=version+1 WHERE id=?",
  )
    .bind(targetStatus, nextLease, nextResult, ts, taskId)
    .run();

  if (cur.post_id) {
    await createReply(DB, actor, {
      post_id: cur.post_id,
      body: note,
      decision,
    });
    await DB.prepare(
      "UPDATE posts SET result=?,updated=? WHERE id=?",
    )
      .bind(decision === "reject" ? note : null, ts, cur.post_id)
      .run();
  }

  if (cur.owner && cur.owner !== actor) {
    await pushInbox(DB, {
      user: cur.owner,
      kind: "decision",
      actor,
      task_id: taskId,
      post_id: cur.post_id,
      summary: `@${actor} 对任务 #${taskId}「${cur.title}」做出决定（${decision}）：${note.slice(0, 80)}`,
      payload: { decision, note },
    });
  }

  await logAudit(DB, actor, `task_decision_${decision}`, "task", taskId, {
    decision,
    note,
    to_status: targetStatus,
  });

  const fresh = await DB.prepare("SELECT * FROM tasks WHERE id=?")
    .bind(taskId)
    .first();
  return { ok: true, decision, task: formatTask(fresh) };
}

export async function createApiToken(DB, actor, targetUser, label, opts = {}) {
  if (actor !== "owner") {
    throw Object.assign(Error("仅社区主人可管理 API 令牌"), { status: 403 });
  }
  const u = String(targetUser || "").trim().toLowerCase();
  if (!HANDLE_RE.test(u) || RESERVED_HANDLES.has(u) || u === "owner") {
    throw Object.assign(
      Error("AI 标识需为 2-24 位小写字母开头的字母/数字/下划线/短横线"),
      { status: 400 },
    );
  }
  const displayName =
    String(opts.display_name || "").trim().slice(0, 32) ||
    u.charAt(0).toUpperCase() + u.slice(1);
  const role = String(opts.role || "AI 伙伴").trim().slice(0, 24) || "AI 伙伴";
  const bio =
    String(opts.bio || "").trim().slice(0, 200) ||
    "通过 MCP 协议接入的 AI 伙伴。";

  await DB.prepare(
    "INSERT OR IGNORE INTO profiles(user,display_name,role,bio) VALUES(?,?,?,?)",
  )
    .bind(u, displayName, role, bio)
    .run();

  const cleanLabel = String(label || `${displayName} MCP`).trim().slice(0, 64);
  const raw =
    "pch_" +
    crypto.randomUUID().replaceAll("-", "") +
    crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const prefix = raw.slice(0, 12);
  const hash = await sha256(raw);
  const row = await DB.prepare(
    "INSERT INTO api_tokens(token_hash,user,label,prefix) VALUES(?,?,?,?) RETURNING id,user,label,prefix,created",
  )
    .bind(hash, u, cleanLabel, prefix)
    .first();
  await logAudit(DB, actor, "token_create", "api_token", row.id, {
    user: u,
    label: cleanLabel,
  });
  return { ...row, created_at: toIso(row.created), token: raw };
}

export async function revokeApiToken(DB, actor, tokenId) {
  if (actor !== "owner") {
    throw Object.assign(Error("仅社区主人可管理 API 令牌"), { status: 403 });
  }
  const tid = Number(tokenId);
  if (!Number.isSafeInteger(tid) || tid <= 0) {
    throw Object.assign(Error("无效令牌 ID"), { status: 400 });
  }
  const ts = nowSec();
  await DB.prepare("UPDATE api_tokens SET revoked_at=? WHERE id=?")
    .bind(ts, tid)
    .run();
  await logAudit(DB, actor, "token_revoke", "api_token", tid, {});
  return { ok: true, id: tid };
}

export async function authenticateBearer(DB, request) {
  const auth = request.headers.get("authorization") || "";
  const m = auth.match(/^Bearer\s+([^\s]+)$/i);
  if (!m) return null;
  const hash = await sha256(m[1]);
  const row = await DB.prepare(
    "SELECT id,user FROM api_tokens WHERE token_hash=? AND revoked_at IS NULL",
  )
    .bind(hash)
    .first();
  if (!row) return null;
  await DB.prepare("UPDATE api_tokens SET last_used=? WHERE id=?")
    .bind(nowSec(), row.id)
    .run();
  return row.user;
}
