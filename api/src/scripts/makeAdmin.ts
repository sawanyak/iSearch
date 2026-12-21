// Usage (from api/):
//   npm run make-admin -- someone@example.com            give that account admin rights
//   npm run make-admin -- someone@example.com --revoke   take them away
// There is deliberately no web page or API for this: only someone with access to the server can create an admin.
import { pool, query } from '../db.js';

const [email, flag] = process.argv.slice(2);
if (!email || !email.includes('@')) {
  console.error('Usage: npm run make-admin -- <email> [--revoke]');
  process.exitCode = 1;
} else {
  const grant = flag !== '--revoke';
  const r = await query('update users set is_admin = $2 where email = $1 returning email', [email.trim().toLowerCase(), grant]);
  if (!r.rowCount) { console.error('No account with that email. Register it first.'); process.exitCode = 1; }
  else console.log(`${r.rows[0].email} is ${grant ? 'now an admin' : 'no longer an admin'}`);
}
await pool.end();
