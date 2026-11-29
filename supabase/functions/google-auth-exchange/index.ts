import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const GOOGLE_CLIENT_ID =
  Deno.env.get("GOOGLE_CLIENT_ID") ||
  "181275742183-o2um5iuje9cullf1sdn3j2unacl5ilev.apps.googleusercontent.com";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);
  }

  try {
    const payload = await req.json();
    const accessToken = typeof payload?.access_token === "string" ? payload.access_token.trim() : "";
    const idToken = typeof payload?.id_token === "string" ? payload.id_token.trim() : "";
    const loginIntent = payload?.login_intent === "admin" ? "admin" : "student";

    if (!accessToken && !idToken) {
      return jsonResponse({ error: "MISSING_GOOGLE_TOKEN", message: "Token Google tidak ditemukan." }, 400);
    }

    let cleanEmail = "";
    let fullName = "";
    let avatarUrl = "";
    let googleSub = "";

    if (accessToken) {
      const [tokenInfoRes, userInfoRes] = await Promise.all([
        fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`),
        fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
          headers: { Authorization: `Bearer ${accessToken}` }
        })
      ]);

      if (!tokenInfoRes.ok || !userInfoRes.ok) {
        return jsonResponse({ error: "INVALID_GOOGLE_TOKEN", message: "Token Google OAuth tidak valid atau kedaluwarsa." }, 401);
      }

      const tokenInfo = await tokenInfoRes.json();
      const userInfo = await userInfoRes.json();

      if (tokenInfo.aud !== GOOGLE_CLIENT_ID && tokenInfo.azp !== GOOGLE_CLIENT_ID) {
        return jsonResponse({ error: "CLIENT_ID_MISMATCH", message: "Audience token Google tidak sesuai dengan aplikasi Club AKL." }, 401);
      }

      if (!userInfo.email || userInfo.email_verified !== true) {
        return jsonResponse({ error: "UNVERIFIED_EMAIL", message: "Email Google belum terverifikasi." }, 401);
      }

      cleanEmail = String(userInfo.email).toLowerCase().trim();
      fullName = String(userInfo.name || cleanEmail.split("@")[0]).trim();
      avatarUrl = String(userInfo.picture || "");
      googleSub = String(userInfo.sub || "");
    } else {
      const idInfoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
      if (!idInfoRes.ok) {
        return jsonResponse({ error: "INVALID_ID_TOKEN", message: "ID Token Google tidak valid." }, 401);
      }
      const idInfo = await idInfoRes.json();
      if (idInfo.aud !== GOOGLE_CLIENT_ID) {
        return jsonResponse({ error: "CLIENT_ID_MISMATCH", message: "Audience ID Token Google tidak sesuai." }, 401);
      }
      if (!idInfo.email || (idInfo.email_verified !== true && idInfo.email_verified !== "true")) {
        return jsonResponse({ error: "UNVERIFIED_EMAIL", message: "Email Google belum terverifikasi." }, 401);
      }
      cleanEmail = String(idInfo.email).toLowerCase().trim();
      fullName = String(idInfo.name || cleanEmail.split("@")[0]).trim();
      avatarUrl = String(idInfo.picture || "");
      googleSub = String(idInfo.sub || "");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    // Cek whitelist admin dari environment variable ADMIN_EMAILS maupun tabel privat database
    const envAdmins = (Deno.env.get("ADMIN_EMAILS") || "")
      .split(",")
      .map((s) => s.toLowerCase().trim())
      .filter(Boolean);

    const { data: dbAdminFlag } = await supabaseAdmin.rpc("is_email_admin_service", {
      p_email: cleanEmail
    });

    const isWhitelistedAdmin = envAdmins.includes(cleanEmail) || dbAdminFlag === true;

    if (loginIntent === "admin" && !isWhitelistedAdmin) {
      return jsonResponse(
        {
          error: "FORBIDDEN_NOT_ADMIN",
          message: "Akses Ditolak (403): Email Google ini tidak terdaftar dalam whitelist Admin Club AKL."
        },
        403
      );
    }

    const assignedRole: "admin" | "student" = isWhitelistedAdmin ? "admin" : "student";

    // Terbitkan token_hash satu-kali-pakai untuk ditukar menjadi sesi JWT Supabase resmi (auth.uid())
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email: cleanEmail,
      options: {
        data: {
          full_name: fullName,
          avatar_url: avatarUrl,
          sub: googleSub
        }
      }
    });

    if (linkError || !linkData?.properties?.hashed_token || !linkData?.user?.id) {
      return jsonResponse(
        { error: "SESSION_ISSUE_FAILED", message: linkError?.message || "Gagal menerbitkan sesi autentikasi server." },
        500
      );
    }

    const authUserId = linkData.user.id;

    // Pastikan baris public.users tersinkron dengan UUID auth.users tanpa menghapus progres XP/Streak lama
    const { data: existingProfile } = await supabaseAdmin
      .from("users")
      .select("id, is_onboarded")
      .eq("email", cleanEmail)
      .maybeSingle();

    if (existingProfile) {
      await supabaseAdmin
        .from("users")
        .update({
          id: authUserId,
          google_id: googleSub || authUserId,
          full_name: fullName,
          avatar_url: avatarUrl || null,
          role: assignedRole,
          is_onboarded: assignedRole === "admin" ? true : existingProfile.is_onboarded
        })
        .eq("email", cleanEmail);
    } else {
      await supabaseAdmin.from("users").insert({
        id: authUserId,
        google_id: googleSub || authUserId,
        email: cleanEmail,
        full_name: fullName,
        avatar_url: avatarUrl || null,
        role: assignedRole,
        grade: assignedRole === "admin" ? "XII" : "X",
        is_onboarded: assignedRole === "admin"
      });
    }

    return jsonResponse({
      token_hash: linkData.properties.hashed_token,
      email: cleanEmail,
      role: assignedRole
    });
  } catch (err) {
    return jsonResponse(
      { error: "INTERNAL_AUTH_ERROR", message: err instanceof Error ? err.message : "Terjadi kesalahan server." },
      500
    );
  }
});
