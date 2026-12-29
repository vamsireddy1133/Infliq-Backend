exports.up = async function up(knex) {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS post_reposts (
      post_id UUID NOT NULL,
      user_id UUID NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (post_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_post_reposts_user ON post_reposts (user_id, created_at DESC);
  `);
};

exports.down = async function down(knex) {
  await knex.raw(`DROP TABLE IF EXISTS post_reposts;`);
};
