// npm run db:migrate — creates / updates every table in lib/schema.mjs and inserts missing defaults.
// Safe to run any time: nothing is dropped or overwritten.
import 'dotenv/config';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { migrate } from '../lib/schema.mjs';

dotenv.config({ path: '.env.local', override: false });

const conn = await mysql.createConnection({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  timezone: 'Z',
});
const run = async (sql, params) => (await conn.query(sql, params))[0];
try {
  const changes = await migrate(run);
  console.log(changes.length ? changes.map((c) => '  + ' + c).join('\n') : '  Database is up to date.');
} finally {
  await conn.end();
}
