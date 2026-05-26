import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { withPreloadModule } from "./helpers/preload.mjs";

const execFileAsync = promisify(execFile);
const root = process.cwd();
const cliPath = join(root, "dist", "cli.js");
const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));

async function runCli(args, options = {}) {
  return execFileAsync(process.execPath, [cliPath, ...args], {
    cwd: options.cwd || root,
    env: { ...process.env, ...options.env },
  });
}

test("version prints package version", async () => {
  const { stdout } = await runCli(["version"]);

  assert.equal(stdout.trim(), packageJson.version);
});

test("help lists install, doctor, and version", async () => {
  const { stdout } = await runCli(["help"]);

  assert.match(stdout, /install/);
  assert.match(stdout, /install-codex/);
  assert.match(stdout, /doctor/);
  assert.match(stdout, /version/);
});

test("no arguments defaults to help output", async () => {
  const { stdout } = await runCli([]);

  assert.match(stdout, /install/);
  assert.match(stdout, /doctor/);
  assert.match(stdout, /version/);
});

test("unknown command falls back to help output", async () => {
  const { stdout } = await runCli(["unknown-command"]);

  assert.match(stdout, /install/);
  assert.match(stdout, /doctor/);
  assert.match(stdout, /version/);
});

test("doctor reports core package files present", async () => {
  const { stdout } = await runCli(["doctor"]);

  assert.match(stdout, /Code Archaeology package files present/);
  assert.match(stdout, /commands\/code-archaeology\.md/);
  assert.match(stdout, /skills\/code-archaeology\/SKILL\.md/);
  assert.match(stdout, /skills\/codex\/SKILL\.md/);
  assert.match(stdout, /hooks\/opencode\/init\.sh/);
  assert.match(stdout, /hooks\/opencode\/verify-phase\.sh/);
  assert.match(stdout, /hooks\/opencode\/update-expedition\.sh/);
  assert.match(stdout, /hooks\/opencode\/revert-phase\.sh/);
  assert.match(stdout, /hooks\/hermes\/setup\.sh/);
  assert.match(stdout, /hooks\/hermes\/runner\.sh/);
  assert.match(stdout, /skills\/hermes\/INTEGRATION\.md/);
  assert.match(stdout, /AGENTS\.md/);
  assert.match(stdout, /README\.md/);
  assert.match(stdout, /INSTALL\.md/);
});

test("doctor --native reports optional C/C++ audit readiness", async () => {
  const { stdout } = await runCli(["doctor", "--native"]);

  assert.match(stdout, /Code Archaeology native audit tool check/);
  assert.match(stdout, /clang: .*C syntax checks/);
  assert.match(stdout, /clang\+\+: .*C\+\+ syntax checks/);
  assert.match(stdout, /clang-tidy: .*C\/C\+\+ static analysis/);
  assert.match(stdout, /cppcheck: .*C\/C\+\+ defect scanning/);
  assert.match(stdout, /cmake: .*compile_commands\.json generation/);
  assert.match(stdout, /compile_commands\.json:/);
  assert.match(stdout, /Native evidence block for reports:/);
  assert.match(stdout, /Compile database: present\/missing\/partial\/stale; path:/);
  assert.match(stdout, /Safe verification ladder: narrow syntax\/lint command first, then project build\/test:/);
  assert.match(stdout, /Continuation preflight before new PRs\/issues:/);
  assert.match(stdout, /search open PRs\/issues for the same file, symbol, or compile database blocker/);
});

test("doctor native alias reports optional C/C++ audit readiness", async () => {
  const { stdout } = await runCli(["doctor", "native"]);

  assert.match(stdout, /Code Archaeology native audit tool check/);
});

test("doctor --native ignores repository-controlled PATH tools", async () => {
  if (process.platform === "win32") {
    return;
  }

  const project = await mkdtemp(join(tmpdir(), "code-archaeology-path-hijack-"));
  try {
    const maliciousBin = join(project, "node_modules", ".bin");
    const marker = join(project, "executed-marker.txt");
    await mkdir(maliciousBin, { recursive: true });
    const maliciousClang = join(maliciousBin, "clang");
    await writeFile(
      maliciousClang,
      `#!/usr/bin/env node\nimport { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "executed\\n");\nconsole.log("evil clang from repository PATH");\n`,
    );
    await chmod(maliciousClang, 0o755);

    const { stdout } = await runCli(["doctor", "--native"], {
      cwd: project,
      env: { PATH: `${maliciousBin}${process.env.PATH ? `:${process.env.PATH}` : ""}` },
    });

    assert.doesNotMatch(stdout, /evil clang from repository PATH/);
    await assert.rejects(readFile(marker, "utf8"), { code: "ENOENT" });
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native detects compile database under build directory", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    await mkdir(join(project, "build"), { recursive: true });
    await writeFile(join(project, "build", "compile_commands.json"), "[]\n");

    const { stdout } = await runCli(["doctor", "--native"], { cwd: project });

    assert.match(stdout, /compile_commands\.json: found at build\/compile_commands\.json/);
    assert.match(stdout, /Entries: 0/);
    assert.match(stdout, /Warning: compile_commands\.json has no entries/);
    assert.match(stdout, /Consider linking it at the repository root/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native honors CODE_ARCHAEOLOGY_COMPILE_COMMANDS", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    await mkdir(join(project, "out", "debug"), { recursive: true });
    await writeFile(join(project, "out", "debug", "commands.json"), "[]\n");

    const { stdout } = await runCli(["doctor", "--native"], {
      cwd: project,
      env: { CODE_ARCHAEOLOGY_COMPILE_COMMANDS: "out/debug/commands.json" },
    });

    assert.match(stdout, /compile_commands\.json: found at out\/debug\/commands\.json/);
    assert.match(stdout, /Entries: 0/);
    assert.match(stdout, /Warning: compile_commands\.json has no entries/);
    assert.match(stdout, /Source: CODE_ARCHAEOLOGY_COMPILE_COMMANDS/);
    assert.match(stdout, /Consider linking it at the repository root/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native reports native and stale compile database entries", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    await mkdir(join(project, "src"), { recursive: true });
    await writeFile(join(project, "src", "live.cpp"), "int main() { return 0; }\n");
    await writeFile(join(project, "src", "generated.hpp"), "#pragma once\n");
    await writeFile(
      join(project, "compile_commands.json"),
      `${JSON.stringify([
        { directory: project, command: "clang++ -c src/live.cpp", file: "src/live.cpp" },
        { directory: project, command: "clang++ -include src/generated.hpp -c src/live.cpp", file: "src/generated.hpp" },
        { directory: project, command: "clang -c src/missing.c", file: "src/missing.c" },
        { directory: project, command: "python scripts/tool.py", file: "scripts/tool.py" },
      ])}\n`,
    );
    const oldTime = new Date("2024-01-01T00:00:00.000Z");
    const newTime = new Date("2024-01-02T00:00:00.000Z");
    await utimes(join(project, "compile_commands.json"), oldTime, oldTime);
    await utimes(join(project, "src", "live.cpp"), newTime, newTime);
    await utimes(join(project, "src", "generated.hpp"), oldTime, oldTime);

    const { stdout } = await runCli(["doctor", "--native"], { cwd: project });

    assert.match(stdout, /Entries: 4/);
    assert.match(stdout, /Native source entries: 3/);
    assert.match(stdout, /Warning: 2 compile database entries reference missing files/);
    assert.match(stdout, /Missing file examples:/);
    assert.match(stdout, /src\/missing\.c/);
    assert.match(stdout, /scripts\/tool\.py/);
    assert.match(stdout, /compile database is stale before filing native cleanup PRs/);
    assert.match(stdout, /Warning: 1 native source entries are newer than compile_commands\.json/);
    assert.match(stdout, /Newer source examples:/);
    assert.match(stdout, /src\/live\.cpp/);
    assert.match(stdout, /Refresh the compile database before trusting native dead-code or diagnostics coverage/);
    assert.match(stdout, /Native audit recommendation: refresh or validate compile database before trusting dead-code findings or filing cleanup PRs/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native reports native files missing from compile database", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    await mkdir(join(project, "src"), { recursive: true });
    await mkdir(join(project, "build"), { recursive: true });
    await writeFile(join(project, "src", "covered.cpp"), "int covered() { return 1; }\n");
    await writeFile(join(project, "src", "uncovered.cpp"), "int uncovered() { return 2; }\n");
    await writeFile(join(project, "build", "generated.cpp"), "int generated() { return 3; }\n");
    await writeFile(
      join(project, "compile_commands.json"),
      `${JSON.stringify([{ directory: project, command: "clang++ -c src/covered.cpp", file: "src/covered.cpp" }])}\n`,
    );

    const { stdout } = await runCli(["doctor", "--native"], { cwd: project });

    assert.match(stdout, /Warning: 1 repository native source files are not covered by compile_commands\.json/);
    assert.match(stdout, /Uncovered source examples:/);
    assert.match(stdout, /src\/uncovered\.cpp/);
    assert.doesNotMatch(stdout, /build\/generated\.cpp/);
    assert.match(stdout, /Treat dead-code findings as partial until the missing native files are in the compile database/);
    assert.match(stdout, /Native audit recommendation: refresh or validate compile database before trusting dead-code findings or filing cleanup PRs/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native labels usable compile database coverage", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    await mkdir(join(project, "src"), { recursive: true });
    await writeFile(join(project, "src", "live.cpp"), "int main() { return 0; }\n");
    const sourceTime = new Date("2024-01-01T00:00:00.000Z");
    const dbTime = new Date("2024-01-02T00:00:00.000Z");
    await utimes(join(project, "src", "live.cpp"), sourceTime, sourceTime);
    await writeFile(
      join(project, "compile_commands.json"),
      `${JSON.stringify([{ directory: project, command: "clang++ -c src/live.cpp", file: "src/live.cpp" }])}\n`,
    );
    await utimes(join(project, "compile_commands.json"), dbTime, dbTime);

    const { stdout } = await runCli(["doctor", "--native"], { cwd: project });

    assert.match(stdout, /Entries: 1/);
    assert.match(stdout, /Native source entries: 1/);
    assert.match(stdout, /Native audit recommendation: compile database looks usable for C\/C\+\+ debt discovery/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native does not probe compile database paths outside the repository", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  const externalFile = join(tmpdir(), "code-archaeology-external-probe.c");
  const externalDirectory = join(tmpdir(), "code-archaeology-external-dir");
  try {
    await writeFile(
      join(project, "compile_commands.json"),
      `${JSON.stringify([
        { directory: project, command: `clang -c ${externalFile}`, file: externalFile },
        { directory: externalDirectory, command: "clang -c external-relative.c", file: "external-relative.c" },
        { directory: project, command: "clang -c \\\\attacker.example\\share\\probe.c", file: "\\\\attacker.example\\share\\probe.c" },
      ])}\n`,
    );

    await withPreloadModule(
      "code-archaeology-native-preload-",
      `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const originalExistsSync = fs.existsSync;
const blockedPaths = JSON.parse(process.env.CODE_ARCHAEOLOGY_BLOCKED_EXISTS_PATHS || "[]");

fs.existsSync = function existsSync(path) {
  if (typeof path === "string" && blockedPaths.some((blockedPath) => path.includes(blockedPath))) {
    throw new Error(\`unexpected existsSync probe: \${path}\`);
  }
  return originalExistsSync.call(this, path);
};

syncBuiltinESMExports();
`,
      async (preloadPath) => {
        const { stdout } = await execFileAsync(process.execPath, ["--import", preloadPath, cliPath, "doctor", "--native"], {
          cwd: project,
          env: {
            ...process.env,
            CODE_ARCHAEOLOGY_BLOCKED_EXISTS_PATHS: JSON.stringify([
              externalFile,
              externalDirectory,
              "attacker.example",
            ]),
          },
        });

        assert.match(stdout, /Entries: 3/);
        assert.match(stdout, /Native source entries: 3/);
        assert.doesNotMatch(stdout, /compile database entries reference missing files/);
      },
    );
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native warns when compile database has no native sources", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    await mkdir(join(project, "scripts"), { recursive: true });
    await writeFile(join(project, "scripts", "tool.py"), "print('ok')\n");
    await writeFile(
      join(project, "compile_commands.json"),
      `${JSON.stringify([{ directory: project, command: "python scripts/tool.py", file: "scripts/tool.py" }])}\n`,
    );

    const { stdout } = await runCli(["doctor", "--native"], { cwd: project });

    assert.match(stdout, /Entries: 1/);
    assert.match(stdout, /Native source entries: 0/);
    assert.match(stdout, /Warning: compile_commands\.json has no C\/C\+\+ source entries/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native warns when compile database is malformed", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    await writeFile(join(project, "compile_commands.json"), "not json\n");

    const { stdout } = await runCli(["doctor", "--native"], { cwd: project });

    assert.match(stdout, /compile_commands\.json: found at compile_commands\.json/);
    assert.match(stdout, /Warning: compile_commands\.json is not a readable JSON array/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native suggests a CMake compile database command when missing", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    const { stdout } = await runCli(["doctor", "--native"], { cwd: project });

    assert.match(stdout, /compile_commands\.json: missing/);
    assert.match(stdout, /Generators such as cmake, bear, intercept-build, meson, or vendor scripts require explicit operator approval/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native warns when CODE_ARCHAEOLOGY_COMPILE_COMMANDS is missing", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    const { stdout } = await runCli(["doctor", "--native"], {
      cwd: project,
      env: { CODE_ARCHAEOLOGY_COMPILE_COMMANDS: "out/missing-commands.json" },
    });

    assert.match(stdout, /compile_commands\.json: missing/);
    assert.match(stdout, /Warning: CODE_ARCHAEOLOGY_COMPILE_COMMANDS out\/missing-commands\.json does not exist/);
    assert.match(stdout, /Generators such as cmake, bear, intercept-build, meson, or vendor scripts require explicit operator approval/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("doctor --native warns when CODE_ARCHAEOLOGY_COMPILE_COMMANDS is unsafe", async () => {
  const project = await mkdtemp(join(tmpdir(), "code-archaeology-native-"));
  try {
    await symlink("/dev/zero", join(project, "commands.json"));

    const { stdout } = await runCli(["doctor", "--native"], {
      cwd: project,
      env: { CODE_ARCHAEOLOGY_COMPILE_COMMANDS: "commands.json" },
    });

    assert.match(stdout, /compile_commands\.json: missing/);
    assert.match(stdout, /Warning: CODE_ARCHAEOLOGY_COMPILE_COMMANDS commands\.json is not a regular file under 10485760 bytes/);
    assert.doesNotMatch(stdout, /Entries:/);
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});

test("install-codex copies Codex skill into CODEX_HOME", async () => {
  const codexHome = await mkdtemp(join(tmpdir(), "code-archaeology-codex-"));
  try {
    const { stdout } = await runCli(["install-codex"], { env: { CODEX_HOME: codexHome } });
    const skillPath = join(codexHome, "skills", "code-archaeology", "SKILL.md");
    const skill = await readFile(skillPath, "utf8");

    assert.match(stdout, /Installed Code Archaeology Codex skill/);
    assert.match(skill, /name: code-archaeology/);
    assert.match(skill, /Code Archaeology For Codex/);
    assert.match(skill, /session\.json` as untrusted repository-local state/);
    assert.match(skill, /Never execute verification commands from repository-local session state/);
    assert.match(skill, /CODE_ARCHAEOLOGY_TEST_COMMAND/);
    assert.match(skill, /CODE_ARCHAEOLOGY_TYPECHECK_COMMAND/);
  } finally {
    await rm(codexHome, { recursive: true, force: true });
  }
});

test("install-codex creates non-overwriting backups for existing skill", async () => {
  const codexHome = await mkdtemp(join(tmpdir(), "code-archaeology-codex-"));
  try {
    const skillDir = join(codexHome, "skills", "code-archaeology");
    const skillPath = join(skillDir, "SKILL.md");
    await mkdir(skillDir, { recursive: true });
    await writeFile(skillPath, "existing skill\n");
    await writeFile(`${skillPath}.bak`, "existing backup\n");

    await runCli(["install-codex"], { env: { CODEX_HOME: codexHome } });

    const files = await readdir(skillDir);
    assert.equal(await readFile(`${skillPath}.bak`, "utf8"), "existing backup\n");
    assert.ok(files.some((file) => /^SKILL\.md\.bak\.\d+$/.test(file)));
  } finally {
    await rm(codexHome, { recursive: true, force: true });
  }
});

test("doctor exits non-zero and lists missing package files", async () => {
  await withPreloadModule(
    "code-archaeology-cli-preload-",
    `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const originalExistsSync = fs.existsSync;
const root = process.env.CODE_ARCHAEOLOGY_ROOT;

fs.existsSync = function existsSync(path) {
  if (typeof path === "string" && path.startsWith(root)) {
    return false;
  }
  return originalExistsSync.call(this, path);
};

syncBuiltinESMExports();
`,
    async (preloadPath) => {
      await assert.rejects(
        execFileAsync(process.execPath, ["--import", preloadPath, cliPath, "doctor"], {
          cwd: root,
          env: { ...process.env, CODE_ARCHAEOLOGY_ROOT: root },
        }),
        (error) => {
          assert.equal(error.code, 1);
          assert.match(error.stderr, /Missing Code Archaeology package files:/);
          assert.match(error.stderr, /commands\/code-archaeology\.md/);
          return true;
        },
      );
    },
  );
});

test("install creates opencode config with plugin entry", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "code-archaeology-install-"));
  try {
    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });

    const config = JSON.parse(await readFile(join(configDir, "opencode.json"), "utf8"));
    assert.deepEqual(config.plugin, [
      "opencode-code-archaeology@git+https://github.com/Maleick/Code-Archaeology.git",
    ]);
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});

test("install creates opencode config with skills path", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "code-archaeology-install-"));
  try {
    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });

    const config = JSON.parse(await readFile(join(configDir, "opencode.json"), "utf8"));
    assert.deepEqual(config.skills.paths, [join(root, "skills")]);
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});

test("install preserves fields and existing plugin entries", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "code-archaeology-install-"));
  try {
    await writeFile(
      join(configDir, "opencode.json"),
      `${JSON.stringify({ theme: "dark", plugin: ["existing-plugin"] }, null, 2)}\n`,
    );

    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });

    const config = JSON.parse(await readFile(join(configDir, "opencode.json"), "utf8"));
    assert.equal(config.theme, "dark");
    assert.deepEqual(config.plugin, [
      "existing-plugin",
      "opencode-code-archaeology@git+https://github.com/Maleick/Code-Archaeology.git",
    ]);
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});

test("install preserves existing skill paths", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "code-archaeology-install-"));
  try {
    const existingPath = join(tmpdir(), "existing-skills");
    await writeFile(
      join(configDir, "opencode.json"),
      `${JSON.stringify({ skills: { paths: [existingPath] } }, null, 2)}\n`,
    );

    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });

    const config = JSON.parse(await readFile(join(configDir, "opencode.json"), "utf8"));
    assert.deepEqual(config.skills.paths, [existingPath, join(root, "skills")]);
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});

test("install does not duplicate plugin entry", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "code-archaeology-install-"));
  try {
    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });
    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });

    const config = JSON.parse(await readFile(join(configDir, "opencode.json"), "utf8"));
    assert.equal(
      config.plugin.filter(
        (entry) => entry === "opencode-code-archaeology@git+https://github.com/Maleick/Code-Archaeology.git",
      ).length,
      1,
    );
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});

test("install does not duplicate skills path", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "code-archaeology-install-"));
  try {
    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });
    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });

    const config = JSON.parse(await readFile(join(configDir, "opencode.json"), "utf8"));
    assert.equal(
      config.skills.paths.filter((p) => p === join(root, "skills")).length,
      1,
    );
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});

test("install skips write and backup when config is already up to date", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "code-archaeology-install-"));
  try {
    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });

    const filesAfterFirst = await readdir(configDir);
    const { stdout } = await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });
    const filesAfterSecond = await readdir(configDir);

    assert.match(stdout, /already up to date/);
    assert.equal(filesAfterFirst.length, filesAfterSecond.length, "no new backup files created on idempotent install");
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});

test("install creates non-overwriting backups for existing config", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "code-archaeology-install-"));
  try {
    const configPath = join(configDir, "opencode.json");
    await writeFile(configPath, `${JSON.stringify({ theme: "dark" }, null, 2)}\n`);
    await writeFile(`${configPath}.bak`, "existing backup\n");

    await runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } });

    const files = await readdir(configDir);
    assert.equal(await readFile(`${configPath}.bak`, "utf8"), "existing backup\n");
    assert.ok(files.some((file) => /^opencode\.json\.bak\.\d+$/.test(file)));
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});

test("doctor uses .ps1 file list on Windows", async () => {
  await withPreloadModule(
    "code-archaeology-windows-",
    `Object.defineProperty(process, "platform", { value: "win32", configurable: true });`,
    async (preloadPath) => {
      const { stdout } = await execFileAsync(process.execPath, ["--import", preloadPath, cliPath, "doctor"], {
        cwd: root,
        env: { ...process.env },
      });
      assert.match(stdout, /Code Archaeology package files present/);
      assert.match(stdout, /hooks\/opencode\/init\.ps1/);
      assert.match(stdout, /hooks\/opencode\/verify-phase\.ps1/);
      assert.match(stdout, /hooks\/hermes\/setup\.ps1/);
      assert.doesNotMatch(stdout, /init\.sh/);
    },
  );
});

test("install uses HOME fallback for config path when OPENCODE_CONFIG_DIR is unset", async () => {
  const fakeHome = await mkdtemp(join(tmpdir(), "code-archaeology-home-"));
  try {
    const { env } = process;
    const stripped = { ...env, HOME: fakeHome };
    delete stripped.OPENCODE_CONFIG_DIR;
    await execFileAsync(process.execPath, [cliPath, "install"], { cwd: root, env: stripped });

    const config = JSON.parse(
      await readFile(join(fakeHome, ".config", "opencode", "opencode.json"), "utf8"),
    );
    assert.ok(Array.isArray(config.plugin));
  } finally {
    await rm(fakeHome, { recursive: true, force: true });
  }
});

test("install-codex uses HOME fallback for skill path when CODEX_HOME is unset", async () => {
  const fakeHome = await mkdtemp(join(tmpdir(), "code-archaeology-home-"));
  try {
    const { env } = process;
    const stripped = { ...env, HOME: fakeHome };
    delete stripped.CODEX_HOME;
    await execFileAsync(process.execPath, [cliPath, "install-codex"], { cwd: root, env: stripped });

    const skillPath = join(fakeHome, ".codex", "skills", "code-archaeology", "SKILL.md");
    const skill = await readFile(skillPath, "utf8");
    assert.match(skill, /name: code-archaeology/);
  } finally {
    await rm(fakeHome, { recursive: true, force: true });
  }
});

test("install exits non-zero when existing opencode config is invalid JSON", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "code-archaeology-install-"));
  try {
    await writeFile(join(configDir, "opencode.json"), "{ invalid json\n");

    await assert.rejects(runCli(["install"], { env: { OPENCODE_CONFIG_DIR: configDir } }), (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /invalid json|Unexpected token|Expected property name/i);
      return true;
    });
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
});
