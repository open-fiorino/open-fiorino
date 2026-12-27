import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';

/**
 * Every read of the web app (`get`, `getPage`, `Api.get`) against the GET route of the server it calls:
 * the answer the server's code returns must fit the type the web app gives it, checked strictly.
 * See docs/answers.md.
 */
const root = resolve(import.meta.dirname, '..');
const WEB = 'apps/web/src/app';
const API = 'apps/api/src';
/** Generic readers themselves, not reads. */
const READERS = `${WEB}/core/api.ts`;

const files = (dir, keep) =>
  readdirSync(join(root, dir), { recursive: true })
    .map((f) => join(dir, f))
    .filter(keep)
    .map((f) => join(root, f));
const code = (f) => f.endsWith('.ts') && !f.endsWith('.spec.ts') && !f.endsWith('.d.ts');

const options = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  experimentalDecorators: true,
  resolveJsonModule: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.Preserve,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ['lib.es2024.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  types: ['node', 'multer'],
  typeRoots: [join(root, 'node_modules/@types'), join(root, 'apps/api/node_modules/@types')],
};
const controllers = files(API, (f) => f.endsWith('.controller.ts'));

const decorator = (node, name) =>
  ts
    .getDecorators(node)
    ?.find((d) => ts.isCallExpression(d.expression) && d.expression.expression.getText() === name)
    ?.expression;
const words = (path) => path.split('/').filter(Boolean);

/** The GET routes of the controllers: class, method and the words of the path, `:` for a parameter. */
const routes = [];
for (const file of controllers) {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  for (const node of sf.statements) {
    const base = ts.isClassDeclaration(node) && node.name && decorator(node, 'Controller');
    if (!base) continue;
    const prefix = base.arguments[0] && ts.isStringLiteral(base.arguments[0]) ? base.arguments[0].text : '';
    for (const m of node.members) {
      const g = ts.isMethodDeclaration(m) && ts.isIdentifier(m.name) && decorator(m, 'Get');
      if (!g) continue;
      const path = g.arguments[0] && ts.isStringLiteral(g.arguments[0]) ? g.arguments[0].text : '';
      routes.push({
        file,
        controller: node.name.text,
        method: m.name.text,
        path: [...words(prefix), ...words(path)].map((w) => (w.startsWith(':') ? ':' : w)),
        where: `${relative(root, sf.fileName)}:${sf.getLineAndCharacterOfPosition(m.getStart()).line + 1}`,
      });
    }
  }
}

/** The check itself: the answer of each route as it arrives in the browser, after JSON. */
const CHECK = join(root, 'scripts/answers.check.ts');
const source = [
  `type Wire<T> = T extends { toJSON(): infer J } ? J : T extends readonly (infer U)[] ? Wire<U>[] : T extends object ? { -readonly [K in keyof T]: Wire<T[K]> } : T;`,
  `type Raw<C, M extends keyof C> = C[M] extends (...a: never[]) => infer R ? Awaited<R> : never;`,
  ...routes.flatMap((r, i) => {
    const from = relative(join(root, 'scripts'), r.file).replace(/\\/g, '/').replace(/\.ts$/, '');
    return [
      `import type { ${r.controller} as C${i} } from '${from}';`,
      `export type Raw${i} = Raw<C${i}, '${r.method}'>;`,
      `export type Answer${i} = Wire<Raw${i}>;`,
    ];
  }),
].join('\n');
const host = ts.createCompilerHost(options);
const getSourceFile = host.getSourceFile.bind(host);
host.getSourceFile = (name, language, ...rest) =>
  name === CHECK ? ts.createSourceFile(name, source, language) : getSourceFile(name, language, ...rest);
const fileExists = host.fileExists.bind(host);
host.fileExists = (name) => name === CHECK || fileExists(name);

const program = ts.createProgram([...files(WEB, code), CHECK], options, host);
const checker = program.getTypeChecker();
const at = (node) => {
  const sf = node.getSourceFile();
  const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
  return `${relative(root, sf.fileName)}:${line + 1}`;
};
const own = (dir) => program.getSourceFiles().filter((s) => relative(root, s.fileName).startsWith(dir));

const check = program.getSourceFile(CHECK);
const exported = new Map(
  checker.getExportsOfModule(checker.getSymbolAtLocation(check)).map((e) => [e.name, e]),
);
routes.forEach((r, i) => {
  r.raw = checker.getDeclaredTypeOfSymbol(exported.get(`Raw${i}`));
  r.answer = checker.getDeclaredTypeOfSymbol(exported.get(`Answer${i}`));
});

/** The routes an address of the web app may call; a literal word wins over a parameter, as Nest would choose. */
const routeOf = (path) => {
  const fits = routes.filter(
    (r) => r.path.length === path.length && r.path.every((w, i) => w === path[i] || w === ':'),
  );
  const exact = (r) => r.path.filter((w, i) => w === path[i]).length;
  return fits.sort((a, b) => exact(b) - exact(a))[0];
};

/** What an expression may hold, followed through constants, conditions, `computed` signals and lookup tables. */
const sources = (expr, depth = 0) => {
  const deeper = (e) => (depth < 6 ? sources(e, depth + 1) : [e]);
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression;
  if (ts.isConditionalExpression(expr)) return [...deeper(expr.whenTrue), ...deeper(expr.whenFalse)];
  const declared = (node) => {
    const s = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node);
    return s?.valueDeclaration;
  };
  if (ts.isIdentifier(expr)) {
    const d = declared(expr);
    if (d && ts.isVariableDeclaration(d) && d.initializer) return deeper(d.initializer);
  }
  if (ts.isCallExpression(expr) && !expr.arguments.length && ts.isPropertyAccessExpression(expr.expression)) {
    const d = declared(expr.expression.name);
    const init = d && ts.isPropertyDeclaration(d) && d.initializer;
    const fn =
      init && ts.isCallExpression(init) && init.expression.getText() === 'computed' && init.arguments[0];
    if (fn && ts.isArrowFunction(fn) && !ts.isBlock(fn.body)) return deeper(fn.body);
  }
  return [expr];
};
const table = (expr) => {
  if (!ts.isElementAccessExpression(expr) || !ts.isIdentifier(expr.expression)) return undefined;
  const d = checker.getSymbolAtLocation(expr.expression)?.valueDeclaration;
  const init = d && ts.isVariableDeclaration(d) && d.initializer;
  if (!init || !ts.isObjectLiteralExpression(init)) return undefined;
  const values = init.properties.map((p) =>
    ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer) ? p.initializer.text : null,
  );
  return values.every((v) => v !== null) ? values : undefined;
};

/** The addresses an expression can be: each literal value of its type, a template with `:` for what is unknown. */
const addresses = (expr) => sources(expr).flatMap(address);
const address = (expr) => {
  const type = checker.getTypeAtLocation(expr);
  const values = (type.isUnion() ? type.types : [type]).map((t) => (t.isStringLiteral() ? t.value : null));
  if (values.every((v) => v !== null)) return values;
  if (ts.isNoSubstitutionTemplateLiteral(expr) || ts.isStringLiteral(expr)) return [expr.text];
  if (!ts.isTemplateExpression(expr)) return [];
  let out = [expr.head.text];
  for (const span of expr.templateSpans) {
    const t = checker.getTypeAtLocation(span.expression);
    const parts =
      table(span.expression) ??
      (t.isUnion() ? t.types : [t]).map((p) => (p.isStringLiteral() ? p.value : ':'));
    out = out.flatMap((a) => parts.map((p) => a + p + span.literal.text));
  }
  return out;
};
const path = (address) => words(address.split('?')[0]).map((w) => (w.includes(':') ? ':' : w));

/** The `url` of each request a reader's function may give. */
const urls = (fn) => {
  const found = [];
  const visit = (node) => {
    if (ts.isPropertyAssignment(node) && node.name.getText() === 'url') found.push(node.initializer);
    else if (ts.isShorthandPropertyAssignment(node) && node.name.text === 'url') found.push(node.name);
    else if (!ts.isFunctionLike(node) || node === fn) ts.forEachChild(node, visit);
  };
  visit(fn);
  return found;
};

const READ_NAMES = new Set(['get', 'getPage']);
const isReader = (call) => {
  const symbol = checker.getSymbolAtLocation(
    ts.isPropertyAccessExpression(call.expression) ? call.expression.name : call.expression,
  );
  const real = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  const declaration = real?.declarations?.[0];
  return (
    !!declaration &&
    READ_NAMES.has(real.name) &&
    relative(root, declaration.getSourceFile().fileName) === READERS &&
    (ts.isFunctionDeclaration(declaration) ||
      ts.isVariableDeclaration(declaration) ||
      ts.isMethodDeclaration(declaration))
  );
};

/** What a read gives the screen: `T` of `HttpResourceRef<T | undefined>` or of `Promise<T>`. */
const expected = (call) => {
  const returned = checker.getResolvedSignature(call).getReturnType();
  const awaited = checker.getAwaitedType(returned);
  if (awaited && awaited !== returned) return awaited;
  const value = checker.getPropertyOfType(returned, 'value');
  return (
    value &&
    checker.getNonNullableType(
      checker.getReturnTypeOfSignature(checker.getTypeOfSymbol(value).getCallSignatures()[0]),
    )
  );
};

const show = (t) => checker.typeToString(t, undefined, ts.TypeFormatFlags.NoTruncation);
/** Where `any` hides in a type, as `answer.field[]`, or undefined. */
const anyIn = (t, where = 'answer', seen = new Set()) => {
  if (seen.has(t)) return undefined;
  seen.add(t);
  if (t.flags & ts.TypeFlags.Any) return where;
  const first = (list, at) => list.reduce((found, p) => found ?? anyIn(p, at, seen), undefined);
  if (t.isUnionOrIntersection()) return first(t.types, where);
  if (checker.isArrayType(t) || checker.isTupleType(t))
    return first(checker.getTypeArguments(t), `${where}[]`);
  if (t.flags & ts.TypeFlags.Object)
    return (
      first(
        checker.getIndexInfosOfType(t).map((i) => i.type),
        `${where}[key]`,
      ) ??
      t
        .getProperties()
        .reduce(
          (found, p) => found ?? anyIn(checker.getTypeOfSymbol(p), `${where}.${p.name}`, seen),
          undefined,
        )
    );
  return undefined;
};

/** The first place the answer does not fit, as `field.inner[]: server … , web …`. */
const why = (server, web, where = 'answer', depth = 0) => {
  const deeper = depth < 8;
  if (deeper && server.isUnion()) {
    const misfit = server.types.find((t) => !checker.isTypeAssignableTo(t, web));
    if (misfit && misfit !== server) return why(misfit, web, where, depth + 1);
  }
  const solid = checker.getNonNullableType(web);
  if (deeper && web.isUnion() && solid !== web && !(server.flags & ts.TypeFlags.Nullable))
    return why(server, solid, where, depth + 1);
  const element = (t) => (checker.isArrayType(t) ? checker.getTypeArguments(t)[0] : undefined);
  if (deeper && element(server) && element(web))
    return why(element(server), element(web), `${where}[]`, depth + 1);
  const plain = (t) =>
    (t.flags & ts.TypeFlags.Object || t.isIntersection()) &&
    !checker.isArrayType(t) &&
    !t.getCallSignatures().length;
  if (deeper && web.isUnion() && plain(server)) {
    const tagged = (member) =>
      server.getProperties().every((p) => {
        const sent = checker.getTypeOfSymbol(p);
        const mine = member.getProperty(p.name);
        return (
          !(sent.flags & ts.TypeFlags.Literal) ||
          (mine && checker.isTypeAssignableTo(sent, checker.getTypeOfSymbol(mine)))
        );
      });
    const member = web.types.find((m) => plain(m) && tagged(m));
    if (member) return why(server, member, where, depth + 1);
  }
  if (deeper && plain(server) && plain(web)) {
    for (const p of web.getProperties()) {
      const theirs = server.getProperty(p.name);
      const mine = checker.getTypeOfSymbol(p);
      const optional = p.flags & ts.SymbolFlags.Optional;
      if (!theirs) {
        if (checker.getIndexInfosOfType(server).length)
          return `${where}: the server types it loosely as ${show(server)}; give it an exact type`;
        if (!optional) return `${where}.${p.name}: the server does not send it`;
        continue;
      }
      const sent = checker.getTypeOfSymbol(theirs);
      if (
        theirs.flags & ts.SymbolFlags.Optional &&
        !optional &&
        !checker.isTypeAssignableTo(checker.getUndefinedType(), mine)
      )
        return `${where}.${p.name}: the server may leave it out`;
      if (!checker.isTypeAssignableTo(sent, mine)) return why(sent, mine, `${where}.${p.name}`, depth + 1);
    }
  }
  return `${where}: the server sends ${show(server)}, the web app expects ${show(web)}`;
};

const problems = program
  .getSemanticDiagnostics(check)
  .map((d) => `the check cannot read a route: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
let reads = 0;
for (const sf of own(WEB)) {
  if (relative(root, sf.fileName) === READERS) continue;
  ts.forEachChild(sf, function visit(node) {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node) || !isReader(node)) return;
    reads++;
    const place = at(node);
    const isApi = ts.isPropertyAccessExpression(node.expression);
    const exprs = isApi ? [node.arguments[0]] : node.arguments[0] ? urls(node.arguments[0]) : [];
    const all = exprs.flatMap(addresses);
    if (!all.length) {
      problems.push(
        `${place}: the check cannot tell which address this read asks; write it as a string or a template`,
      );
      return;
    }
    const web = expected(node);
    if (!web) {
      problems.push(`${place}: the check cannot tell which type this read expects`);
      return;
    }
    for (const address of all) {
      const route = routeOf(path(address));
      if (!route) {
        problems.push(`${place}: no GET route of the server answers '${address}'`);
        continue;
      }
      const loose = anyIn(route.raw);
      if (loose) {
        problems.push(
          `${place}: '${address}' (${route.where}) ${loose}: the server types it as any; give it an exact type`,
        );
        continue;
      }
      if (web.flags & (ts.TypeFlags.Unknown | ts.TypeFlags.Any) || anyIn(web)) {
        problems.push(`${place}: give the read of '${address}' the type it shows, not ${show(web)}`);
        continue;
      }
      if (!checker.isTypeAssignableTo(route.answer, web))
        problems.push(`${place}: '${address}' (${route.where}) ${why(route.answer, web)}`);
    }
  });
}

if (!reads) problems.push(`no reads found in ${WEB}: the check itself is broken`);
for (const p of problems) console.error(p);
if (problems.length) {
  console.error(`\n${problems.length} answer(s) of the server do not fit the web app (docs/answers.md)`);
  process.exit(1);
}
console.log(`${reads} reads of the web app fit the answers of the server`);
