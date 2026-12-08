#!/usr/bin/env node
// Lists template uses of APIs marked @deprecated, which @typescript-eslint/no-deprecated
// cannot see: inputs and outputs bound on library or app components, directives
// matched by selector, and members read or called in template expressions.
// Deprecated literal values of a non-deprecated input (AG Grid rowSelection: 'multiple')
// carry no @deprecated tag and are not reported.
//
// Usage: node tools/bin/check_template_deprecations.mjs <app-dir> [tsconfig]
// Exit 1 when it finds any use.
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const appDir = path.resolve(process.argv[2] ?? '.');
const tsconfig = path.join(appDir, process.argv[3] ?? 'tsconfig.app.json');
const requireFromApp = createRequire(path.join(appDir, 'package.json'));
const load = (name) => import(pathToFileURL(requireFromApp.resolve(name)).href);

const ts = (await load('typescript')).default;
const ngc = await load('@angular/compiler-cli');
const compiler = await load('@angular/compiler');

const config = ngc.readConfiguration(tsconfig);
if (config.errors.length) {
  console.error(ngc.formatDiagnostics(config.errors));
  process.exit(2);
}
const options = { ...config.options, strictTemplates: true, _enableTemplateTypeChecker: true };
const host = ngc.createCompilerHost({ options });
const program = new ngc.NgtscProgram(config.rootNames, options, host);
await program.loadNgStructureAsync();
const ttc = program.compiler.getTemplateTypeChecker();
// Angular 22 symbols carry a position in the type-check code, not a ts.Symbol. Resolve the
// identifier at that position with the program that holds the type-check shims.
let tcbProgram;
let checker;
const refreshChecker = () => {
  const current = program.compiler.getCurrentProgram();
  if (current !== tcbProgram) {
    tcbProgram = current;
    checker = current.getTypeChecker();
  }
};
const nodeAt = (sf, pos) => {
  const find = (node) => (pos >= node.getStart(sf) && pos < node.getEnd() ? ts.forEachChild(node, find) ?? node : undefined);
  return find(sf);
};
const symbolAt = (location) => {
  if (!location) return undefined;
  const sf = tcbProgram.getSourceFile(location.tcbPath);
  const node = sf && nodeAt(sf, location.positionInFile);
  return node && checker.getSymbolAtLocation(node);
};

const deprecation = (symbol) => {
  if (!symbol) return null;
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  const tag = target.getJsDocTags(checker).find((t) => t.name === 'deprecated');
  if (!tag) return null;
  return ts.displayPartsToString(tag.text ?? []).replace(/\s+/g, ' ').trim() || 'deprecated';
};

const findings = [];
const report = (component, span, what, symbol) => {
  const reason = deprecation(symbol);
  if (!reason) return;
  const file = span?.start.file.url ?? component.getSourceFile().fileName;
  const line = (span?.start.line ?? 0) + 1;
  findings.push(`${path.relative(process.cwd(), file)}:${line}  ${what}: ${reason}`);
};

const EXPRESSION = 8; // SymbolKind.Expression; the enum is not exported.

const expressionSymbol = (ast, component) => {
  const symbol = ttc.getSymbolOfNode(ast, component);
  if (symbol?.kind !== EXPRESSION) return undefined;
  refreshChecker();
  return symbolAt(symbol.tcbLocation);
};

// Bindings resolve through directive metadata, not the type-check code: inputs of a generic
// component (AgGridAngular<TData>) are only checked inside a constructor-inference call, where
// getSymbolOfNode finds nothing.
const classSymbol = (meta) => {
  const decl = meta.ref.node;
  return decl.name && checker.getSymbolAtLocation(decl.name);
};
const memberSymbol = (meta, property) => {
  const cls = classSymbol(meta);
  return cls && checker.getDeclaredTypeOfSymbol(cls).getProperty(property);
};

class Expressions extends compiler.RecursiveAstVisitor {
  constructor(component, span) {
    super();
    this.component = component;
    this.span = span;
  }
  check(ast, label) {
    report(this.component, this.span, `${label} \`${ast.name}\``, expressionSymbol(ast, this.component));
  }
  visitPropertyRead(ast, context) {
    this.check(ast, 'reads');
    return super.visitPropertyRead(ast, context);
  }
  visitSafePropertyRead(ast, context) {
    this.check(ast, 'reads');
    return super.visitSafePropertyRead(ast, context);
  }
}

class Template extends compiler.TmplAstRecursiveVisitor {
  constructor(component) {
    super();
    this.component = component;
  }
  expression(ast, span) {
    if (ast) (ast.ast ?? ast).visit(new Expressions(this.component, span));
  }
  directives(node) {
    refreshChecker();
    const metas = ttc.getDirectivesOfNode(this.component, node) ?? [];
    for (const meta of metas) {
      report(this.component, node.startSourceSpan ?? node.sourceSpan, `uses \`${meta.selector}\``, classSymbol(meta));
    }
    return metas;
  }
  bindings(metas, nodes, kind, label) {
    for (const node of nodes) {
      for (const meta of metas) {
        for (const mapping of meta[kind].getByBindingPropertyName(node.name) ?? []) {
          report(this.component, node.sourceSpan, `${label} \`${node.name}\``, memberSymbol(meta, mapping.classPropertyName));
        }
      }
    }
  }
  visitElement(node) {
    const metas = this.directives(node);
    this.bindings(metas, node.inputs, 'inputs', 'binds input');
    this.bindings(metas, node.attributes, 'inputs', 'sets input');
    this.bindings(metas, node.outputs, 'outputs', 'listens to');
    node.inputs.forEach((i) => this.expression(i.value, i.sourceSpan));
    node.outputs.forEach((o) => this.expression(o.handler, o.sourceSpan));
    super.visitElement(node);
  }
  visitTemplate(node) {
    const metas = this.directives(node);
    this.bindings(metas, [...node.inputs, ...node.templateAttrs], 'inputs', 'binds input');
    this.bindings(metas, node.attributes, 'inputs', 'sets input');
    this.bindings(metas, node.outputs, 'outputs', 'listens to');
    node.templateAttrs.forEach((a) => a.value && this.expression(a.value, a.sourceSpan));
    node.inputs.forEach((i) => this.expression(i.value, i.sourceSpan));
    node.outputs.forEach((o) => this.expression(o.handler, o.sourceSpan));
    super.visitTemplate(node);
  }
  visitBoundText(node) {
    this.expression(node.value, node.sourceSpan);
  }
  visitIfBlockBranch(node) {
    this.expression(node.expression, node.startSourceSpan);
    super.visitIfBlockBranch(node);
  }
  visitForLoopBlock(node) {
    this.expression(node.expression, node.startSourceSpan);
    super.visitForLoopBlock(node);
  }
  visitSwitchBlock(node) {
    this.expression(node.expression, node.startSourceSpan);
    super.visitSwitchBlock(node);
  }
}

let templates = 0;
for (const sf of program.getTsProgram().getSourceFiles()) {
  if (sf.isDeclarationFile || !sf.fileName.startsWith(path.join(appDir, 'src'))) continue;
  ts.forEachChild(sf, function visit(node) {
    if (ts.isClassDeclaration(node)) {
      const template = ttc.getTemplate(node);
      if (template) {
        templates++;
        compiler.tmplAstVisitAll(new Template(node), template);
      }
    }
    ts.forEachChild(node, visit);
  });
}

const unique = [...new Set(findings)].sort();
unique.forEach((f) => console.log(f));
console.error(`${unique.length} uses of deprecated APIs in ${templates} templates of ${path.relative(process.cwd(), appDir) || '.'}`);
// No templates means a broken tsconfig or compiler setup, not a clean app.
process.exit(unique.length || !templates ? 1 : 0);
