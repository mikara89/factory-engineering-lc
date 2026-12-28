// Writes the evidence of one accepted and one blocked attempt to evidence/.
import { mkdirSync, writeFileSync } from "node:fs";
import { runAttempt } from "./attempt.js";
import { fix, wrongFix } from "./coders.js";
import { publicationGaps } from "./rules.js";

mkdirSync("evidence", { recursive: true });
await Promise.all(([["verified", fix], ["blocked", wrongFix]] as const).map(async ([name, coder]) => {
  const result = await runAttempt(`demo-${name}`, coder);
  if ("rejected" in result) throw new Error(result.rejected);
  const blockers = publicationGaps(result.evidence);
  writeFileSync(`evidence/${name}.json`, `${JSON.stringify({ publishable: blockers.length === 0, blockers, evidence: result.evidence }, null, 2)}\n`);
  console.log(`${name}: ${blockers.length === 0 ? "publishable" : blockers.join("; ")}`);
}));
