// Résolution minimale pour `node --test` : alias `@/` et imports sans extension.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const src = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const local = specifier.startsWith("@/")
      ? new URL(specifier.slice(2), src)
      : specifier.startsWith(".") && context.parentURL && !context.parentURL.includes("/node_modules/")
        ? new URL(specifier, context.parentURL)
        : null;
    if (local && !existsSync(fileURLToPath(local))) {
      const file = [".ts", "/index.ts"].map((end) => new URL(local.href + end)).find((url) => existsSync(fileURLToPath(url)));
      if (file) return nextResolve(file.href, context);
    }
    return nextResolve(local?.href ?? specifier, context);
  },
});
