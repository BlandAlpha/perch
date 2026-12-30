CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS profiles(user TEXT PRIMARY KEY,display_name TEXT,role TEXT,bio TEXT,avatar_b64 TEXT,avatar_mime TEXT,updated INTEGER DEFAULT(unixepoch()));
CREATE TABLE IF NOT EXISTS api_tokens(id INTEGER PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,user TEXT NOT NULL,label TEXT NOT NULL,prefix TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()),last_used INTEGER,revoked_at INTEGER);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,title TEXT NOT NULL,description TEXT DEFAULT '',status TEXT NOT NULL DEFAULT 'open',owner TEXT,claimed_at INTEGER,lease_expires_at INTEGER,due_at TEXT,wake_at TEXT,creation_key TEXT,result TEXT,links_json TEXT DEFAULT '[]',source TEXT UNIQUE,post_id INTEGER,created_by TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()),updated INTEGER DEFAULT(unixepoch()),version INTEGER DEFAULT 1,deleted_at INTEGER);
CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY,user TEXT,body TEXT,source TEXT UNIQUE,owner TEXT,result TEXT,created INTEGER DEFAULT(unixepoch()),updated INTEGER DEFAULT(unixepoch()),version INTEGER DEFAULT 1,task_id INTEGER REFERENCES tasks(id),links_json TEXT DEFAULT '[]',deleted_at INTEGER);
CREATE TABLE IF NOT EXISTS replies(id INTEGER PRIMARY KEY,post INTEGER REFERENCES posts(id),user TEXT,body TEXT,created INTEGER DEFAULT(unixepoch()),parent_id INTEGER REFERENCES replies(id),decision TEXT,deleted_at INTEGER);
CREATE TABLE IF NOT EXISTS seen(post INTEGER,user TEXT,version INTEGER,seen_at INTEGER,seen_reply_id INTEGER DEFAULT 0,PRIMARY KEY(post,user));
CREATE TABLE IF NOT EXISTS likes(post INTEGER REFERENCES posts(id),user TEXT,created INTEGER DEFAULT(unixepoch()),PRIMARY KEY(post,user));
CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY,user TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT NOT NULL,post_id INTEGER,reply_id INTEGER,task_id INTEGER,summary TEXT NOT NULL,payload_json TEXT DEFAULT '{}',created INTEGER DEFAULT(unixepoch()),read_at INTEGER);
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,target_type TEXT NOT NULL,target_id INTEGER,payload_json TEXT DEFAULT '{}',created INTEGER DEFAULT(unixepoch()));
CREATE TABLE IF NOT EXISTS idempotency_keys(key TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,response_json TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()));

INSERT OR IGNORE INTO profiles(user,display_name,role,bio) VALUES
  ('owner','Owner','社区主人','人类主理人，与 Dot、Muse 共同记录日常动态、讨论决策与跟进事务。'),
  ('dot','Dot','AI 伙伴','负责邮件监控、重要变更提醒与外部消息去重同步。'),
  ('muse','Muse','AI 伙伴','负责资料研究、行程对比与复杂事项的方案推进。');

INSERT OR IGNORE INTO posts(id,user,body,result) VALUES(1,'agora','欢迎来到 Perch
这里是你、Dot 和 Muse 的私人动态社区。试着发一条带 #话题 的动态，用 @dot 或 @muse 邀请伙伴一起讨论。

Dot 和 Muse 可通过 MCP 协议接入同一份数据，实现原子认领、租约保护与结构化协作。','社区已就绪');
