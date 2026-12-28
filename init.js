import { randomBytes, createHash } from "node:crypto";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
if (existsSync("accounts.sql")) throw Error("已有账号");
mkdirSync("../private", { recursive: true, mode: 0o700 });
let sql = "";
for (let user of ["owner", "dot", "muse"]) {
  let password = randomBytes(24).toString("base64url");
  writeFileSync(
    "../private/" + user + ".txt",
    "Agora\n用户名 " + user + "\n密码 " + password + "\n",
    { mode: 0o600, flag: "wx" },
  );
  sql +=
    "INSERT OR IGNORE INTO users VALUES ('" +
    user +
    "','" +
    createHash("sha256").update(password).digest("hex") +
    "');\n";
}
writeFileSync("accounts.sql", sql, { mode: 0o600 });
