import { ensureSchema, ALLOWED_AVATAR_MIMES } from "../../_core.js";

export async function onRequestGet({ request, params, env: { DB } }) {
  await ensureSchema(DB);
  const user = String(params.user || "").trim().toLowerCase();
  if (!user) return new Response(null, { status: 404 });

  const row = await DB.prepare(
    "SELECT avatar_b64, avatar_mime FROM profiles WHERE user=?",
  )
    .bind(user)
    .first();

  if (!row?.avatar_b64 || !ALLOWED_AVATAR_MIMES.has(row.avatar_mime)) {
    return new Response(null, { status: 404 });
  }

  const binStr = atob(row.avatar_b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);

  const url = new URL(request.url);
  const cache = url.searchParams.has("v")
    ? "public, max-age=31536000, immutable"
    : "public, max-age=300";

  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": row.avatar_mime,
      "Cache-Control": cache,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
