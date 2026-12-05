<p align="center">
  <img src="apps/web/public/assets/kortex/cover.svg" alt="Kortex — Repetição Espaçada & FSRS" width="100%" />
</p>

# Kortex — Repetição Espaçada & FSRS (Self-Hosted)

Plataforma pessoal multiplataforma de repetição espaçada construída em TypeScript (Web PWA + Desktop Tauri v2 + Android Capacitor + API Node 24/SQLite), equipada com o motor **FSRS (`ts-fsrs`)**, agendador compatível com Anki v3, importação/exportação `.apkg` (incluindo `anki21b` com Zstandard + Protobuf) e sincronização **Offline-First** em servidor próprio.

---

## Principais Recursos

- **Motor FSRS & Agendador v3 (`@kortex/shared`)**:
  - FSRS-5/6 com pesos customizáveis, retenção configurável (75%–97%), intervalo mínimo/máximo, *Easy Days*, *burying* de irmãos, detecção de *leeches* e *Undo* instantâneo.
  - Renderização isolada em **Shadow DOM** com suporte a **Cloze** (`{{c1::...::dica}}`), digitação com diff (`{{type:...}}`), **Image Occlusion**, áudio (`[sound:...]`), TTS (`{{tts ...}}`), Furigana/Kanji/Kana e LaTeX leve.
- **Interface Personalizável**:
  - **3 layouts**: **Kortex Classic** (Bento Grid organizável), **Kome** (editorial minimalista + maturidade) e **Shima** (ilha flutuante).
  - **31 temas oficiais** (incluindo o tema assinatura **Kortex**, *Tokyo Drift*, *Catppuccin*, *Dracula*, *Nord*, *Rosé Pine*, *Everforest* e mais) com modo Claro/Escuro, Glassmorphism e suporte a temas customizados (`.kortex.json` / `.onigiri`).
- **Importação e Exportação `.apkg` Universal**:
  - Compatível com pacotes `.apkg` legados (`collection.anki2` / `anki21`) e modernos (`collection.anki21b` Zstd + Protobuf).
  - Upload em blocos de **10 MB** com limites de integridade anti-zip-bomb, compatível com **Cloudflare Tunnel**, **Nginx** e **Caddy**.
  - Exportação `.apkg` incluindo histórico de revisões (`revlog`) e mídia filtrada por baralho.
- **Offline-First Real + Servidor Dedicado**:
  - Armazenamento local em **IndexedDB (`Dexie`)**, cache offline de mídia com limite configurável e sincronização por delta (`USN`) com detecção de conflitos.
  - Backups automáticos consistentes (`VACUUM INTO` + `tar` + `zstd` verificado) e script dedicado de restauração (`kortex-restore`).
- **Ferramentas de Estudo & Social**:
  - **Heatmap de 53 semanas**, **12 gráficos de estatísticas**, **Navegador de Cartões** com sintaxe de busca Anki, **Prep Station** (metas para provas), **Notas Hashi**, **Pomodoro Global**, compartilhamento de baralhos por link e perfil/amigos.

---

## Arquitetura do Monorepo

```text
.
├── packages/shared   # @kortex/shared — FSRS, agendador v3, templates, busca, stats, i18n, temas
├── apps/server       # @kortex/server — Fastify + node:sqlite (Node 24), sync delta, APKG, social
├── apps/web          # @kortex/web    — React 19 + Vite 6 + Tailwind v4 + PWA (Workbox)
├── apps/desktop      # @kortex/desktop — Wrapper nativo Tauri v2 (Windows / macOS / Linux)
├── apps/mobile       # @kortex/mobile  — Wrapper nativo Capacitor (Android / iOS)
└── docker/           # Dockerfile multi-stage non-root, docker-compose, backup.sh, restore.sh
```

---

## Desenvolvimento Local

Requisitos: **Node.js >= 24** e **pnpm >= 12**.

```bash
pnpm install
pnpm dev
```

- **Frontend Web/PWA**: `http://localhost:5173`
- **API & Sync Server**: `http://localhost:3080`
- **Build completo**: `pnpm build`
- **Typecheck**: `pnpm typecheck`
- **Testes automatizados**: `pnpm test`

> Em desenvolvimento local (`NODE_ENV !== 'production'`), o servidor cria um usuário inicial `admin` (senha padrão de dev definida por `KORTEX_ADMIN_PASSWORD`, com fallback apenas local). Em produção, `KORTEX_JWT_SECRET` (mínimo 32 caracteres) e `KORTEX_ADMIN_PASSWORD` são obrigatórios — o servidor recusa iniciar sem segredos fortes.

---

## Deploy em Servidor Dedicado (Docker)

1. Copie e configure o arquivo de variáveis de ambiente:
   ```bash
   cd docker
   cp .env.example .env
   ```
2. Gere um `KORTEX_JWT_SECRET` seguro e edite `docker/.env`:
   ```bash
   openssl rand -hex 48
   ```
   Preencha `KORTEX_JWT_SECRET`, `KORTEX_ADMIN_PASSWORD`, `KORTEX_ALLOWED_ORIGINS` e, se usar SSO com Orizn Academy / LearnHouse, `LEARNHOUSE_INTERNAL_URL` e `LEARNHOUSE_PUBLIC_URL`.
3. Suba os containers (`kortex-server` + `kortex-backup`):
   ```bash
   docker compose up -d --build
   ```
4. Conecte seu proxy reverso (**Caddy**, **Nginx** ou **Cloudflare Tunnel**) apontando para `http://127.0.0.1:3080` (ou `http://kortex-server:3080` na mesma rede Docker).
5. **Backups e Restauração**:
   - Snapshots automáticos são gravados diariamente em `/data/backups/kortex-full-YYYYMMDD-HHMMSS.tar.zst` com verificação `zstd -t` e retenção segura.
   - Para executar um backup manual agora:
     ```bash
     docker exec kortex-server kortex-backup
     ```
   - Para restaurar um snapshot (com o servidor parado):
     ```bash
     docker compose stop kortex
     docker compose run --rm --entrypoint /bin/sh kortex -c "kortex-restore /data/backups/kortex-full-XXXXXXXX-XXXXXX.tar.zst"
     docker compose start kortex
     ```

> **Compatibilidade com instalações antigas (`Omusubi`)**: o servidor detecta automaticamente `omusubi.sqlite` caso exista em `/data` e aceita variáveis `OMUSUBI_*` como fallback para `KORTEX_*`.

---

## Apps Nativos (Desktop & Android)

### PWA (Imediato no PC, Android e iOS)
Acesse o domínio do seu servidor pelo Chrome, Edge ou Safari e clique em **Instalar aplicativo / Adicionar à Tela de Início**.

### Android (Capacitor)
```bash
pnpm --filter @kortex/shared build
pnpm --filter @kortex/web build
cd apps/mobile
npx cap add android
npx cap sync android
npx cap open android
```

### Desktop (Tauri v2 — Windows, macOS & Linux)
*(Requer [Rust / rustup](https://rustup.rs/))*
```bash
pnpm desktop:build
```

---

## Licença e Créditos

Distribuído sob a licença **GNU GPL-3.0** — veja [LICENSE](LICENSE).

- Algoritmo de repetição espaçada alimentado por [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs).
- Layouts e temas inspirados no ecossistema open-source do Anki e da comunidade Onigiri.
