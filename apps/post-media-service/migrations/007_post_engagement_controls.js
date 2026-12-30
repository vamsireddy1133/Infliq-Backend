exports.up = async function up(knex) {
  await knex.raw(`
    ALTER TABLE posts
      ADD COLUMN IF NOT EXISTS hide_like_count BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS hide_share_count BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS comments_disabled BOOLEAN NOT NULL DEFAULT FALSE;
  `);
};

exports.down = async function down(knex) {
  await knex.raw(`
    ALTER TABLE posts
      DROP COLUMN IF EXISTS comments_disabled,
      DROP COLUMN IF EXISTS hide_share_count,
      DROP COLUMN IF EXISTS hide_like_count;
  `);
};
