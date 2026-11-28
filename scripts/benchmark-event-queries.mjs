// Compares the pre-0023 event queries with their indexed replacements on an
// in-memory PGlite database. Synthetic rows only; no network or paid services.
// Usage: node scripts/benchmark-event-queries.mjs [rows...]
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFile, readdir } from 'node:fs/promises';

const sizes = process.argv.slice(2).map(Number).filter(Boolean);
if (!sizes.length) sizes.push(1000, 10000, 100000);

const discoveryFrom = ` FROM event_registrations r JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id JOIN studio_users u ON u.id=r.owner_id LEFT JOIN organizer_profiles p ON p.organization_id=g.id AND p.owner_id=g.owner_id WHERE r.state<>'draft' AND r.snapshot IS NOT NULL AND r.ticketing->>'listing'='public' AND u.enabled=1 AND g.archived=0 AND COALESCE((c.payload->>'archived')::boolean,false)=false`;
const oldStarts =
  "COALESCE((r.ticketing->>'startsAt')::timestamptz,(r.snapshot->>'startsAt')::timestamptz)";
const oldEnds =
  "COALESCE((r.ticketing->>'endsAt')::timestamptz,(r.snapshot->>'endsAt')::timestamptz)";
const newSort = 'irsal_discovery_sort(r.ticketing,r.snapshot)';
const newDiscovery = (filters = '') =>
  ` FROM (SELECT r.*,${newSort} AS sort_at FROM event_registrations r WHERE r.state<>'draft' AND r.snapshot IS NOT NULL AND r.ticketing->>'listing'='public' AND irsal_discovery_end(r.ticketing,r.snapshot)>now()${filters} ORDER BY sort_at,r.slug OFFSET 0) r` +
  discoveryFrom.slice(' FROM event_registrations r'.length);
const orderColumns = `o.id,count(g.id) AS guests,sum(g.party_size) AS quantity`;
const orderJoins = `LEFT JOIN event_guests g ON g.order_id=o.id LEFT JOIN event_payments p ON p.order_id=o.id`;

async function database(rows, before = '') {
  const pg = new PGlite({ extensions: { pg_trgm } });
  const folder = new URL('../db/postgres/', import.meta.url);
  for (const name of (await readdir(folder)).filter((n) => n.endsWith('.sql') && (!before || n < before)).sort())
    await pg.exec(await readFile(new URL(name, folder), 'utf8'));
  // Bulk fixture load: validation triggers are bypassed only in this scratch database.
  await pg.exec(`
    SET session_replication_role=replica;
    INSERT INTO studio_users(id,email,workos_id) VALUES('owner','owner@example.test','w');
    INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES('org','owner','Org',now());
    INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at)
      SELECT 'e'||n,'owner','Event '||n,'org','{}'::jsonb,1,now() FROM generate_series(0,${rows - 1}) n;
    INSERT INTO event_registrations(event_id,owner_id,slug,state,snapshot,ticketing)
      SELECT 'e'||n,'owner',md5(n::text),'open',
        jsonb_build_object('title','Event '||n,'description',CASE WHEN n=${rows - 7} THEN 'zebra night' ELSE 'long table supper' END,'venue','Hall '||(n%50)),
        jsonb_build_object('listing','public',
          'startsAt',to_char(timestamptz '2020-01-01' + n*interval '1 hour','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          -- 90% of listed events have ended, as they accumulate over time.
          'endsAt',to_char(CASE WHEN n<${Math.floor(rows * 0.9)} THEN timestamptz '2021-01-01' ELSE timestamptz '2099-01-01' END,'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
      FROM generate_series(0,${rows - 1}) n;
    INSERT INTO event_orders(id,event_id,owner_id,name,email,request_id,request_hash,manage_hash,created_at)
      SELECT 'o'||n,'e0','owner','Buyer '||n,'buyer'||n||'@example.test','r'||n,'h','m'||n,timestamptz '2030-01-01'+n*interval '1 second'
      FROM generate_series(0,${rows - 1}) n;
    INSERT INTO event_guests(id,event_id,owner_id,name,email,party_size,status,source,order_id,admissions,created_at)
      SELECT 'g'||n,'e0','owner','Guest '||n,'guest'||n||'@example.test',2,'going','rsvp','o'||n,
        jsonb_build_array(jsonb_build_object('id','a'||n||'-1','name','Attendee '||n,'email','attendee'||n||'@example.test'),
                          jsonb_build_object('id','a'||n||'-2','name','Friend '||n,'email','')),
        timestamptz '2030-01-01'+n*interval '1 second'
      FROM generate_series(0,${rows - 1}) n;
    SET session_replication_role=origin;
    ANALYZE;`);
  return pg;
}

async function time(pg, sql, params) {
  // Warm once, then report the median of five executions.
  await pg.query(sql, params);
  const runs = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const result = await pg.query(sql, params);
    runs.push([performance.now() - start, result.rows.length]);
  }
  runs.sort((a, b) => a[0] - b[0]);
  return runs[2];
}

function cases(rows) {
  const deep = Math.floor(rows / 2);
  const target = rows - 3;
  const discoveryOffset = Math.max(0, Math.floor(rows * 0.05));
  return [
    {
      name: 'Check-in by group admission code',
      old: [
        "SELECT * FROM event_guests WHERE event_id='e0' AND owner_id='owner' AND (checkin_code=$1 OR admissions @> $2::jsonb)",
        ['none', JSON.stringify([{ id: `a${target}-2` }])],
      ],
      new: [
        "(SELECT * FROM event_guests WHERE event_id='e0' AND owner_id='owner' AND checkin_code=$1) UNION ALL (SELECT * FROM event_guests WHERE event_id='e0' AND owner_id='owner' AND admissions @> $2::jsonb) LIMIT 1",
        ['none', JSON.stringify([{ id: `a${target}-2` }])],
      ],
    },
    {
      name: 'Guest search (attendee name)',
      old: [
        "SELECT id FROM event_guests WHERE event_id='e0' AND owner_id='owner' AND (name ILIKE $1 ESCAPE '!' OR email ILIKE $1 ESCAPE '!' OR EXISTS(SELECT 1 FROM jsonb_array_elements(admissions) a WHERE a->>'name' ILIKE $1 ESCAPE '!' OR a->>'email' ILIKE $1 ESCAPE '!')) ORDER BY created_at,id LIMIT 201",
        [`%friend ${target}%`],
      ],
      new: [
        "SELECT id FROM event_guests WHERE event_id='e0' AND owner_id='owner' AND irsal_guest_search(name,email,admissions) LIKE lower($1) ESCAPE '!' ORDER BY created_at,id LIMIT 201",
        [`%friend ${target}%`],
      ],
    },
    {
      name: 'Order search (attendee email)',
      old: [
        `SELECT ${orderColumns} FROM event_orders o ${orderJoins} WHERE o.owner_id='owner' AND (o.name ILIKE $1 ESCAPE '!' OR o.email ILIKE $1 ESCAPE '!' OR o.id ILIKE $1 ESCAPE '!' OR EXISTS(SELECT 1 FROM event_guests g2, jsonb_array_elements(g2.admissions) a WHERE g2.order_id=o.id AND (a->>'name' ILIKE $1 ESCAPE '!' OR a->>'email' ILIKE $1 ESCAPE '!'))) GROUP BY o.id,p.id ORDER BY o.created_at DESC,o.id DESC LIMIT 51`,
        [`%attendee${target}@%`],
      ],
      new: [
        `WITH selected AS (SELECT o.id FROM event_orders o LEFT JOIN event_payments p ON p.order_id=o.id WHERE o.owner_id='owner' AND o.id IN (SELECT id FROM event_orders WHERE owner_id='owner' AND (lower(name)||chr(1)||lower(email)||chr(1)||lower(id)) LIKE lower($1) ESCAPE '!' UNION SELECT order_id FROM event_guests WHERE owner_id='owner' AND order_id IS NOT NULL AND irsal_admission_search(admissions) LIKE lower($1) ESCAPE '!') ORDER BY o.created_at DESC,o.id DESC LIMIT 51) SELECT ${orderColumns} FROM selected s JOIN event_orders o ON o.id=s.id ${orderJoins} GROUP BY o.id,p.id ORDER BY o.created_at DESC,o.id DESC`,
        [`%attendee${target}@%`],
      ],
    },
    {
      name: `Orders list, middle page (row ${deep})`,
      old: [
        `SELECT ${orderColumns} FROM event_orders o ${orderJoins} WHERE o.owner_id='owner' AND o.event_id='e0' GROUP BY o.id,p.id ORDER BY o.created_at DESC,o.id DESC LIMIT 51 OFFSET $1`,
        [deep],
      ],
      new: [
        `WITH selected AS (SELECT o.id FROM event_orders o LEFT JOIN event_payments p ON p.order_id=o.id WHERE o.owner_id='owner' AND o.event_id='e0' AND (o.created_at,o.id)<($1::timestamptz,$2) ORDER BY o.created_at DESC,o.id DESC LIMIT 51) SELECT ${orderColumns} FROM selected s JOIN event_orders o ON o.id=s.id ${orderJoins} GROUP BY o.id,p.id ORDER BY o.created_at DESC,o.id DESC`,
        null,
      ],
      orderCursorFor: deep,
    },
    {
      name: 'Discovery, first page',
      old: [
        `SELECT r.slug${discoveryFrom} AND (${oldEnds} IS NULL OR ${oldEnds}>now()) ORDER BY ${oldStarts} ASC NULLS LAST,r.slug ASC LIMIT 25`,
        [],
      ],
      new: [
        `SELECT r.slug${newDiscovery()} ORDER BY r.sort_at,r.slug LIMIT 25`,
        [],
      ],
    },
    {
      name: 'Discovery, later page',
      old: [
        `SELECT r.slug${discoveryFrom} AND (${oldEnds} IS NULL OR ${oldEnds}>now()) ORDER BY ${oldStarts} ASC NULLS LAST,r.slug ASC LIMIT 25 OFFSET $1`,
        [discoveryOffset],
      ],
      new: [
        `SELECT r.slug${newDiscovery(` AND (${newSort},r.slug)>($1::timestamptz,$2)`)} ORDER BY r.sort_at,r.slug LIMIT 25`,
        null, // Filled from the actual row at the offset.
      ],
      cursorFor: discoveryOffset,
    },
    {
      name: 'Discovery text search',
      old: [
        `SELECT r.slug${discoveryFrom} AND (${oldEnds} IS NULL OR ${oldEnds}>now()) AND (r.snapshot->>'title' ILIKE $1 OR r.snapshot->>'description' ILIKE $1 OR (r.ticketing->'tags')::text ILIKE $1) ORDER BY ${oldStarts} ASC NULLS LAST,r.slug ASC LIMIT 25`,
        ['%zebra%'],
      ],
      new: [
        `SELECT r.slug${newDiscovery(' AND irsal_discovery_search(r.snapshot,r.ticketing) LIKE lower($1)')} ORDER BY r.sort_at,r.slug LIMIT 25`,
        ['%zebra%'],
      ],
    },
  ];
}

const report = [];
for (const rows of sizes) {
  const started = performance.now();
  // Old queries run on the schema before 0023, without its indexes.
  const before = await database(rows, '0023');
  const pg = await database(rows);
  console.error(`${rows} rows loaded in ${Math.round(performance.now() - started)} ms`);
  for (const item of cases(rows)) {
    if (item.cursorFor !== undefined) {
      const at = (
        await pg.query(
          `SELECT ${newSort}::text AS sort,r.slug${discoveryFrom} AND irsal_discovery_end(r.ticketing,r.snapshot)>now() ORDER BY ${newSort},r.slug LIMIT 1 OFFSET $1`,
          [Math.max(0, item.cursorFor - 1)],
        )
      ).rows[0];
      item.new[1] = item.cursorFor ? [at.sort, at.slug] : ['-infinity', ''];
    }
    if (item.orderCursorFor !== undefined) {
      const at = (
        await pg.query(
          "SELECT created_at::text AS at,id FROM event_orders WHERE owner_id='owner' AND event_id='e0' ORDER BY created_at DESC,id DESC LIMIT 1 OFFSET $1",
          [item.orderCursorFor - 1],
        )
      ).rows[0];
      item.new[1] = [at.at, at.id];
    }
    if (process.env.EXPLAIN && item.name.includes(process.env.EXPLAIN))
      for (const [label, db, [sql, params]] of [['old', before, item.old], ['new', pg, item.new]])
        console.error(label, item.name, '\n' + (await db.query('EXPLAIN ANALYZE ' + sql, params)).rows.map((r) => r['QUERY PLAN']).join('\n'));
    const [oldMs, oldRows] = await time(before, ...item.old);
    const [newMs, newRows] = await time(pg, ...item.new);
    if (oldRows !== newRows)
      throw Error(`${item.name}: ${oldRows} old rows vs ${newRows} new rows`);
    report.push({ rows, query: item.name, oldMs: +oldMs.toFixed(2), newMs: +newMs.toFixed(2), speedup: +(oldMs / newMs).toFixed(1) });
  }
  await pg.close();
  await before.close();
}
console.table(report);
