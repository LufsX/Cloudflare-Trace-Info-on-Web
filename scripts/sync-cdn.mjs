import { copyFileSync } from "node:fs";
import { resolve } from "node:path";

const rootDir = process.cwd();
const files = ["cftiw.js", "cftiw.min.js", "cftiwo.js", "cftiwo.min.js"];

for (const file of files) {
  copyFileSync(resolve(rootDir, "dist/cdn", file), resolve(rootDir, file));
}
