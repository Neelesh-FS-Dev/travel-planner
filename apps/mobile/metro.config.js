const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

// Monorepo: Metro must watch the repo root so it can read packages/contract and design/tokens.json.
const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules"), path.resolve(workspaceRoot, "node_modules")];
config.resolver.disableHierarchicalLookup = true;
// expo-sqlite on web loads its SQLite engine as a .wasm asset.
config.resolver.assetExts.push("wasm");

module.exports = config;
