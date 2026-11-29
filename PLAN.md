# Roadmap

The site works for Gines. The plan is to make every figure verifiable and to let anyone run it
for their own town, with a hosted option for those who'd rather not.

1. **Open source (done).** AGPL-3.0 code, CC BY 4.0 derived data, deployed commit in the footer
   and `/api/status`, deploys only from published commits, how-to-replicate guide in the README.
2. **Provenance on every page.** A "Procedencia" box per document (source URL, fetch time, SHA-256,
   model and prompt version), a methods page, `npm run replicar -- <id>` to re-run the extraction
   on an archived copy, weekly data exports mirrored outside Cloudflare.
3. **Any town.** One config file per instance (`instancias/<town>.toml`) and source adapters:
   Gestiona e-office (board, transparency section), provincial bulletin (one reader per province;
   Sevilla done), CONPREL (national), PLACSP (national). A setup script; a second town to prove it.
4. **Hosted instances.** The same code and one Worker per town, deployed from CI per config file,
   so the hosted version is verifiably the public code. Workers for Platforms once there are many.

Open design question before step 3: retention and removal of notices that name private
individuals (GDPR), built into the product rather than left to each operator.
