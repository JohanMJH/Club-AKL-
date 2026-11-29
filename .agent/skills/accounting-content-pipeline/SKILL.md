---
name: accounting-content-pipeline
description: Standard workflow for building or updating the Admin CMS Parser, accounting learning modules, adaptive video embeds, and material-to-quiz bridges.
---
# Accounting Content Pipeline Standards

Follow these steps whenever modifying the Admin CMS Parser, Material schema, or Learning Material views:

1. **Dual-Format Module Storage:**
   - Parse uploaded Word (`.docx`) or PDF modules into clean, mobile-readable Markdown/HTML as the primary reading view inside the app.
   - Store and expose the original PDF URL strictly as a secondary action button (`Unduh PDF / Cetak`).
2. **Accounting Table Rendering:**
   - Render extracted accounting tables (Jurnal Umum, Buku Besar, Neraca Lajur, Laporan Keuangan) as semantic `<table>` elements inside an `overflow-x-auto` wrapper.
   - Apply `tabular-nums` and right alignment to all numeric columns (Debit, Kredit, Saldo, Nominal).
3. **Adaptive Video Embed:**
   - Accept optional YouTube (Unlisted) URLs, extract the video ID safely, and render a privacy-enhanced (`youtube-nocookie.com`) iframe with `loading="lazy"` and responsive `aspect-video` sizing.
   - Reject or warn against direct `.mp4` uploads to static app storage.
4. **Material-to-Quiz Bridge:**
   - Every module detail page MUST conclude with a clear primary CTA button (`Latihan Soal Topik Ini`) linking directly to the quiz screen pre-filtered by that module's `topic_id` / `chapter_id`.
