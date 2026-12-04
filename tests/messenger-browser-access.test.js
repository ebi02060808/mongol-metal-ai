import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const browserFiles = ["dashboard.html", "index.html", "register.html"];
const messengerTables = [
  "messenger_sessions",
  "messenger_order_items",
  "messenger_order_photos"
];

for (const file of browserFiles) {
  const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");

  test(`browser entrypoint ${file} does not access Messenger tables directly`, () => {
    for (const table of messengerTables) {
      const directTableAccess = new RegExp(
        String.raw`\\.from\\s*\\(\\s*["']${table}["']\\s*\\)`,
        "i"
      );
      assert.doesNotMatch(
        source,
        directTableAccess,
        `${file} must call a trusted server API instead of querying ${table}`
      );
    }
  });
}
