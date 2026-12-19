# Samuel Girma — Portfolio & CV

Personal portfolio and resume built with **Astro**, **TypeScript**, and **Tailwind CSS v4**, featuring dark/light theming, 2D flickering-grid & halftone dot-matrix canvases, interactive engineering drawers (Emebet Academy 4-Way RBAC Diff & HUKM 7-Step RAG Pipeline), live GitHub contribution history, an AI concierge powered by NVIDIA NIM (`nvidia/nemotron-3.5-super-vl-120b-a12b`), and a single-source-of-truth clickable PDF CV.

## Architecture

- **Single Source of Truth:** `src/data/profile.json` powers the website UI, JSON-LD `Person` schema, server-side AI concierge prompt (`api/chat.ts`), and print-ready `/cv` route (`public/cv.pdf`).
- **Fonts:** Self-hosted SIL OFL variable fonts (`@fontsource-variable/geist` & `@fontsource-variable/geist-mono`).
- **Hardened AI Edge Proxy:** `api/chat.ts` validates message structure, locks CORS to canonical origins, builds the system prompt strictly server-side, enforces per-IP rate limiting, and stores zero visitor chat logs.

## Commands

```bash
npm install
npm run dev          # Local dev server (http://localhost:4321)
npm run build        # Production static build -> dist/
npm run generate:cv  # Regenerate clickable public/cv.pdf from dist/cv.html
```

## Environment Variables (Vercel)

Set the following in your Vercel Project Settings (never commit secrets):

- `NVIDIA_API_KEY` — NVIDIA NIM API key used by `api/chat.ts` (`nvidia/nemotron-3.5-super-vl-120b-a12b`).

## Contact

- **Email:** samuelgirmakebenessa@gmail.com
- **LinkedIn:** [linkedin.com/in/samuel-girma](https://linkedin.com/in/samuel-girma)
- **GitHub:** [github.com/Samuel-Girma07](https://github.com/Samuel-Girma07)
- **Website:** [samuelgirmak.vercel.app](https://samuelgirmak.vercel.app)

## License

MIT — see [LICENSE](LICENSE).
