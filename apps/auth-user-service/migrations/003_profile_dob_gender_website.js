exports.up = async function up(knex) {
  await knex.raw(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS dob DATE NULL,
      ADD COLUMN IF NOT EXISTS gender VARCHAR(32) NULL,
      ADD COLUMN IF NOT EXISTS website VARCHAR(255) NULL;
  `);
};

exports.down = async function down(knex) {
  await knex.raw(`
    ALTER TABLE users
      DROP COLUMN IF EXISTS dob,
      DROP COLUMN IF EXISTS gender,
      DROP COLUMN IF EXISTS website;
  `);
};
