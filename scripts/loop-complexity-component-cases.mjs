import { compileFunction } from 'node:vm';
import ts from 'typescript';

export const componentCases = [
  { id: 'chat-run-placement', name: 'Chat run placement', file: 'components/studio/event-chat.tsx', oldComplexity: 'O(MR)', newComplexity: 'O(M+R)', note: 'Source-extracted render calculation; n messages and n runs, including absent and repeated message IDs. React rendering and memo reuse excluded.' },
  { id: 'calendar-day-grouping', name: 'Calendar local-day grouping', file: 'components/studio/social-calendar.tsx', oldComplexity: 'O(DP + K log K)', newComplexity: 'O(P+D + K log K)', note: 'Source-extracted render calculation; n posts, 31 local days, K selected-day posts. D is bounded, so both are linear in P outside selected-day sorting. React rendering and memo reuse excluded.' },
  { id: 'connection-destinations', name: 'Connection destinations', file: 'components/studio/social-accounts.tsx', oldComplexity: 'O(AC)', newComplexity: 'O(A+C)', note: 'Source-extracted connection calculation; n accounts and n unique profiles, preserving input order. React rendering excluded; repeated-profile ordering has separate browser coverage.' },
  { id: 'organization-revision-merge', name: 'Organization revision merge', file: 'components/studio/organization-manager.tsx', oldComplexity: 'O(GS)', newComplexity: 'O(G+S)', note: 'Source-extracted merge calculation; n current groups and n local saves, with older, equal, newer and absent IDs. React rendering excluded.' },
  { id: 'settlement-timer', name: 'Next settlement timer', file: 'hooks/use-workspace.ts', oldComplexity: 'O(E log E)', newComplexity: 'O(E)', note: 'Source-extracted actual effect body with fixed Date.now and stubbed setTimeout/clearTimeout; n event rows. No real waiting, network refresh or React rendering.' },
];

function parsed(source, file) {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}
function all(node, predicate) {
  const found = [];
  function visit(current) {
    if (predicate(current)) found.push(current);
    ts.forEachChild(current, visit);
  }
  visit(node);
  return found;
}
function required(items, label) {
  if (items.length !== 1) throw Error(`Expected one ${label}, found ${items.length}. Source shape changed.`);
  return items[0];
}
function namedFunction(root, name) {
  return required(all(root, node => ts.isFunctionDeclaration(node) && node.name?.text === name), `function ${name}`);
}
function declarations(root, name) {
  return all(root, node => ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name);
}
function declaration(root, name) {
  return required(declarations(root, name), `declaration ${name}`);
}
function statementNames(statement) {
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap(item =>
    ts.isIdentifier(item.name) ? [item.name.text] : all(item.name, ts.isBindingElement).map(element => element.name.getText()),
  );
}
function range(scope, firstNames, lastName) {
  const statements = [...scope.body.statements];
  const first = statements.findIndex(statement => statementNames(statement).some(name => firstNames.includes(name)));
  const last = statements.findIndex(statement => statementNames(statement).includes(lastName));
  if (first < 0 || last < first) throw Error(`Missing source range ${firstNames.join('/')} through ${lastName}.`);
  return statements.slice(first, last + 1).map(statement => statement.getText()).join('\n');
}
function beforeDeclaration(scope, firstNames, stopName) {
  const statements = [...scope.body.statements];
  const first = statements.findIndex(statement => statementNames(statement).some(name => firstNames.includes(name)));
  const last = statements.findIndex(statement => statementNames(statement).includes(stopName));
  if (first < 0 || last <= first) throw Error(`Missing source range before ${stopName}.`);
  return statements.slice(first, last).map(statement => statement.getText()).join('\n');
}
function parent(node, predicate) {
  for (let current = node.parent; current; current = current.parent)
    if (predicate(current)) return current;
  return null;
}
const methodCall = (node, name) => ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name;
function pure(parameters, body) {
  const source = `function calculate(${parameters.join(',')}) {\n${body}\n}`;
  const result = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.None },
    reportDiagnostics: true,
  });
  const errors = result.diagnostics?.filter(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error) ?? [];
  if (errors.length) throw Error(ts.formatDiagnosticsWithColorAndContext(errors, {
    getCanonicalFileName: file => file, getCurrentDirectory: () => '', getNewLine: () => '\n',
  }));
  return compileFunction(`${result.outputText}\nreturn calculate;`, [])();
}
const useMemo = callback => callback();
function shuffled(items, salt = 421) {
  let seed = salt;
  for (let index = items.length - 1; index > 0; index--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const other = seed % (index + 1);
    [items[index], items[other]] = [items[other], items[index]];
  }
  return items;
}
function both(descriptor, io, build) {
  return Object.fromEntries(['before', 'after'].map(side => [side, build(parsed(io.getSource(descriptor.file, side), descriptor.file), side)]));
}

function chatCase(descriptor, size, io) {
  const messages = shuffled(Array.from({ length: size }, (_, index) => ({ id: `message:${index}` })), 11);
  const runs = shuffled(Array.from({ length: size }, (_, index) => ({ id: `run:${index}`, userMessageId: index % 7 === 0 ? `absent:${index}` : `message:${Math.floor(index / 2)}` })), 23);
  const taskResultIds = new Set(size > 3 ? ['message:3'] : []);
  const known = new Set(messages.map(message => message.id));
  const expected = {
    unanchored: runs.filter(run => run.userMessageId.startsWith('absent:')).map(run => run.id),
    anchored: messages.filter(message => !taskResultIds.has(message.id)).map(message => [message.id, []]),
  };
  const outputPositions = new Map(expected.anchored.map((row, index) => [row[0], index]));
  for (const run of runs) {
    const position = outputPositions.get(run.userMessageId);
    if (known.has(run.userMessageId) && position !== undefined) expected.anchored[position][1].push(run.id);
  }
  const functions = both(descriptor, io, root => {
    const scope = namedFunction(root, 'EventChat');
    const maps = all(scope, node => methodCall(node, 'map') && node.arguments[0]?.getText() === 'runActivity');
    if (maps.length !== 2) throw Error('Expected both Chat activity placements.');
    const messageFilter = required(all(scope, node => methodCall(node, 'filter') && node.expression.expression.getText() === 'messages' && node.getText().includes('taskResultIds.has(message.id)')), 'visible message filter');
    const preparation = scope.body.statements.find(statement => statementNames(statement).includes('unanchoredRuns'))?.getText() ?? '';
    return pure(['messages', 'runs', 'taskResultIds', 'useMemo', 'runActivity'], `${preparation}\nreturn { unanchored: ${maps[0].getText()}, anchored: ${messageFilter.getText()}.map(message => [message.id, (${maps[1].getText()}) ?? []]) };`);
  });
  return { before: () => functions.before(messages, runs, taskResultIds, useMemo, run => run.id), after: () => functions.after(messages, runs, taskResultIds, useMemo, run => run.id), expected };
}

function calendarCase(descriptor, size, io) {
  const days = Array.from({ length: 31 }, (_, index) => `2026-10-${String(index + 1).padStart(2, '0')}`);
  const metadata = Array.from({ length: size }, (_, index) => {
    const day = index < 4 ? 15 : index % 31 + 1;
    const timestamp = new Date(2026, 9, day, Math.floor(index / 2) % 12, 15).toISOString();
    const record = { id: `post:${index}`, scheduledAt: index % 3 === 0 ? null : timestamp, publishedAt: index % 3 === 0 && index % 2 ? timestamp : null, createdAt: timestamp, hiddenAt: index % 13 === 0 ? timestamp : null, status: index % 5 === 0 ? 'failed' : index % 7 === 0 ? 'unconfirmed' : 'scheduled' };
    return { record, day: days[day - 1], timestamp };
  });
  const posts = shuffled(metadata.map(item => item.record), 31);
  const meta = new Map(metadata.map(item => [item.record.id, item]));
  const selected = days[14];
  const expected = { days: days.map(day => [day, 0, false]), selectedPosts: [] };
  for (const post of posts) {
    if (post.hiddenAt) continue;
    const item = meta.get(post.id);
    const position = Number(item.day.slice(-2)) - 1;
    expected.days[position][1]++;
    if (post.status === 'failed' || post.status === 'unconfirmed') expected.days[position][2] = true;
    if (item.day === selected) expected.selectedPosts.push(post);
  }
  expected.selectedPosts.sort((left, right) => meta.get(left.id).timestamp.localeCompare(meta.get(right.id).timestamp));
  const functions = both(descriptor, io, root => {
    const scope = namedFunction(root, 'SocialCalendar');
    const dayKey = declaration(root, 'dayKey').parent.parent.getText();
    const start = declarations(scope, 'postsByDay').length ? 'postsByDay' : 'forDay';
    const preparation = range(scope, [start], 'selectedPosts');
    const items = declaration(scope, 'items').initializer.getText();
    const attention = required(all(scope, node => methodCall(node, 'some') && node.expression.expression.getText() === 'items'), 'calendar attention calculation').getText();
    return pure(['posts', 'selected', 'days', 'useMemo'], `${dayKey}\n${preparation}\nreturn { days: days.map(key => { const items = ${items}; return [key, items.length, ${attention}]; }), selectedPosts };`);
  });
  return { before: () => functions.before(posts, selected, days, useMemo), after: () => functions.after(posts, selected, days, useMemo), expected };
}

function teamsCase(descriptor, size, io) {
  const teams = shuffled(Array.from({ length: size }, (_, index) => ({ id: index === 9 ? 'team:1' : `team:${index}`, name: `Team ${index}`, organizationId: index % 13 === 0 ? 'other' : 'organization' })), 67);
  const items = shuffled(Array.from({ length: size }, (_, index) => ({ id: `event:${index}`, teamId: index % 7 === 0 ? null : `team:${index}` })), 71);
  const organization = { id: 'organization', name: 'Organization' };
  const names = Object.create(null);
  for (const team of teams) if (team.organizationId === organization.id && !Object.hasOwn(names, team.id)) names[team.id] = team.name;
  const expected = items.map(item => names[item.teamId] ?? organization.name);
  const props = { index: { teams }, selectedTeamId: null };
  const functions = both(descriptor, io, root => {
    const scope = namedFunction(root, 'EventNavigation');
    const preparation = range(scope, ['teams'], 'team');
    const expression = declaration(namedFunction(scope, 'row'), 'context').initializer.getText();
    return pure(['props', 'organization', 'items'], `${preparation}\nreturn items.map(item => (${expression}));`);
  });
  return { before: () => functions.before(props, organization, items), after: () => functions.after(props, organization, items), expected };
}

function accountsCase(descriptor, size, io) {
  const accounts = shuffled(Array.from({ length: size }, (_, index) => ({ id: `account:${index}`, profileId: `profile:${index}`, connectionName: `Connection ${index}`, name: `Destination ${index}`, placementId: index % 7 === 0 ? null : `placement:${index}` })), 73);
  const expected = accounts.map(account => [account.profileId, account.connectionName, account.placementId ? account.name : null]);
  const functions = both(descriptor, io, root => {
    const scope = namedFunction(root, 'AccountList');
    const statements = [...scope.body.statements];
    const first = statements.findIndex(statement => statementNames(statement).includes('connections'));
    const stop = statements.findIndex(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === 'refresh');
    if (first < 0 || stop <= first) throw Error('Missing account grouping source range.');
    const preparation = statements.slice(first, stop).map(statement => statement.getText()).join('\n');
    const destinations = required(declarations(scope, 'destinations').filter(node => parent(node, current => methodCall(current, 'map') && current.expression.expression.getText() === 'connections')), 'connection destination declaration');
    const callback = parent(destinations, ts.isArrowFunction);
    const some = required(all(callback, node => methodCall(node, 'some') && node.expression.expression.getText() === 'destinations'), 'placement presence').getText();
    const names = required(all(callback, node => methodCall(node, 'join') && node.expression.expression.getText().startsWith('destinations.map')), 'destination names').getText();
    return pure(['accounts'], `${preparation}\nreturn connections.map(account => { const destinations = ${destinations.initializer.getText()}; return [account.profileId, account.connectionName, ${some} ? ${names} : null]; });`);
  });
  return { before: () => functions.before(accounts), after: () => functions.after(accounts), expected };
}

function organizationsCase(descriptor, size, io) {
  const campaigns = shuffled(Array.from({ length: size }, (_, index) => ({ id: `group:${index}`, name: `Remote ${index}`, revision: 3 + index % 3 })), 79);
  const saved = shuffled(Array.from({ length: size }, (_, index) => ({ id: index % 7 === 0 ? `new:${index}` : `group:${index}`, name: `Local ${index}`, revision: 3 + index % 3 + index % 3 - 1 })), 83);
  const positions = Object.create(null);
  const expected = campaigns.slice();
  for (let position = 0; position < campaigns.length; position++) positions[campaigns[position].id] = position;
  for (const local of saved) {
    const position = positions[local.id];
    if (position === undefined) { positions[local.id] = expected.length; expected.push(local); }
    else if (campaigns[position].revision <= local.revision) expected[position] = local;
  }
  const functions = both(descriptor, io, root => {
    const scope = namedFunction(root, 'OrganizationManagerBody');
    return pure(['props', 'saved'], `${beforeDeclaration(scope, ['currentRevisions', 'organizations'], 'organization')}\nreturn organizations;`);
  });
  const props = { index: { campaigns } };
  return { before: () => functions.before(props, saved), after: () => functions.after(props, saved), expected };
}

function settlementCase(descriptor, size, io) {
  const now = Date.parse('2026-10-15T12:00:00.000Z');
  const designs = shuffled(Array.from({ length: size }, (_, index) => ({
    id: `event:${index}`, archived: index % 17 === 0,
    lifecycle: { settlement: index % 5 === 0 ? 'active' : 'auto', endsAt: index % 13 === 0 ? undefined : index % 11 === 0 ? 'invalid' : new Date(now + (index % 7 === 0 ? -1 : 1) * (index + 1) * 1000).toISOString() },
  })), 89);
  let minimum = Infinity;
  for (let index = 0; index < size; index++)
    if (index % 17 !== 0 && index % 5 !== 0 && index % 13 !== 0 && index % 11 !== 0 && index % 7 !== 0) minimum = Math.min(minimum, (index + 1) * 1000 + 20);
  const expected = Number.isFinite(minimum) ? { scheduled: true, delay: Math.min(2147483647, Math.max(1, minimum)), cleaned: true } : { scheduled: false, delay: null, cleaned: false };
  const functions = both(descriptor, io, root => {
    const scope = namedFunction(root, 'useWorkspace');
    const effect = required(all(scope, node => methodCall(node, 'setTimeout') && node.expression.expression.getText() === 'window'), 'settlement timeout');
    const callback = parent(effect, ts.isArrowFunction);
    if (!callback || !ts.isBlock(callback.body)) throw Error('Expected settlement effect callback.');
    return pure(['index', 'window', 'refresh', 'Date'], callback.body.statements.map(statement => statement.getText()).join('\n'));
  });
  class FixedDate extends Date { static now() { return now; } }
  function run(calculation) {
    const result = { scheduled: false, delay: null, cleaned: false };
    const window = { setTimeout: (_callback, delay) => { result.scheduled = true; result.delay = delay; return 1; }, clearTimeout: () => { result.cleaned = true; } };
    const cleanup = calculation({ designs }, window, () => {}, FixedDate);
    cleanup?.();
    return result;
  }
  return { before: () => run(functions.before), after: () => run(functions.after), expected };
}

export async function buildComponentCase(id, size, io) {
  if (!Number.isInteger(size) || size < 1) throw Error('Benchmark size must be a positive integer.');
  const descriptor = componentCases.find(item => item.id === id);
  if (!descriptor) throw Error(`Unknown component calculation ${id}.`);
  switch (id) {
    case 'chat-run-placement': return chatCase(descriptor, size, io);
    case 'calendar-day-grouping': return calendarCase(descriptor, size, io);
    case 'event-team-labels': return teamsCase(descriptor, size, io);
    case 'connection-destinations': return accountsCase(descriptor, size, io);
    case 'organization-revision-merge': return organizationsCase(descriptor, size, io);
    case 'settlement-timer': return settlementCase(descriptor, size, io);
    default: throw Error(`Missing builder for ${id}.`);
  }
}
