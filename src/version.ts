// Which source code this deployment runs. GIT_COMMIT is set at build time by
// tools/deploy.mjs (wrangler --define); local runs show "desarrollo".

declare const GIT_COMMIT: string;

export const REPO_URL = "https://github.com/Gines-City/TransparenciaCiudadana";
export const LICENSE_NAME = "AGPL-3.0";

export const COMMIT: string | null = typeof GIT_COMMIT === "string" && /^[0-9a-f]{40}$/.test(GIT_COMMIT) ? GIT_COMMIT : null;

export function sourceInfo() {
  return {
    licencia: LICENSE_NAME,
    repositorio: REPO_URL,
    commit: COMMIT,
    codigo: COMMIT ? `${REPO_URL}/tree/${COMMIT}` : REPO_URL,
    replicar: `${REPO_URL}#replicar`
  };
}
