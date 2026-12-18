import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseSync } from 'oxc-parser';

// Finds every hand-written read of `documents` in the server's source and says whether it decides
// about the trash. Generated reads are scoped by `tenancy.ts`; these are not, and a read that
// forgets `notTrashed()` shows the user a document they deleted, with nothing else to say so.

/** The modules that export the tables: the schema, and the package root that re-exports it. */
const SCHEMA_MODULES = new Set<unknown>(['@cubicecho/engrafo-db/schema', '@cubicecho/engrafo-db']);
/** The package root's export that holds every table. */
const SCHEMA_EXPORT = 'schema';
const DOCUMENTS = 'documents';
const DELETED_AT = 'deletedAt';
/** Query-builder calls that take the table they read as their first argument. */
const READ_METHODS = new Set(['from', 'innerJoin', 'leftJoin', 'rightJoin', 'fullJoin', 'crossJoin', '$count']);
/** The query-builder call that takes a read's condition. */
const WHERE = 'where';
/** The property of a database that holds its relational queries. */
const QUERY = 'query';
/** The tag of drizzle's raw SQL templates. */
const SQL_TAG = 'sql';
const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** A node of oxc's ESTree output, read loosely: the scan needs only a few fields of each. */
export interface AstNode {
  type: string;
  start: number;
  end: number;
  [field: string]: unknown;
}

interface SourceFile {
  path: string;
  text: string;
  program: AstNode;
  parents: Map<AstNode, AstNode>;
}

/** The names a file reaches the schema's tables by. */
interface SchemaNames {
  /** Local names of the `documents` table itself. */
  tables: Set<string>;
  /** Local names of an object holding every table. */
  namespaces: Set<string>;
}

/** Where a name was declared, and the node whose conditions it stands for. */
interface Declaration {
  file: SourceFile;
  node: AstNode;
}

/** Loads and parses source files by path, each once. */
export interface SourceProject {
  load(filePath: string): SourceFile;
}

/** One hand-written read of `documents`. */
export interface DocumentsRead {
  /** The file's path, as the project was asked for it. */
  file: string;
  /** Where the read's call or `sql` template starts, counted from 1. */
  line: number;
  /** The nearest named function around the read, or null at the top level. */
  inFunction: string | null;
  /** Whether a condition on the read reaches `documents.deletedAt`. */
  decidesTrash: boolean;
}

/**
 * Tells an AST node from any other value in oxc's output.
 *
 * @param value - A field of a node.
 * @returns Whether it is a node.
 */
function isNode(value: unknown): value is AstNode {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';
}

/**
 * A node's child nodes, in source order.
 *
 * @param node - Any node.
 * @returns Every field that is a node, and every node inside an array field.
 */
function children(node: AstNode): AstNode[] {
  return Object.values(node).flatMap((value) => {
    if (Array.isArray(value)) {
      return value.filter(isNode);
    }
    return isNode(value) ? [value] : [];
  });
}

/**
 * Visits a node and everything under it, parents first.
 *
 * @param node - Where to start.
 * @param visit - Called with each node.
 */
function walk(node: AstNode, visit: (node: AstNode) => void): void {
  visit(node);
  for (const child of children(node)) {
    walk(child, visit);
  }
}

/**
 * The name of an identifier node.
 *
 * @param value - A field that may hold an `Identifier`.
 * @returns Its name, or undefined for anything else.
 */
function identifierName(value: unknown): string | undefined {
  return isNode(value) && value.type === 'Identifier' && typeof value.name === 'string' ? value.name : undefined;
}

/**
 * The property a node reads by name.
 *
 * @param node - Any node.
 * @returns `x` for `a.x`, or undefined for `a[x]` and anything else.
 */
function memberName(node: AstNode): string | undefined {
  const isNamedMember = node.type === 'MemberExpression' && !node.computed;
  return isNamedMember ? identifierName(node.property) : undefined;
}

/**
 * Parses a file and records each node's parent.
 *
 * @param filePath - The file's path, which also tells oxc the language.
 * @param text - Its source.
 * @returns The parsed file.
 * @throws If the file does not parse.
 */
function parseSource(filePath: string, text: string): SourceFile {
  const { program, errors } = parseSync(filePath, text);
  const isUnparsed = errors.length > 0 || !isNode(program);
  if (isUnparsed) {
    throw new Error(`${filePath} does not parse: ${errors.map((error) => error.message).join('; ')}`);
  }
  const parents = new Map<AstNode, AstNode>();
  walk(program, (node) => {
    for (const child of children(node)) {
      parents.set(child, node);
    }
  });
  return { path: filePath, text, program, parents };
}

/**
 * A project that reads its files through the given function.
 *
 * @param readText - Returns a file's source by path.
 * @returns The project, caching each parsed file.
 */
export function createSourceProject(readText: (filePath: string) => string): SourceProject {
  const parsed = new Map<string, SourceFile>();
  return {
    load(filePath) {
      const cached = parsed.get(filePath);
      if (cached) {
        return cached;
      }
      const file = parseSource(filePath, readText(filePath));
      parsed.set(filePath, file);
      return file;
    },
  };
}

/**
 * The nodes around a node, innermost first.
 *
 * @param file - The file it is in.
 * @param node - The node.
 * @returns Its parent, its parent's parent, and so on up to the program.
 */
function ancestors(file: SourceFile, node: AstNode): AstNode[] {
  const found: AstNode[] = [];
  for (let parent = file.parents.get(node); parent; parent = file.parents.get(parent)) {
    found.push(parent);
  }
  return found;
}

/**
 * The names a file's imports give the `documents` table and the objects that hold it.
 *
 * @param file - A parsed file.
 * @returns The names, both sets empty when the file imports neither.
 */
function schemaNames(file: SourceFile): SchemaNames {
  const names: SchemaNames = { tables: new Set(), namespaces: new Set() };
  for (const statement of children(file.program)) {
    const isSchemaImport = statement.type === 'ImportDeclaration' && isSchemaSource(statement.source);
    if (!isSchemaImport) {
      continue;
    }
    for (const specifier of children(statement)) {
      const local = identifierName(specifier.local);
      if (local === undefined) {
        continue;
      }
      const imported = identifierName(specifier.imported);
      const isNamespace = specifier.type === 'ImportNamespaceSpecifier' || imported === SCHEMA_EXPORT;
      if (isNamespace) {
        names.namespaces.add(local);
      }
      if (imported === DOCUMENTS) {
        names.tables.add(local);
      }
    }
  }
  return names;
}

/**
 * Whether an import's source is a module that exports the tables.
 *
 * @param source - The import's `source` field.
 * @returns True for the db package's root and its `/schema`.
 */
function isSchemaSource(source: unknown): boolean {
  return isNode(source) && SCHEMA_MODULES.has(source.value);
}

/**
 * Whether a node is an object holding every table.
 *
 * @param names - The file's names for the schema.
 * @param node - A field of a node.
 * @returns True for an imported namespace, and for the `schema` of one.
 */
function isSchemaNamespace(names: SchemaNames, node: unknown): boolean {
  if (!isNode(node)) {
    return false;
  }
  const name = identifierName(node);
  if (name !== undefined) {
    return names.namespaces.has(name);
  }
  return memberName(node) === SCHEMA_EXPORT && isSchemaNamespace(names, node.object);
}

/**
 * Whether a node is the `documents` table.
 *
 * @param names - The file's names for the schema.
 * @param node - A field of a node.
 * @returns True for the imported table, and for `documents` read off a schema namespace.
 */
function isDocumentsTable(names: SchemaNames, node: unknown): boolean {
  if (!isNode(node)) {
    return false;
  }
  const name = identifierName(node);
  if (name !== undefined) {
    return names.tables.has(name);
  }
  return memberName(node) === DOCUMENTS && isSchemaNamespace(names, node.object);
}

/**
 * Finds a name declared directly in a list of statements.
 *
 * @param file - The file the statements are in.
 * @param statements - A program's or block's body.
 * @param name - The name looked for.
 * @param project - Loads a module an import points at.
 * @returns What the name stands for, `null` when it cannot be followed, or undefined when undeclared.
 *
 * @remarks
 * A name cannot be followed when it is declared by an import from a package.
 */
function declarationIn(
  file: SourceFile,
  statements: AstNode[],
  name: string,
  project: SourceProject,
): Declaration | null | undefined {
  for (const statement of statements) {
    const declared = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (!isNode(declared)) {
      continue;
    }
    const isNamedFunction = declared.type === 'FunctionDeclaration' && identifierName(declared.id) === name;
    if (isNamedFunction) {
      return { file, node: declared };
    }
    if (declared.type === 'VariableDeclaration') {
      const declarator = children(declared).find((node) => identifierName(node.id) === name);
      if (declarator) {
        return isNode(declarator.init) ? { file, node: declarator.init } : null;
      }
    }
    if (declared.type === 'ImportDeclaration') {
      const specifier = children(declared).find((node) => identifierName(node.local) === name);
      if (specifier) {
        return importedDeclaration(file, declared, specifier, project);
      }
    }
  }
  return undefined;
}

/**
 * Follows an import to the declaration it names, for relative imports only.
 *
 * @param file - The importing file.
 * @param importNode - The `ImportDeclaration`.
 * @param specifier - The specifier that binds the name.
 * @param project - Loads the imported module.
 * @returns The declaration in the other module, or null for a package or an unnamed import.
 */
function importedDeclaration(
  file: SourceFile,
  importNode: AstNode,
  specifier: AstNode,
  project: SourceProject,
): Declaration | null {
  const source = isNode(importNode.source) ? importNode.source.value : undefined;
  const importedName = identifierName(specifier.imported);
  const isFollowable = typeof source === 'string' && source.startsWith('.') && importedName !== undefined;
  if (!isFollowable) {
    return null;
  }
  const target = project.load(path.join(path.dirname(file.path), source));
  return declarationIn(target, children(target.program), importedName, project) ?? null;
}

/**
 * Whether a function binds a name as one of its parameters.
 *
 * @param fn - A function node.
 * @param name - The name.
 * @returns True when a parameter, destructured or not, has that name.
 */
function bindsParameter(fn: AstNode, name: string): boolean {
  const params = Array.isArray(fn.params) ? fn.params.filter(isNode) : [];
  let found = false;
  for (const param of params) {
    walk(param, (node) => {
      found ||= identifierName(node) === name;
    });
  }
  return found;
}

/**
 * Resolves a name where it is used, innermost scope first.
 *
 * @param file - The file the reference is in.
 * @param reference - The `Identifier` node.
 * @param project - Loads a module an import points at.
 * @returns What it stands for, or null for a parameter, a package import or a global.
 */
function resolve(file: SourceFile, reference: AstNode, project: SourceProject): Declaration | null {
  const name = identifierName(reference);
  if (name === undefined) {
    return null;
  }
  for (const scope of ancestors(file, reference)) {
    const isParameter = FUNCTION_TYPES.has(scope.type) && bindsParameter(scope, name);
    if (isParameter) {
      return null;
    }
    const statements = Array.isArray(scope.body) ? scope.body.filter(isNode) : [];
    const found = declarationIn(file, statements, name, project);
    if (found !== undefined) {
      return found;
    }
  }
  return null;
}

/**
 * Whether an identifier may stand for a condition, so is worth following to its declaration.
 *
 * @param file - The file it is in.
 * @param node - An `Identifier`.
 * @returns False for both names in `a.x` and for an object key (`{ x: 1 }`).
 *
 * @remarks
 * In `doc.id`, `doc` is data: following it to the call that made it would pass a read on
 * whatever that call does.
 */
function mayBeCondition(file: SourceFile, node: AstNode): boolean {
  const parent = file.parents.get(node);
  const isMember = parent?.type === 'MemberExpression' && !parent.computed;
  const isPropertyName = isMember && parent.property === node;
  const isReadFrom = isMember && parent.object === node;
  const isObjectKey = parent?.type === 'Property' && parent.key === node && !parent.computed && !parent.shorthand;
  return !isPropertyName && !isReadFrom && !isObjectKey;
}

/**
 * Whether a condition reaches `documents.deletedAt`, here or through the names it uses.
 *
 * @param file - The file the condition is in.
 * @param condition - The node to search.
 * @param project - Loads the modules its imports point at.
 * @param visited - Declarations already searched, so a cycle ends.
 * @returns True when the column is named anywhere it leads.
 */
function reachesDeletedAt(
  file: SourceFile,
  condition: AstNode,
  project: SourceProject,
  visited: Set<AstNode> = new Set(),
): boolean {
  const names = schemaNames(file);
  let reached = false;
  walk(condition, (node) => {
    if (reached) {
      return;
    }
    const namesColumn = memberName(node) === DELETED_AT && isDocumentsTable(names, node.object);
    if (namesColumn) {
      reached = true;
      return;
    }
    const isFollowed = node.type === 'Identifier' && mayBeCondition(file, node);
    if (!isFollowed) {
      return;
    }
    const declaration = resolve(file, node, project);
    const isUnsearched = declaration !== null && !visited.has(declaration.node);
    if (isUnsearched) {
      visited.add(declaration.node);
      reached = reachesDeletedAt(declaration.file, declaration.node, project, visited);
    }
  });
  return reached;
}

/**
 * The conditions a read is filtered by: every `where` on its chain, and its own conditions when
 * it is a join, a relational query or a `sql` template.
 *
 * @param file - The file the read is in.
 * @param read - The call or `sql` template that names `documents`.
 * @param ownConditions - The call's arguments or the template's expressions that are conditions.
 * @returns The condition nodes.
 */
function chainConditions(file: SourceFile, read: AstNode, ownConditions: AstNode[]): AstNode[] {
  const conditions = [...ownConditions];
  let call = read;
  for (;;) {
    const member = file.parents.get(call);
    const next = member ? file.parents.get(member) : undefined;
    const continuesChain =
      member?.type === 'MemberExpression' &&
      member.object === call &&
      next?.type === 'CallExpression' &&
      next.callee === member;
    if (!continuesChain) {
      return conditions;
    }
    if (memberName(member) === WHERE) {
      conditions.push(...children(next).filter((node) => node !== member));
    }
    call = next;
  }
}

/**
 * The name of the nearest named function around a node.
 *
 * @param file - The file it is in.
 * @param node - The node.
 * @returns The function's name, the const or property it is assigned to, or null at the top level.
 *
 * @remarks
 * Anonymous callbacks are looked through, to the named function around them.
 */
function enclosingFunctionName(file: SourceFile, node: AstNode): string | null {
  for (const scope of ancestors(file, node)) {
    if (!FUNCTION_TYPES.has(scope.type)) {
      continue;
    }
    const holder = file.parents.get(scope);
    // A variable names its function in `id`, a property or a method in `key`.
    const name = identifierName(scope.id) ?? identifierName(holder?.id) ?? identifierName(holder?.key);
    if (name !== undefined) {
      return name;
    }
  }
  return null;
}

/**
 * The place in a read that a failure points at.
 *
 * @param read - The read's call or `sql` template.
 * @returns An offset in the file: a call's method, or the start of a template.
 *
 * @remarks
 * A call's method is the `from` of `db.select().from(documents)`.
 */
function readStart(read: AstNode): number {
  const method = isNode(read.callee) ? read.callee.property : undefined;
  return isNode(method) ? method.start : read.start;
}

/**
 * What else a raw SQL template interpolates, when it names the table.
 *
 * @param names - The file's names for the schema.
 * @param node - Any node.
 * @returns The other expressions of a `sql` template holding `${documents}`, or undefined.
 *
 * @remarks
 * `${documents.id}` names a column, not the table, so it does not count.
 */
function sqlReadConditions(names: SchemaNames, node: AstNode): AstNode[] | undefined {
  const isSqlTemplate = node.type === 'TaggedTemplateExpression' && identifierName(node.tag) === SQL_TAG;
  const quasi = isSqlTemplate ? node.quasi : undefined;
  if (!isNode(quasi)) {
    return undefined;
  }
  const expressions = children(quasi).filter((child) => child.type !== 'TemplateElement');
  const conditions = expressions.filter((expression) => !isDocumentsTable(names, expression));
  return conditions.length < expressions.length ? conditions : undefined;
}

/**
 * Whether a node is a database's relational query on the table, whatever the file imports.
 *
 * @param node - The object a method is called on.
 * @returns True for `db.query.documents`.
 */
function isRelationalTarget(node: unknown): boolean {
  return isNode(node) && memberName(node) === DOCUMENTS && isNode(node.object) && memberName(node.object) === QUERY;
}

/**
 * The conditions a call carries itself, when it reads the table.
 *
 * @param names - The file's names for the schema.
 * @param node - Any node.
 * @returns A builder call's arguments after the table, all of a relational query's, or undefined.
 *
 * @remarks
 * Undefined means the node is not a call that reads `documents`.
 */
function callReadConditions(names: SchemaNames, node: AstNode): AstNode[] | undefined {
  const { callee } = node;
  const isCall = node.type === 'CallExpression' && isNode(callee);
  if (!isCall) {
    return undefined;
  }
  const args = children(node).filter((child) => child !== callee);
  const method = memberName(callee);
  const isBuilderRead = method !== undefined && READ_METHODS.has(method) && isDocumentsTable(names, args[0]);
  if (isBuilderRead) {
    return args.slice(1);
  }
  return isRelationalTarget(callee.object) ? args : undefined;
}

/**
 * Every read of `documents` in one file.
 *
 * @param project - Loads the file and the modules it imports.
 * @param filePath - The file.
 * @returns Each read, with whether it decides about the trash.
 */
export function documentsReads(project: SourceProject, filePath: string): DocumentsRead[] {
  const file = project.load(filePath);
  const names = schemaNames(file);
  const reads: DocumentsRead[] = [];
  walk(file.program, (node) => {
    const ownConditions = sqlReadConditions(names, node) ?? callReadConditions(names, node);
    if (!ownConditions) {
      return;
    }
    const conditions = chainConditions(file, node, ownConditions);
    reads.push({
      file: filePath,
      line: file.text.slice(0, readStart(node)).split('\n').length,
      inFunction: enclosingFunctionName(file, node),
      decidesTrash: conditions.some((condition) => reachesDeletedAt(file, condition, project)),
    });
  });
  return reads;
}

/**
 * Every server source file a read could be in: not tests and not generated code.
 *
 * @param root - The server's `src` folder.
 * @returns Paths relative to it.
 */
export function serverSourceFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .filter((name) => !name.split(path.sep).includes('__tests__'))
    .sort();
}

/**
 * A project over files on disk under one folder.
 *
 * @param root - The folder file paths are relative to.
 * @returns The project.
 */
export function diskProject(root: string): SourceProject {
  return createSourceProject((filePath) => readFileSync(path.join(root, filePath), 'utf8'));
}
