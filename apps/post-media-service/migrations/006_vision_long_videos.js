exports.up = async function up(knex) {
  await knex.raw(`
    ALTER TABLE media_assets
      ADD COLUMN IF NOT EXISTS upload_id VARCHAR(255) NULL;

    ALTER TABLE posts
      ADD COLUMN IF NOT EXISTS thumbnail_media_id UUID NULL,
      ADD COLUMN IF NOT EXISTS chapters JSONB NOT NULL DEFAULT '[]'::jsonb;

    CREATE TABLE IF NOT EXISTS vision_watch_progress (
      user_id UUID NOT NULL,
      post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      position_seconds INTEGER NOT NULL DEFAULT 0,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      completed BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, post_id)
    );
    CREATE INDEX IF NOT EXISTS idx_vision_watch_progress_user ON vision_watch_progress (user_id, updated_at DESC);
  `);
};

exports.down = async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS vision_watch_progress;
    ALTER TABLE posts DROP COLUMN IF EXISTS chapters, DROP COLUMN IF EXISTS thumbnail_media_id;
    ALTER TABLE media_assets DROP COLUMN IF EXISTS upload_id;
  `);
};
