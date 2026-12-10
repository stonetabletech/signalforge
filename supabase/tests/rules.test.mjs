// Checks the database rules in supabase/migrations: who can read and change what.
// Run with: npm run test:db
import { createDatabase, migrations } from './database.mjs';

const db = await createDatabase();
let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log('FAIL:', what); } };
const throws = async (fn, what, match) => { try { await fn(); fail++; console.log('FAIL (no error):', what); } catch (e) { if (match && !String(e.message).match(match)) { fail++; console.log('FAIL (wrong error):', what, e.message); } else pass++; } };

await db.exec(migrations); // safe to run again
pass++;

const users = { alice: '11111111-1111-1111-1111-111111111111', bob: '22222222-2222-2222-2222-222222222222', carol: '33333333-3333-3333-3333-333333333333' };
for (const [n, id] of Object.entries(users)) await db.query('insert into auth.users values ($1, $2)', [id, `${n}@example.com`]);
async function as(user, sql, params = []) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [user ? JSON.stringify({ sub: users[user], email: `${user}@example.com`, user_metadata: { full_name: user.toUpperCase() } }) : '']);
  await db.exec(user ? 'set role authenticated' : 'set role anon');
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
}
const save = (u, id, data, base) => as(u, 'select public.save_project($1, $2, $3) as r', [id, JSON.stringify(data), base]).then((r) => r[0].r);

// create + versions
let r = await save('alice', 'prj_a', { id: 'prj_a', name: 'Church A' }, 0);
ok(r.ok && r.version === 1, 'alice creates project');
ok((await as('alice', 'select id, name from projects')).length === 1, 'alice sees her project');
ok((await as('bob', 'select id from projects')).length === 0, 'bob cannot see it');
r = await save('bob', 'prj_a', { id: 'prj_a', name: 'hijack' }, 1);
ok(!r.ok && r.reason === 'forbidden', 'bob cannot save over it');
r = await save('alice', 'prj_a', { id: 'prj_a', name: 'Church A v2' }, 1);
ok(r.ok && r.version === 2, 'alice saves v2');
r = await save('alice', 'prj_a', { id: 'prj_a', name: 'stale' }, 1);
ok(!r.ok && r.reason === 'conflict' && r.version === 2 && r.data.name === 'Church A v2', 'stale save is refused with the current copy');

// no direct access
await throws(() => as(null, 'select * from projects'), 'anon cannot read projects', /permission denied/);
await throws(() => as(null, 'select public.save_project($1,$2,$3)', ['prj_x', '{}', 0]), 'anon cannot call save_project', /permission denied/);
await throws(() => as('alice', "insert into projects (id, owner_id, data) values ('prj_y', $1, '{}')", [users.alice]), 'no direct insert', /permission denied/);
await throws(() => as('alice', "update projects set name = 'x'"), 'no direct update', /permission denied/);
await throws(() => as('bob', "insert into project_members values ('prj_a', $1, 'owner')", [users.bob]), 'cannot add yourself as member', /permission denied/);
await throws(() => as('alice', 'select * from library_seq'), 'no sequence access', /permission denied/);

// invites
await throws(() => as('bob', 'select public.create_invite($1)', ['prj_a']), 'bob cannot invite', /owner/);
const token = (await as('alice', 'select public.create_invite($1) as t', ['prj_a']))[0].t;
ok(/^[0-9a-f]{64}$/.test(token), 'invite token is 64 hex chars');
ok((await as('bob', 'select * from project_invites')).length === 0, 'bob cannot list invites');
r = (await as('bob', 'select public.accept_invite($1) as r', [token]))[0].r;
ok(r.project_id === 'prj_a' && r.name === 'Church A v2', 'bob joins with the link');
ok((await as('bob', 'select id from projects')).length === 1, 'bob now sees the project');
const members = await as('bob', 'select user_id, role, email, display_name from project_members order by role desc');
ok(members.length === 2 && members[0].role === 'owner' && members[1].display_name === 'BOB', 'bob sees both members');
r = await save('bob', 'prj_a', { id: 'prj_a', name: 'Church A by Bob' }, 2);
ok(r.ok && r.version === 3, 'bob saves as editor');
await throws(() => as('carol', 'select public.accept_invite($1)', ['f'.repeat(64)]), 'wrong token refused', /expired or was cancelled/);
await throws(() => as('bob', 'select public.remove_member($1, $2)', ['prj_a', users.alice]), 'bob cannot remove people', /owner/);
await as('alice', 'select public.remove_member($1, $2)', ['prj_a', users.alice]);
ok((await as('alice', 'select id from projects')).length === 1, 'owner cannot remove themself');

// storage
await as('bob', "insert into storage.objects (bucket_id, name) values ('uploads', 'p/prj_a/photo1.jpg')");
pass++;
await throws(() => as('carol', "insert into storage.objects (bucket_id, name) values ('uploads', 'p/prj_a/evil.jpg')"), 'carol cannot add to the project', /row-level security/);
ok((await as('carol', "select name from storage.objects")).length === 0, 'carol cannot see project photos');
ok((await as('alice', "select name from storage.objects")).length === 1, 'alice sees project photos');
await as('alice', "insert into storage.objects (bucket_id, name) values ('uploads', $1)", [`u/${users.alice}/lib1.png`]);
pass++;
await throws(() => as('bob', "insert into storage.objects (bucket_id, name) values ('uploads', $1)", [`u/${users.alice}/x.png`]), 'bob cannot write in alice library folder', /row-level security/);
ok((await as('bob', "select name from storage.objects")).length === 1, 'bob sees only the project photo');
await throws(() => as('alice', "insert into storage.objects (bucket_id, name) values ('uploads', 'x.jpg')"), 'no files outside p/ and u/', /row-level security/);
const bucket = (await db.query("select * from storage.buckets where id = 'uploads'")).rows[0];
ok(bucket && bucket.public === false, 'bucket is private');

// leaving and deleting
ok((await as('bob', 'select public.delete_project($1) as r', ['prj_a']))[0].r === 'left', 'bob leaves');
ok((await as('bob', 'select id from projects')).length === 0, 'bob no longer sees it');
ok((await as('bob', "select name from storage.objects where name like 'p/%'")).length === 0, 'bob no longer sees its photos');
r = (await as('bob', 'select public.accept_invite($1) as r', [token]))[0].r;
ok(r.project_id === 'prj_a', 'bob rejoins with the same link');
ok((await as('alice', 'select public.delete_project($1) as r', ['prj_a']))[0].r === 'deleted', 'owner deletes');
let row = (await as('bob', 'select deleted_at, version from projects'))[0];
ok(row && row.deleted_at && Number(row.version) === 4, 'members see it marked deleted');
r = await save('bob', 'prj_a', { id: 'prj_a', name: 'zombie' }, 4);
ok(!r.ok && r.reason === 'deleted', 'members cannot bring it back');
await throws(() => as('carol', 'select public.accept_invite($1)', [token]), 'invites die with the project', /expired/);
r = await save('alice', 'prj_a', { id: 'prj_a', name: 'Restored' }, 4);
ok(r.ok && r.version === 5, 'owner restores it');
ok((await as('bob', 'select deleted_at from projects'))[0].deleted_at === null, 'restored for members too');

// expired invite
const t2 = (await as('alice', 'select public.create_invite($1) as t', ['prj_a']))[0].t;
await db.query("update project_invites set expires_at = now() - interval '1 minute' where token = $1", [t2]);
await throws(() => as('carol', 'select public.accept_invite($1)', [t2]), 'expired invite refused', /expired/);
await as('alice', 'select public.revoke_invites($1)', ['prj_a']);
ok(Number((await db.query('select count(*) from project_invites')).rows[0].count) === 0, 'revoke clears invites');

// library
const push = (u, rows) => as(u, 'select public.push_library($1) as n', [JSON.stringify(rows)]);
await push('alice', [{ id: 'm1', data: { id: 'm1', model: 'ZED' }, updated_at: '2026-12-10T10:00:00Z' }, { id: 'm2', data: { id: 'm2' }, updated_at: '2026-12-10T10:00:00Z' }]);
await push('alice', [{ id: 'm1', data: { id: 'm1', model: 'OLD' }, updated_at: '2026-12-10T09:00:00Z' }]);
await push('alice', [{ id: 'm2', data: null, deleted: true, updated_at: '2026-12-10T11:00:00Z' }]);
const lib = await as('alice', 'select id, data, deleted, server_seq from library order by id');
ok(lib.length === 2 && lib[0].data.model === 'ZED' && lib[1].deleted === true, 'library keeps the newest change');
ok((await as('bob', 'select id from library')).length === 0, 'bob cannot see alice library');
await push('bob', [{ id: 'm1', data: { id: 'm1', model: 'Bob' }, updated_at: '2026-12-11T00:00:00Z' }]);
ok((await as('alice', "select data from library where id = 'm1'"))[0].data.model === 'ZED', 'same model id for two people stays separate');

// limits
const big = { id: 'prj_big', name: 'x'.repeat(11 * 1024 * 1024) };
await throws(() => save('carol', 'prj_big', big, 0), 'project over 10 MB refused', /too big/);
await throws(() => save('carol', '../etc', { id: '../etc' }, 0), 'bad project id refused', /check constraint/);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
