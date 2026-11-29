---
trigger: always_on
---
# Mobile-First Accounting UI & Media Rules (Club AKL)

- ALWAYS design mobile-first and verify layout resilience at `360px` viewport width using a clean, minimalist monochrome palette with full dark-mode support.
- ALWAYS wrap accounting tables (jurnal umum, buku besar, neraca saldo, neraca lajur, laporan keuangan) inside an `overflow-x-auto` container so horizontal scrolling never breaks page width.
- ALWAYS apply `tabular-nums` (`font-variant-numeric: tabular-nums`) and right-alignment (`text-right`) to all currency/Rupiah, Debit, and Kredit columns so numeric columns align vertically.
- NEVER render blank empty states during initial data fetches; always pair async data blocks with matching monochrome skeleton loaders.
- NEVER host raw `.mp4` video files in static hosting/Vercel storage. Use responsive (`aspect-video`) lazy-loaded embeds (e.g., YouTube Unlisted) and treat PDFs as secondary download actions alongside responsive HTML/Markdown reading content.
