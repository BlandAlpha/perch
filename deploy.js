import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
const dir = resolve(".production");
mkdirSync(dir, { recursive: true });
const config = dir + "/wrangler.jsonc";
const run = (...args) =>
  execFileSync(resolve("node_modules/.bin/wrangler"), args, {
    cwd: dir,
    stdio: "inherit",
    env: { ...process.env, CI: "true" },
  });
if (!existsSync("accounts.sql")) throw Error("请先完成本地初始化");
const nameFile = dir + "/name";
if (!existsSync(nameFile))
  writeFileSync(nameFile, "perch-" + randomBytes(4).toString("hex"));
const name = readFileSync(nameFile, "utf8").trim();
for (const f of ["public", "functions"])
  cpSync(f, dir + "/" + f, { recursive: true });
if (!existsSync(config)) {
  const cfg = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  cfg.name = name;
  cfg.d1_databases = [];
  writeFileSync(config, JSON.stringify(cfg, null, 2));
}
const cfg = JSON.parse(readFileSync(config, "utf8"));
if (!cfg.d1_databases.length)
  run("d1", "create", name, "--binding", "DB", "--update-config");
if (!readFileSync(config, "utf8").includes('"DB"'))
  throw Error("请核对 D1 绑定");
for (const f of ["schema.sql", "accounts.sql"])
  run("d1", "execute", "DB", "--remote", "--file", resolve(f), "--yes");
if (!existsSync(dir + "/created")) {
  run("pages", "project", "create", name, "--production-branch", "main");
  writeFileSync(dir + "/created", name);
}
run("pages", "deploy", "public", "--project-name", name, "--branch", "main");
