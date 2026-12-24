// node Tools/sim/build.mjs : writes the simulation page to Tools/sim/dist. It runs the game's own modules, types removed.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const at = (p) => new URL(p, import.meta.url), out = at("./dist/");
rmSync(out, { recursive: true, force: true }); mkdirSync(out);
cpSync(at("./page/"), out, { recursive: true });
for (const f of ["./sim.ts", ...["config", "economy", "drops", "items"].map((n) => `../../src/game/${n}.ts`)]) {
  const js = stripTypeScriptTypes(readFileSync(at(f), "utf8")).replace(/(from "\.\/)(?:\.\.\/)*/g, "$1").replace(/from "(?:\.\.\/)+src\/game\//g, 'from "./').replace(/(from "\.\/\w+)\.ts"/g, '$1.js"');
  writeFileSync(new URL(f.split("/").pop().replace(".ts", ".js"), out), js);
}
