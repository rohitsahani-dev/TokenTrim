#!/usr/bin/env node
// Adds the React Bits Pro "Particle Chart" (Tailwind variant) to a shadcn project.
// Run from your project root (the folder with package.json and components.json):
//
//   node add-particle-chart.mjs
//
// What it does:
//   1. Checks that REACTBITS_LICENSE_KEY is available (env var or .env.local)
//   2. Merges the @reactbits-starter registry into components.json (keeps everything else)
//   3. Runs: npx shadcn@latest add @reactbits-starter/particle-chart-tw

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const ROOT = process.cwd();
const COMPONENTS_JSON = resolve(ROOT, "components.json");
const ENV_FILE = resolve(ROOT, ".env.local");
const KEY_NAME = "REACTBITS_LICENSE_KEY";

const REGISTRY_NAME = "@reactbits-starter";
const REGISTRY = {
  url: "https://pro.reactbits.dev/api/r/starter/{name}.json",
  headers: { Authorization: `Bearer \${${KEY_NAME}}` },
};
const ITEM = `${REGISTRY_NAME}/particle-chart-tw`;

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

// 1. License key -------------------------------------------------------------
function hasKeyInEnvFile() {
  if (!existsSync(ENV_FILE)) return false;
  return readFileSync(ENV_FILE, "utf8")
    .split(/\r?\n/)
    .some((line) => {
      const match = line.match(new RegExp(`^\\s*${KEY_NAME}\\s*=\\s*(.+)$`));
      return Boolean(match && match[1].trim().replace(/^["']|["']$/g, ""));
    });
}

if (!process.env[KEY_NAME] && !hasKeyInEnvFile()) {
  fail(
    `${KEY_NAME} not found.\n` +
      `  Add this line to .env.local (next to package.json), then re-run:\n\n` +
      `    ${KEY_NAME}=your-license-key\n`,
  );
}
console.log(`✔ ${KEY_NAME} found`);

// 2. components.json ---------------------------------------------------------
if (!existsSync(COMPONENTS_JSON)) {
  fail(
    "components.json not found. Initialise shadcn/ui first:\n\n    npx shadcn@latest init\n",
  );
}

let config;
try {
  config = JSON.parse(readFileSync(COMPONENTS_JSON, "utf8"));
} catch (err) {
  fail(`components.json is not valid JSON: ${err.message}`);
}

config.registries = config.registries ?? {};
if (config.registries[REGISTRY_NAME]) {
  console.log(`✔ ${REGISTRY_NAME} already registered (left unchanged)`);
} else {
  config.registries[REGISTRY_NAME] = REGISTRY;
  writeFileSync(COMPONENTS_JSON, JSON.stringify(config, null, 2) + "\n");
  console.log(`✔ Added ${REGISTRY_NAME} to components.json`);
}

// 3. Install -----------------------------------------------------------------
console.log(`\n→ npx shadcn@latest add ${ITEM}\n`);
const result = spawnSync("npx", ["shadcn@latest", "add", ITEM], {
  stdio: "inherit",
  shell: process.platform === "win32",
});

if (result.status !== 0) {
  fail(
    "shadcn install failed. If you saw a 429, wait for the retry time and try again.",
  );
}

console.log(
  "\n✔ Particle Chart installed. Check components.json → aliases.ui for where the file landed, then import it (see the usage example).",
);
