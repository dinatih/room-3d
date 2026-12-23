const fs = require('node:fs');
const { registerHooks } = require('node:module');
const { fileURLToPath } = require('node:url');
const ts = require('typescript');
// Vite resolves extensionless imports to TypeScript before JSON. Keep that
// order for the manifests that have both a typed module and a data file.
registerHooks({
    resolve(specifier, context, nextResolve) {
        const resolved = nextResolve(specifier, context);
        if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts')
            && /^file:.*\.json$/.test(resolved.url) && !specifier.endsWith('.json')
            && fs.existsSync(fileURLToPath(resolved.url).replace(/\.json$/, '.ts'))) {
            return nextResolve(`${specifier}.ts`, context);
        }
        return resolved;
    },
});
// Only pure TypeScript dependencies are loaded in Node. Browser integrations use Vite.
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: file,
}).outputText, file);
exports.load = (file, dependencies, transform = source => source) => {
    const module = { exports: {} };
    new Function('exports', 'module', 'require', ts.transpileModule(transform(fs.readFileSync(file, 'utf8')), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }, fileName: file,
    }).outputText)(module.exports, module, name => {
        if (!(name in dependencies))
            throw Error(`Unexpected dependency ${name} in ${file}`);
        return dependencies[name];
    });
    return module.exports;
};
