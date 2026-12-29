exports.up = async function up(knex) {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS close_friends (
      user_id UUID NOT NULL,
      friend_id UUID NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, friend_id)
    );

    CREATE TABLE IF NOT EXISTS restricted_users (
      user_id UUID NOT NULL,
      restricted_id UUID NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, restricted_id)
    );

    CREATE TABLE IF NOT EXISTS community_bookmarks (
      user_id UUID NOT NULL,
      community_id UUID NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, community_id)
    );

    CREATE TABLE IF NOT EXISTS community_join_requests (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      community_id UUID NOT NULL,
      user_id UUID NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (community_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_community_join_requests_comm ON community_join_requests (community_id, status);
  `);
};

exports.down = async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS community_join_requests;
    DROP TABLE IF EXISTS community_bookmarks;
    DROP TABLE IF EXISTS restricted_users;
    DROP TABLE IF EXISTS close_friends;
  `);
};
