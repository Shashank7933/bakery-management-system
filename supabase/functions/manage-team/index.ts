import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED_ROLES = new Set([
  "owner",
  "admin",
  "general_manager",
  "counter_manager",
  "kitchen_manager",
  "pantry_manager",
  "quality_manager",
  "accounts_manager",
  "delivery_manager",
  "staff",
]);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: "Server configuration missing" }, 500);
  }

  if (!token) {
    return json({ error: "Missing authorization token" }, 401);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userRes, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !userRes?.user) {
    return json({ error: "Invalid session" }, 401);
  }

  const callerId = userRes.user.id;
  const { data: callerProfile, error: profErr } = await admin
    .from("profiles")
    .select("role")
    .eq("id", callerId)
    .maybeSingle();

  const callerRole = callerProfile?.role;
  if (profErr || (callerRole !== "owner" && callerRole !== "admin")) {
    return json({ error: "Only the Owner or Main Admin can manage team members" }, 403);
  }

  const isCallerOwner = callerRole === "owner";

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const action = String(body.action ?? "");

  if (action === "list") {
    const [{ data: usersPage, error: listErr }, { data: profiles, error: pErr }] =
      await Promise.all([
        admin.auth.admin.listUsers({ perPage: 200 }),
        admin.from("profiles").select("id, full_name, role"),
      ]);

    if (listErr || pErr) {
      return json({ error: listErr?.message ?? pErr?.message ?? "Failed to list team" }, 500);
    }

    const emailById = new Map<string, { email: string; created_at: string }>();
    for (const u of usersPage?.users ?? []) {
      emailById.set(u.id, { email: u.email ?? "", created_at: u.created_at });
    }

    const members = (profiles ?? []).map((p) => {
      const authInfo = emailById.get(p.id);
      return {
        id: p.id,
        full_name: p.full_name,
        role: p.role,
        email: authInfo?.email ?? "",
        created_at: authInfo?.created_at ?? null,
      };
    });

    return json({ members });
  }

  if (action === "create") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const fullName = String(body.full_name ?? "").trim();
    const role = String(body.role ?? "staff");

    if (!email || !email.includes("@")) {
      return json({ error: "Enter a valid email address" }, 400);
    }
    if (password.length < 8) {
      return json({ error: "Password must be at least 8 characters" }, 400);
    }
    if (!ALLOWED_ROLES.has(role)) {
      return json({ error: "Invalid role" }, 400);
    }
    if (!isCallerOwner && role === "owner") {
      return json({ error: "Only the Owner can create Owner accounts" }, 403);
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName || null },
    });

    if (createErr || !created?.user) {
      return json({ error: createErr?.message ?? "Could not create user" }, 400);
    }

    const { error: upsertErr } = await admin.from("profiles").upsert({
      id: created.user.id,
      full_name: fullName || null,
      role,
    });

    if (upsertErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return json({ error: upsertErr.message }, 500);
    }

    return json({
      member: {
        id: created.user.id,
        email: created.user.email ?? email,
        full_name: fullName || null,
        role,
        created_at: created.user.created_at,
      },
    });
  }

  if (action === "update") {
    const targetId = String(body.id ?? "").trim();
    const fullName = body.full_name !== undefined ? String(body.full_name).trim() : undefined;
    const role = body.role !== undefined ? String(body.role) : undefined;

    if (!targetId) {
      return json({ error: "Missing member id" }, 400);
    }
    if (role !== undefined && !ALLOWED_ROLES.has(role)) {
      return json({ error: "Invalid role" }, 400);
    }

    const { data: targetProfile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", targetId)
      .maybeSingle();

    if (!isCallerOwner && (targetProfile?.role === "owner" || role === "owner")) {
      return json({ error: "Only the Owner can modify or assign Owner accounts" }, 403);
    }
    if (targetId === callerId && role !== undefined && role !== callerRole) {
      return json({ error: "You cannot change your own role" }, 400);
    }

    const updateFields: Record<string, string | null> = {};
    if (fullName !== undefined) updateFields.full_name = fullName || null;
    if (role !== undefined) updateFields.role = role;

    const { error: updErr } = await admin
      .from("profiles")
      .update(updateFields)
      .eq("id", targetId);

    if (updErr) {
      return json({ error: updErr.message }, 500);
    }

    return json({ ok: true });
  }

  if (action === "delete") {
    const targetId = String(body.id ?? "").trim();
    if (!targetId) {
      return json({ error: "Missing member id" }, 400);
    }
    if (targetId === callerId) {
      return json({ error: "You cannot remove your own account" }, 400);
    }

    const { data: targetProfile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", targetId)
      .maybeSingle();

    if (!isCallerOwner && targetProfile?.role === "owner") {
      return json({ error: "Only the Owner can remove Owner accounts" }, 403);
    }

    const { error: delErr } = await admin.auth.admin.deleteUser(targetId);
    if (delErr) {
      return json({ error: delErr.message }, 500);
    }

    return json({ ok: true });
  }

  return json({ error: "Unknown action" }, 400);
});
