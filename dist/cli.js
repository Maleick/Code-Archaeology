#!/usr/bin/env node
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { accessSync, constants, existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { isWindows } from "./platform.js";
const PLUGIN = "opencode-code-archaeology@git+https://github.com/Maleick/Code-Archaeology.git";
const REQUIRED_FILES = [
    "commands/code-archaeology.md",
    "skills/code-archaeology/SKILL.md",
    "skills/codex/SKILL.md",
    "hooks/opencode/init.sh",
    "hooks/opencode/verify-phase.sh",
    "hooks/opencode/update-expedition.sh",
    "hooks/opencode/revert-phase.sh",
    "hooks/hermes/setup.sh",
    "hooks/hermes/runner.sh",
    "skills/hermes/INTEGRATION.md",
    "AGENTS.md",
    "README.md",
    "INSTALL.md",
];
const REQUIRED_FILES_PS1 = [
    "commands/code-archaeology.md",
    "skills/code-archaeology/SKILL.md",
    "skills/codex/SKILL.md",
    "hooks/opencode/init.ps1",
    "hooks/opencode/verify-phase.ps1",
    "hooks/opencode/update-expedition.ps1",
    "hooks/opencode/revert-phase.ps1",
    "hooks/hermes/setup.ps1",
    "hooks/hermes/runner.ps1",
    "skills/hermes/INTEGRATION.md",
    "AGENTS.md",
    "README.md",
    "INSTALL.md",
];
const cliFile = fileURLToPath(import.meta.url);
const root = dirname(dirname(cliFile));
const skillsPath = join(root, "skills");
const codexSkillSource = join(root, "skills", "codex", "SKILL.md");
function configPath() {
    const configDir = process.env.OPENCODE_CONFIG_DIR || join(process.env.HOME || ".", ".config", "opencode");
    return join(configDir, "opencode.json");
}
function codexSkillPath() {
    const codexHome = process.env.CODEX_HOME || join(process.env.HOME || ".", ".codex");
    return join(codexHome, "skills", "code-archaeology", "SKILL.md");
}
function backupPath(target) {
    let candidate = `${target}.bak`;
    let index = 1;
    while (existsSync(candidate)) {
        candidate = `${target}.bak.${index}`;
        index += 1;
    }
    return candidate;
}
async function readPackageVersion() {
    const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    return packageJson.version;
}
function printHelp() {
    console.log(`Code Archaeology CLI

Usage:
  opencode-code-archaeology help
  opencode-code-archaeology install
  opencode-code-archaeology install-codex
  opencode-code-archaeology doctor
  opencode-code-archaeology doctor --native
  opencode-code-archaeology version

Commands:
  install   Add Code Archaeology to opencode.json plugin array
  install-codex
            Install the Code Archaeology skill into $CODEX_HOME/skills
  doctor    Verify core package files are present
  doctor --native
            Verify optional C/C++ audit tools for Hermes/Ethernal audits
  version   Print the package version
  help      Show this help`);
}
async function install() {
    const target = configPath();
    let config = {};
    const exists = existsSync(target);
    if (exists) {
        config = JSON.parse(await readFile(target, "utf8"));
    }
    let changed = false;
    const plugins = Array.isArray(config.plugin) ? config.plugin : [];
    if (!plugins.includes(PLUGIN)) {
        config.plugin = [...plugins, PLUGIN];
        changed = true;
    }
    const skills = typeof config.skills === "object" && config.skills !== null ? config.skills : {};
    const paths = Array.isArray(skills.paths)
        ? skills.paths
        : [];
    if (!paths.includes(skillsPath)) {
        config.skills = { ...skills, paths: [...paths, skillsPath] };
        changed = true;
    }
    await mkdir(dirname(target), { recursive: true });
    if (!changed && exists) {
        console.log(`${target} is already up to date`);
        return;
    }
    let backup;
    if (exists) {
        backup = backupPath(target);
        await copyFile(target, backup);
    }
    await writeFile(target, `${JSON.stringify(config, null, 2)}\n`);
    console.log(`Updated ${target}`);
    if (backup) {
        console.log(`Backup written to ${backup}`);
    }
    console.log("Next steps:");
    console.log("1. Restart OpenCode.");
    console.log("2. Run /code-archaeology-survey in your target repository.");
    console.log("Cross-platform: uses .ps1 hooks on Windows, .sh hooks on Unix.");
}
async function installCodex() {
    const target = codexSkillPath();
    await mkdir(dirname(target), { recursive: true });
    let backup;
    if (existsSync(target)) {
        backup = backupPath(target);
        await copyFile(target, backup);
    }
    await copyFile(codexSkillSource, target);
    console.log(`Installed Code Archaeology Codex skill to ${target}`);
    if (backup) {
        console.log(`Backup written to ${backup}`);
    }
    console.log("Next steps:");
    console.log("1. Restart Codex or start a new Codex session so skills are reloaded.");
    console.log("2. Ask Codex to use the code-archaeology skill in your target repository.");
}
function doctor() {
    const files = isWindows() ? REQUIRED_FILES_PS1 : REQUIRED_FILES;
    const missing = files.filter((file) => !existsSync(join(root, file)));
    if (missing.length > 0) {
        console.error("Missing Code Archaeology package files:");
        for (const file of missing) {
            console.error(`- ${file}`);
        }
        process.exitCode = 1;
        return;
    }
    console.log("Code Archaeology package files present:");
    for (const file of files) {
        console.log(`- ${file}`);
    }
}
const nativeTools = [
    { name: "clang", purpose: "C syntax checks" },
    { name: "clang++", purpose: "C++ syntax checks" },
    { name: "clang-tidy", purpose: "C/C++ static analysis" },
    { name: "cppcheck", purpose: "C/C++ defect scanning" },
    { name: "cmake", purpose: "compile_commands.json generation" },
];
function isInsideDirectory(candidate, directory) {
    const relativePath = relative(directory, candidate);
    return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}
function executableCandidates(name) {
    if (!isWindows()) {
        return [name];
    }
    const extensions = (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD")
        .split(";")
        .filter(Boolean);
    if (extensions.some((extension) => name.toLowerCase().endsWith(extension.toLowerCase()))) {
        return [name];
    }
    return extensions.map((extension) => `${name}${extension}`);
}
function resolveTrustedExecutable(name) {
    const cwd = realpathSync(process.cwd());
    for (const pathEntry of (process.env.PATH || "").split(delimiter)) {
        if (!pathEntry) {
            continue;
        }
        let directory;
        try {
            directory = realpathSync(resolve(pathEntry));
        }
        catch {
            continue;
        }
        if (!isAbsolute(pathEntry) || isInsideDirectory(directory, cwd)) {
            continue;
        }
        for (const candidateName of executableCandidates(name)) {
            const candidate = join(directory, candidateName);
            try {
                accessSync(candidate, constants.X_OK);
                return candidate;
            }
            catch {
                // Keep searching PATH for a trusted executable.
            }
        }
    }
    return undefined;
}
function toolVersion(name) {
    const executable = resolveTrustedExecutable(name);
    if (!executable) {
        return undefined;
    }
    const result = spawnSync(executable, ["--version"], { encoding: "utf8" });
    if (result.error || result.status !== 0) {
        return undefined;
    }
    return (result.stdout || result.stderr).split("\n")[0]?.trim() || "available";
}
function displayPath(path) {
    const relativePath = relative(process.cwd(), path);
    return relativePath && !relativePath.startsWith("..") ? relativePath : path;
}
const maxCompileCommandsBytes = 10 * 1024 * 1024;
function isSafeCompileCommandsFile(path) {
    try {
        const stat = lstatSync(path);
        return stat.isFile() && stat.size <= maxCompileCommandsBytes;
    }
    catch {
        return false;
    }
}
function configuredCompileCommandsPath() {
    const configured = process.env.CODE_ARCHAEOLOGY_COMPILE_COMMANDS?.trim();
    if (!configured) {
        return undefined;
    }
    const path = isAbsolute(configured) ? configured : join(process.cwd(), configured);
    return isSafeCompileCommandsFile(path) ? displayPath(path) : undefined;
}
function configuredCompileCommandsWarning() {
    const configured = process.env.CODE_ARCHAEOLOGY_COMPILE_COMMANDS?.trim();
    if (!configured) {
        return undefined;
    }
    const path = isAbsolute(configured) ? configured : join(process.cwd(), configured);
    if (!existsSync(path)) {
        return `${displayPath(path)} does not exist`;
    }
    if (!isSafeCompileCommandsFile(path)) {
        return `${displayPath(path)} is not a regular file under ${maxCompileCommandsBytes} bytes`;
    }
    return undefined;
}
function compileCommandsPath() {
    const configured = configuredCompileCommandsPath();
    if (configured) {
        return configured;
    }
    const candidates = [
        "compile_commands.json",
        join("build", "compile_commands.json"),
        join("cmake-build-debug", "compile_commands.json"),
        join("cmake-build-release", "compile_commands.json"),
    ];
    return candidates.find((candidate) => isSafeCompileCommandsFile(join(process.cwd(), candidate)));
}
function compileCommandsTrustRecommendation(diagnostics) {
    if (diagnostics.entryCount === 0) {
        return "Native audit recommendation: record compile database limitation; do not file native cleanup PRs from empty coverage.";
    }
    if (diagnostics.nativeEntryCount === 0) {
        return "Native audit recommendation: record missing native coverage; use AST/manual review before proposing C/C++ cleanup.";
    }
    if (diagnostics.missingFileCount > 0 || diagnostics.newerFileCount > 0 || diagnostics.uncoveredSourceCount > 0) {
        return "Native audit recommendation: refresh or validate compile database before trusting dead-code findings or filing cleanup PRs.";
    }
    return "Native audit recommendation: compile database looks usable for C/C++ debt discovery.";
}
const nativeSourceExtensions = /\.(?:c|cc|cpp|cxx|m|mm|h|hh|hpp|hxx)$/i;
const windowsNetworkOrDevicePath = /^(?:\\\\|\/\/|\\\\[.?]\\)/;
const nativeSourceScanExcludeDirectories = new Set([
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "build",
    "cmake-build-debug",
    "cmake-build-release",
    "dist",
    "target",
    "vendor",
]);
function isPathInside(parent, child) {
    const relativePath = relative(parent, child);
    return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}
function isPathInsideRepository(repositoryRoot, child) {
    if (isPathInside(repositoryRoot, child)) {
        return true;
    }
    try {
        return isPathInside(realpathSync(repositoryRoot), child);
    }
    catch {
        return false;
    }
}
function safeCompileCommandFilePath(compileCommandsPath, file, directory) {
    if (windowsNetworkOrDevicePath.test(file) || (typeof directory === "string" && windowsNetworkOrDevicePath.test(directory))) {
        return undefined;
    }
    const repositoryRoot = process.cwd();
    const compileCommandsDirectory = dirname(compileCommandsPath);
    const baseDirectory = typeof directory === "string"
        ? isAbsolute(directory)
            ? directory
            : join(compileCommandsDirectory, directory)
        : compileCommandsDirectory;
    let resolvedBaseDirectory = baseDirectory;
    if (isAbsolute(baseDirectory)) {
        try {
            resolvedBaseDirectory = realpathSync(baseDirectory);
        }
        catch {
            resolvedBaseDirectory = baseDirectory;
        }
    }
    const candidate = resolve(isAbsolute(file) ? file : join(resolvedBaseDirectory, file));
    return isPathInsideRepository(repositoryRoot, candidate) ? candidate : undefined;
}
function repositoryNativeSources(repositoryRoot) {
    const sources = [];
    const stack = [repositoryRoot];
    while (stack.length > 0) {
        const directory = stack.pop();
        if (!directory) {
            continue;
        }
        let entries;
        try {
            entries = readdirSync(directory, { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const entry of entries) {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) {
                if (!nativeSourceScanExcludeDirectories.has(entry.name)) {
                    stack.push(path);
                }
            }
            else if (entry.isFile() && nativeSourceExtensions.test(entry.name)) {
                sources.push(path);
            }
        }
    }
    return sources;
}
function compileCommandsDiagnostics(path) {
    const absolutePath = resolve(isAbsolute(path) ? path : join(process.cwd(), path));
    try {
        if (!isSafeCompileCommandsFile(absolutePath)) {
            return undefined;
        }
        const compileCommandsMtimeMs = statSync(absolutePath).mtimeMs;
        const parsed = JSON.parse(readFileSync(absolutePath, "utf8"));
        if (!Array.isArray(parsed)) {
            return undefined;
        }
        let nativeEntryCount = 0;
        let missingFileCount = 0;
        const missingFileExamples = [];
        let newerFileCount = 0;
        const newerFileExamples = [];
        const coveredNativeSources = new Set();
        for (const entry of parsed) {
            if (typeof entry !== "object" || entry === null) {
                continue;
            }
            const file = entry.file;
            if (typeof file !== "string") {
                continue;
            }
            if (nativeSourceExtensions.test(file)) {
                nativeEntryCount += 1;
            }
            const directory = entry.directory;
            const safeFile = safeCompileCommandFilePath(absolutePath, file, directory);
            if (safeFile !== undefined) {
                if (nativeSourceExtensions.test(file)) {
                    coveredNativeSources.add(resolve(safeFile));
                }
                if (!existsSync(safeFile)) {
                    missingFileCount += 1;
                    if (missingFileExamples.length < 5) {
                        missingFileExamples.push(displayPath(safeFile));
                    }
                }
                else if (nativeSourceExtensions.test(file) && statSync(safeFile).mtimeMs > compileCommandsMtimeMs) {
                    newerFileCount += 1;
                    if (newerFileExamples.length < 5) {
                        newerFileExamples.push(displayPath(safeFile));
                    }
                }
            }
        }
        const uncoveredSources = repositoryNativeSources(process.cwd()).filter((source) => !coveredNativeSources.has(resolve(source)));
        const uncoveredSourceExamples = uncoveredSources.slice(0, 5).map((source) => displayPath(source));
        return {
            entryCount: parsed.length,
            nativeEntryCount,
            missingFileCount,
            missingFileExamples,
            newerFileCount,
            newerFileExamples,
            uncoveredSourceCount: uncoveredSources.length,
            uncoveredSourceExamples,
        };
    }
    catch {
        return undefined;
    }
}
function doctorNative() {
    let missing = 0;
    const configuredCompileDb = configuredCompileCommandsPath();
    const configuredCompileDbWarning = configuredCompileCommandsWarning();
    const compileDb = compileCommandsPath();
    console.log("Code Archaeology native audit tool check:");
    for (const tool of nativeTools) {
        const version = toolVersion(tool.name);
        if (version) {
            console.log(`✓ ${tool.name}: ${version} (${tool.purpose})`);
        }
        else {
            missing += 1;
            console.log(`- ${tool.name}: missing (${tool.purpose})`);
        }
    }
    if (compileDb) {
        console.log(`✓ compile_commands.json: found at ${compileDb}`);
        const diagnostics = compileCommandsDiagnostics(compileDb);
        if (diagnostics === undefined) {
            console.log("  Warning: compile_commands.json is not a readable JSON array; native audit tools may ignore it.");
        }
        else {
            console.log(`  Entries: ${diagnostics.entryCount}`);
            console.log(`  Native source entries: ${diagnostics.nativeEntryCount}`);
            if (diagnostics.entryCount === 0) {
                console.log("  Warning: compile_commands.json has no entries; native audit coverage will be empty.");
            }
            else if (diagnostics.nativeEntryCount === 0) {
                console.log("  Warning: compile_commands.json has no C/C++ source entries; native audit coverage may be empty.");
            }
            if (diagnostics.missingFileCount > 0) {
                console.log(`  Warning: ${diagnostics.missingFileCount} compile database entries reference missing files.`);
                console.log("  Missing file examples:");
                for (const example of diagnostics.missingFileExamples) {
                    console.log(`  - ${example}`);
                }
                if (diagnostics.missingFileCount > diagnostics.missingFileExamples.length) {
                    console.log(`  ... ${diagnostics.missingFileCount - diagnostics.missingFileExamples.length} more missing entries`);
                }
                console.log("  Use these examples to decide whether the compile database is stale before filing native cleanup PRs.");
            }
            if (diagnostics.newerFileCount > 0) {
                console.log(`  Warning: ${diagnostics.newerFileCount} native source entries are newer than compile_commands.json.`);
                console.log("  Newer source examples:");
                for (const example of diagnostics.newerFileExamples) {
                    console.log(`  - ${example}`);
                }
                if (diagnostics.newerFileCount > diagnostics.newerFileExamples.length) {
                    console.log(`  ... ${diagnostics.newerFileCount - diagnostics.newerFileExamples.length} more newer entries`);
                }
                console.log("  Refresh the compile database before trusting native dead-code or diagnostics coverage.");
            }
            if (diagnostics.uncoveredSourceCount > 0) {
                console.log(`  Warning: ${diagnostics.uncoveredSourceCount} repository native source files are not covered by compile_commands.json.`);
                console.log("  Uncovered source examples:");
                for (const example of diagnostics.uncoveredSourceExamples) {
                    console.log(`  - ${example}`);
                }
                if (diagnostics.uncoveredSourceCount > diagnostics.uncoveredSourceExamples.length) {
                    console.log(`  ... ${diagnostics.uncoveredSourceCount - diagnostics.uncoveredSourceExamples.length} more uncovered native sources`);
                }
                console.log("  Treat dead-code findings as partial until the missing native files are in the compile database.");
            }
            const trustRecommendation = compileCommandsTrustRecommendation(diagnostics);
            if (trustRecommendation) {
                console.log(`  ${trustRecommendation}`);
            }
        }
        if (configuredCompileDb) {
            console.log("  Source: CODE_ARCHAEOLOGY_COMPILE_COMMANDS");
        }
        if (compileDb !== "compile_commands.json") {
            console.log("  Consider linking it at the repository root for clang-tidy/cppcheck wrappers.");
        }
    }
    else {
        console.log("- compile_commands.json: missing in current repository");
        if (configuredCompileDbWarning) {
            console.log(`  Warning: CODE_ARCHAEOLOGY_COMPILE_COMMANDS ${configuredCompileDbWarning}`);
        }
        console.log("  Use an existing compile database when available; do not generate or refresh build metadata automatically.");
        console.log("  Generators such as cmake, bear, intercept-build, meson, or vendor scripts require explicit operator approval and a sandbox.");
    }
    console.log("Native evidence block for reports:");
    console.log("  Compile database: present/missing/partial/stale; path:");
    console.log("  Coverage gaps: uncovered source examples or missing generated headers:");
    console.log("  Source freshness: newest source newer than compile database? yes/no/examples:");
    console.log("  ABI/runtime guardrails: exported symbols, hooks, packed structs, offsets, or calling conventions to preserve:");
    console.log("  Safe verification ladder: narrow syntax/lint command first, then project build/test:");
    console.log("Continuation preflight before new PRs/issues:");
    console.log("  Review .archaeology/continuation-ledger.md and recent expedition reports.");
    console.log("  If GitHub is available, search open PRs/issues for the same file, symbol, or compile database blocker.");
    console.log("  Link and improve existing items instead of filing duplicates; record fixed/superseded findings in the ledger.");
    if (missing > 0) {
        console.log("Optional tools are missing; Code Archaeology can still fall back to manual AST review.");
    }
}
const command = process.argv[2] || "help";
try {
    if (command === "version") {
        console.log(await readPackageVersion());
    }
    else if (command === "doctor") {
        if (process.argv[3] === "--native" || process.argv[3] === "native") {
            doctorNative();
        }
        else {
            doctor();
        }
    }
    else if (command === "install") {
        await install();
    }
    else if (command === "install-codex") {
        await installCodex();
    }
    else {
        printHelp();
    }
}
catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
}
//# sourceMappingURL=cli.js.map