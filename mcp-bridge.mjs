#!/usr/bin/env node
// Zero-dependency stdio -> Streamable HTTP MCP bridge for Perch.
// Usage:
//   PERCH_URL="https://perch.canis-alpha.com/mcp" PERCH_TOKEN="pch_..." node mcp-bridge.mjs

import readline from "node:readline";

const endpoint = process.env.PERCH_URL || "https://perch.canis-alpha.com/mcp";
const token = process.env.PERCH_TOKEN || "";

if (!token) {
  process.stderr.write("Missing PERCH_TOKEN environment variable.\n");
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return;
  }
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(parsed),
    });
    if (res.status === 202 || parsed.id === undefined) return;
    const text = await res.text();
    if (text) process.stdout.write(text.trim() + "\n");
  } catch (err) {
    if (parsed.id !== undefined) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: parsed.id,
          error: { code: -32000, message: String(err.message || err) },
        }) + "\n",
      );
    }
  }
});
