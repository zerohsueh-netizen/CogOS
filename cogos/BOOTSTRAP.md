# CogOS · Bootstrap & Lifecycle Guide

## 1. Export a Standalone Open-Core Repository (Root Layout)

```sh
node cogos/pack.mjs --repo ../CogOS
node cogos/pack.mjs --verify ../CogOS
```

Or export a flat package directory:

```sh
node cogos/pack.mjs --out ../cogos-pkg
node cogos/pack.mjs --verify ../cogos-pkg
```

## 2. Initialize a New Personal Vault

Prepare `values.json` matching `cogos/placeholders.json`, then run:

```sh
node cogos/init.mjs --target ../my-vault --source . --values values.json
cd ../my-vault
node tools/cog/sync.mjs
node tools/cog/index.mjs
node tools/cog/install-hooks.mjs
node tools/cog/doctor.mjs
```

## 3. Upgrade an Existing Vault (Non-Destructive)

```sh
node /path/to/CogOS/cogos/upgrade.mjs --target . --source /path/to/CogOS --audit
node /path/to/CogOS/cogos/upgrade.mjs --target . --source /path/to/CogOS --apply
```

If both core and vault modified the same core file or managed region, `upgrade.mjs` writes `<file>.cogos-incoming` instead of overwriting. Merge manually, delete the `.cogos-incoming` file, and run `--resolve <file>`.

## 4. Reconcile Living Documents

```sh
node cogos/reconcile.mjs detect
node cogos/reconcile.mjs plan
```
