exports.up = async function up(knex) {
  // Drop UNIQUE constraints on email & phone so 1 email/phone can link up to 5 accounts (Instagram standard)
  await knex.raw('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_unique');
  await knex.raw('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_phone_unique');
  await knex.raw('DROP INDEX IF EXISTS users_email_unique');
  await knex.raw('DROP INDEX IF EXISTS users_phone_unique');

  // Ensure case-insensitive uniqueness on username and fast non-unique lookup indexes on email & phone
  await knex.raw('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower_unique ON users (LOWER(username))');
  await knex.raw('CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email)) WHERE email IS NOT NULL');
  await knex.raw('CREATE INDEX IF NOT EXISTS idx_users_phone ON users (phone) WHERE phone IS NOT NULL');
};

exports.down = async function down(knex) {
  await knex.raw('DROP INDEX IF EXISTS idx_users_phone');
  await knex.raw('DROP INDEX IF EXISTS idx_users_email_lower');
  await knex.raw('DROP INDEX IF EXISTS idx_users_username_lower_unique');
};
