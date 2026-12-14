// Loads the agent's settings before it starts, so it also works as a standalone executable
// (bun build --compile, see scripts/build-agent.sh) where `node --env-file` is not available.
//
// Order (the first value found wins):
//   1. real environment variables
//   2. .env in the current folder, then next to the executable
//   3. ~/.lolwatch-agent.env (answers saved on the first launch)
//   4. values baked into the executable at build time (API_URL, AGENT_TOKEN)
// If OBS_WS_PASSWORD is still unknown and someone is at the keyboard, it is asked once and saved in (3).

import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';

// Replaced by `bun build --define`; undefined when running from source.
declare const LOLWATCH_API_URL: string;
declare const LOLWATCH_AGENT_TOKEN: string;

export const savedFile = join(homedir(), '.lolwatch-agent.env');

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    let value = line.slice(eq + 1).trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    out[line.slice(0, eq).trim()] = value;
  }
  return out;
}

function fill(values: Record<string, string>) {
  for (const [k, v] of Object.entries(values)) if (process.env[k] === undefined) process.env[k] = v;
}

function fillFromFile(path: string) {
  if (existsSync(path)) fill(parseEnv(readFileSync(path, 'utf8')));
}

export async function loadConfig() {
  fillFromFile(join(process.cwd(), '.env'));
  fillFromFile(join(dirname(process.execPath), '.env'));
  fillFromFile(savedFile);
  const baked: Record<string, string> = {};
  if (typeof LOLWATCH_API_URL === 'string' && LOLWATCH_API_URL) baked.API_URL = LOLWATCH_API_URL;
  if (typeof LOLWATCH_AGENT_TOKEN === 'string' && LOLWATCH_AGENT_TOKEN) baked.AGENT_TOKEN = LOLWATCH_AGENT_TOKEN;
  fill(baked);

  if (!process.stdin.isTTY) return;
  const asked: string[] = [];
  const ask = async (key: string, intro: string, question: string, check?: (v: string) => string | null) => {
    if (process.env[key] !== undefined) return;
    console.log(`\n${intro}`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    let value = '';
    for (;;) {
      value = (await rl.question(question)).trim();
      const problem = check?.(value);
      if (!problem) break;
      console.log(problem);
    }
    rl.close();
    process.env[key] = value;
    appendFileSync(savedFile, `${key}=${value}\n`, { mode: 0o600 });
    asked.push(key);
  };
  // Public executables (GitHub Releases) carry no address and no token: the admin gives them.
  await ask('API_URL', "Adresse de l'API, donnée par l'admin (ex. http://IP:30080).", 'API_URL : ', (v) =>
    /^https?:\/\/\S+$/.test(v) ? null : 'Adresse invalide, elle commence par http://');
  await ask('AGENT_TOKEN', "Jeton des agents, donné par l'admin.", 'AGENT_TOKEN : ', (v) => (v ? null : 'Le jeton est obligatoire.'));
  if (process.env.AGENT_DRY_RUN !== '1') {
    await ask(
      'OBS_WS_PASSWORD',
      "OBS > Outils > Paramètres du serveur WebSocket : cocher « Activer », puis « Afficher les informations de connexion ».",
      "Mot de passe du serveur WebSocket d'OBS (Entrée si l'authentification est désactivée) : ",
    );
  }
  if (asked.length) console.log(`\nEnregistré dans ${savedFile} (supprimer ce fichier pour tout redemander).\n`);
}

// When the executable was double-clicked, keep the window open so the error can be read.
export async function pauseBeforeExit() {
  if (!process.stdin.isTTY) return;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  await rl.question('\nAppuyer sur Entrée pour fermer.');
  rl.close();
}
