import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseSync } from 'oxc-parser';

// Finds every hand-written read of `documents` in the server's source and says whether it decides
// about the trash. Generated reads are scoped by `tenancy.ts`; these are not, and a read that
// forgets `notTrashed()` shows the user a document they deleted, with nothing else to say so.

/** The module `documents` is imported from. */
const SCHEMA_MODULE = '@cubicecho/engrafo-db/schema';
const DOCUMENTS = 'documents';
const DELETED_AT = 'deletedAt';
/** Query-builder calls that take the table they read as their first argument. */
const READ_METHODS = new Set(['from', 'innerJoin', 'leftJoin', 'rightJoin', 'fullJoin']);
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
 * Parses a file and records each node's parent.
 *
 * @param filePath - The file's path, which also tells oxc the language.
 * @param text - Its source.
 * @returns The parsed file.
 */
function parseSource(filePath: string, text: string): SourceFile {
  const { program, errors } = parseSync(filePath, text);
  if (errors.length > 0 || !isNode(program)) {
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
 * The local name a file gives the schema's `documents` table.
 *
 * @param file - A parsed file.
 * @returns The name, or undefined when the file does not import the table.
 */
function documentsBinding(file: SourceFile): string | undefined {
  for (const statement of children(file.program)) {
    const isSchemaImport = statement.type === 'ImportDeclaration' && isSchemaSource(statement.source);
    if (!isSchemaImport) {
      continue;
    }
    for (const specifier of children(statement)) {
      if (specifier.type === 'ImportSpecifier' && identifierName(specifier.imported) === DOCUMENTS) {
        return identifierName(specifier.local);
      }
    }
  }
  return undefined;
}

/**
 * Whether an import's source is the schema module.
 *
 * @param source - The import's `source` field.
 * @returns True for `@cubicecho/engrafo-db/schema`.
 */
function isSchemaSource(source: unknown): boolean {
  return isNode(source) && source.value === SCHEMA_MODULE;
}

/**
 * Finds a name declared directly in a list of statements.
 *
 * @param file - The file the statements are in.
 * @param statements - A program's or block's body.
 * @param name - The name looked for.
 * @param project - Loads a module an import points at.
 * @returns What the name stands for, `null` when it is declared but cannot be followed (an
 *   import from a package), or undefined when these statements do not declare it.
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
    if (declared.type === 'FunctionDeclaration' && identifierName(declared.id) === name) {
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
    if (FUNCTION_TYPES.has(scope.type) && bindsParameter(scope, name)) {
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
 * @returns False for a property name (`x` in `a.x`), an object key (`{ x: 1 }`) and an object
 *   whose property is read (`a` in `a.x`): `doc.id` is data, and following `doc` to the call
 *   that made it would pass a read on whatever that call does.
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
  const documents = documentsBinding(file);
  let reached = false;
  walk(condition, (node) => {
    if (reached) {
      return;
    }
    const namesColumn =
      node.type === 'MemberExpression' &&
      !node.computed &&
      identifierName(node.property) === DELETED_AT &&
      identifierName(node.object) === documents;
    if (namesColumn) {
      reached = true;
      return;
    }
    if (node.type !== 'Identifier' || !mayBeCondition(file, node)) {
      return;
    }
    const declaration = resolve(file, node, project);
    if (declaration && !visited.has(declaration.node)) {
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
      member?.type === 'MemberExpression' && member.object === call && next?.type === 'CallExpression';
    if (!continuesChain || next?.callee !== member) {
      return conditions;
    }
    if (identifierName(member.property) === 'where') {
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
 * @returns A function declaration's name, the const or property an arrow or function is
 *   assigned to, or null at the top level. Anonymous callbacks are looked through.
 */
function enclosingFunctionName(file: SourceFile, node: AstNode): string | null {
  for (const scope of ancestors(file, node)) {
    if (!FUNCTION_TYPES.has(scope.type)) {
      continue;
    }
    const holder = file.parents.get(scope);
    const name =
      identifierName(scope.id) ??
      (holder?.type === 'VariableDeclarator' ? identifierName(holder.id) : undefined) ??
      (holder?.type === 'Property' || holder?.type === 'MethodDefinition' ? identifierName(holder.key) : undefined);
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
 * @returns An offset in the file: a call's method (the `from` of `db.select().from(documents)`),
 *   or the start of a template.
 */
function readStart(read: AstNode): number {
  const method = isNode(read.callee) ? read.callee.property : undefined;
  return isNode(method) ? method.start : read.start;
}

/**
 * What else a raw SQL template interpolates, when it names the table.
 *
 * @param node - Any node.
 * @param documents - The file's name for the table.
 * @returns The other expressions of a `sql` template holding `${documents}`, or undefined for
 *   anything else. `${documents.id}` names a column, so it does not count.
 */
function sqlReadConditions(node: AstNode, documents: string): AstNode[] | undefined {
  const isSqlTemplate = node.type === 'TaggedTemplateExpression' && identifierName(node.tag) === SQL_TAG;
  if (!isSqlTemplate || !isNode(node.quasi)) {
    return undefined;
  }
  const expressions = children(node.quasi).filter((child) => child.type !== 'TemplateElement');
  const conditions = expressions.filter((expression) => identifierName(expression) !== documents);
  return conditions.length < expressions.length ? conditions : undefined;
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
  const documents = documentsBinding(file);
  if (documents === undefined) {
    return [];
  }
  const reads: DocumentsRead[] = [];
  const record = (read: AstNode, ownConditions: AstNode[]) => {
    const conditions = chainConditions(file, read, ownConditions);
    reads.push({
      file: filePath,
      line: file.text.slice(0, readStart(read)).split('\n').length,
      inFunction: enclosingFunctionName(file, read),
      decidesTrash: conditions.some((condition) => reachesDeletedAt(file, condition, project)),
    });
  };
  walk(file.program, (node) => {
    const sqlConditions = sqlReadConditions(node, documents);
    if (sqlConditions) {
      record(node, sqlConditions);
      return;
    }
    if (node.type !== 'CallExpression' || !isNode(node.callee) || node.callee.type !== 'MemberExpression') {
      return;
    }
    const args = children(node).filter((child) => child !== node.callee);
    const method = identifierName(node.callee.property);
    const isBuilderRead = method !== undefined && READ_METHODS.has(method) && identifierName(args[0]) === documents;
    if (isBuilderRead) {
      record(node, args.slice(1));
    }
    const target = node.callee.object;
    const isRelationalRead =
      isNode(target) &&
      target.type === 'MemberExpression' &&
      identifierName(target.property) === DOCUMENTS &&
      isNode(target.object) &&
      identifierName(target.object.property) === 'query';
    if (isRelationalRead) {
      record(node, args);
    }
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
