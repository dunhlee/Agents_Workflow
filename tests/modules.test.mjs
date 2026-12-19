import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stackFromMarkers } from "../herdr/mods/workflow-studio/stack.js";
import { MOD_VERSION, latestReleaseTag, updateArgv } from "../herdr/mods/workflow-studio/releases.js";

test("single-stack markers and ambiguous roots", () => {
  assert.equal(stackFromMarkers([]).stack, "general");
  assert.equal(stackFromMarkers(["package.json", "tsconfig.json"]).stack, "typescript");
  assert.equal(stackFromMarkers(["Cargo.toml", "go.mod"]).stack, "general");
  assert.equal(stackFromMarkers(["pyproject.toml"]).stack, "python");
});

test("release selection uses stable tags and numeric order", () => {
  const tags = ["v0.9.9", "v0.10.1", "v0.11.0-rc", "v0.10.0"];
  assert.equal(latestReleaseTag(tags.map(t => "abc\trefs/tags/" + t).join("\n")), "v0.10.1");
  assert.equal(latestReleaseTag(""), null);
  assert.equal(JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).version, MOD_VERSION);
});

test("both installer commands bind to the selected release without running it", () => {
  for (const win of [true, false]) {
    assert.throws(() => updateArgv("main", win));
    const last = updateArgv("v1.2.3", win).at(-1);
    const command = win ? Buffer.from(last, "base64").toString("utf16le") : last;
    assert.ok(command.includes("/v1.2.3/install." + (win ? "ps1" : "sh")));
  }
});
