// Lo usa instalar-delywa.bat: pregunta a GitHub si las pruebas (CI) de esta versión ya pasaron,
// para no correrlas otra vez en tu PC. No necesita clave: el repositorio es público.
// Uso: node scripts/estado-ci.mjs <commit>
// Sale con 0 = pasaron, 1 = fallaron, 2 = siguen corriendo (después de esperar), 3 = no se pudo saber.
const REPO = "gocabletech-dotcom/delywa";
const sha = process.argv[2];
const ESPERA_MAX_MIN = 12;

async function consultar() {
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/runs?head_sha=${sha}&per_page=20`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "instalar-delywa" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
  const corridas = ((await r.json()).workflow_runs || []).filter((c) => c.name === "CI");
  if (!corridas.length) return "sin-datos";
  const c = corridas.sort((a, b) => b.run_number - a.run_number)[0];
  if (c.status !== "completed") return "corriendo";
  return c.conclusion === "success" ? "ok" : "fallo";
}

if (!sha) { console.log("  No se indicó la versión."); process.exit(3); }
const inicio = Date.now();
let avisado = false;
for (;;) {
  let estado;
  try { estado = await consultar(); } catch (e) {
    console.log(`  No se pudo consultar GitHub (${e.message}).`);
    process.exit(3);
  }
  if (estado === "ok") { console.log("  Las pruebas de esta version ya pasaron en GitHub."); process.exit(0); }
  if (estado === "fallo") { console.log("  Las pruebas de esta version FALLARON en GitHub."); process.exit(1); }
  if (estado === "sin-datos") { console.log("  GitHub no tiene pruebas para esta version."); process.exit(3); }
  if (Date.now() - inicio > ESPERA_MAX_MIN * 60_000) { console.log("  GitHub sigue corriendo las pruebas."); process.exit(2); }
  if (!avisado) { console.log(`  GitHub todavia esta corriendo las pruebas. Esperando (maximo ${ESPERA_MAX_MIN} minutos)...`); avisado = true; }
  await new Promise((r) => setTimeout(r, 20_000));
}
