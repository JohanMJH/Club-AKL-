import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "UNAUTHORIZED", message: "Token sesi autentikasi wajib disertakan." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false }
  });

  const url = new URL(req.url);

  try {
    // GET /api/quiz/daily -> Mengambil soal TANPA kunci jawaban (correctAnswer/correct_option) & TANPA pembahasan!
    if (req.method === "GET") {
      const autostart = url.searchParams.get("autostart") === "true";
      const { data, error } = await supabaseUser.rpc("get_or_start_daily_quiz", {
        p_autostart: autostart
      });

      if (error) {
        return jsonResponse({ error: "QUIZ_FETCH_FAILED", message: error.message }, 403);
      }
      return jsonResponse(data, 200);
    }

    // POST /api/quiz/submit -> Menilai jawaban di server, menghitung XP & Streak WIB secara atomik + idempoten
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      const action = body?.action || "submit";

      if (action === "draft") {
        const { data, error } = await supabaseUser.rpc("save_quiz_draft_answers", {
          p_answers: body?.answers || {}
        });
        if (error) return jsonResponse({ error: "DRAFT_SAVE_FAILED", message: error.message }, 400);
        return jsonResponse(data, 200);
      }

      const { data, error } = await supabaseUser.rpc("submit_daily_quiz", {
        p_answers: body?.answers || {}
      });

      if (error) {
        return jsonResponse({ error: "QUIZ_SUBMIT_FAILED", message: error.message }, 400);
      }
      return jsonResponse(data, 200);
    }

    return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);
  } catch (err) {
    return jsonResponse(
      { error: "INTERNAL_QUIZ_ERROR", message: err instanceof Error ? err.message : "Kesalahan server kuis." },
      500
    );
  }
});
