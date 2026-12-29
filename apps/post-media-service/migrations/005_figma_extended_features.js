exports.up = async function up(knex) {
  await knex.raw(`
    ALTER TABLE posts
      ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION NULL,
      ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION NULL,
      ADD COLUMN IF NOT EXISTS city VARCHAR(120) NULL,
      ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS is_draft BOOLEAN NOT NULL DEFAULT FALSE;

    CREATE INDEX IF NOT EXISTS idx_posts_city ON posts (city) WHERE city IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_posts_geo ON posts (lat, lng) WHERE lat IS NOT NULL AND lng IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_posts_drafts ON posts (author_id, is_draft) WHERE is_draft = TRUE;
    CREATE INDEX IF NOT EXISTS idx_posts_scheduled ON posts (author_id, scheduled_for) WHERE scheduled_for IS NOT NULL;

    CREATE TABLE IF NOT EXISTS story_highlights (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      title VARCHAR(80) NOT NULL,
      cover_url TEXT NULL,
      story_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_story_highlights_user ON story_highlights (user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      organizer_id UUID NOT NULL,
      title VARCHAR(200) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category VARCHAR(60) NOT NULL DEFAULT 'general',
      venue VARCHAR(200) NOT NULL DEFAULT '',
      city VARCHAR(120) NOT NULL DEFAULT '',
      lat DOUBLE PRECISION NULL,
      lng DOUBLE PRECISION NULL,
      cover_url TEXT NULL,
      starts_at TIMESTAMPTZ NOT NULL,
      ends_at TIMESTAMPTZ NULL,
      capacity INTEGER NULL,
      price_minor INTEGER NOT NULL DEFAULT 0,
      currency VARCHAR(8) NOT NULL DEFAULT 'INR',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_events_starts_at ON events (starts_at ASC);
    CREATE INDEX IF NOT EXISTS idx_events_city ON events (city);

    CREATE TABLE IF NOT EXISTS event_bookings (
      event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id UUID NOT NULL,
      tickets_count INTEGER NOT NULL DEFAULT 1,
      status VARCHAR(24) NOT NULL DEFAULT 'confirmed',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (event_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hashtag_follows (
      user_id UUID NOT NULL,
      tag VARCHAR(80) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, tag)
    );

    CREATE TABLE IF NOT EXISTS audio_tracks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title VARCHAR(160) NOT NULL,
      artist VARCHAR(160) NOT NULL,
      genre VARCHAR(60) NOT NULL DEFAULT 'pop',
      duration_seconds INTEGER NOT NULL DEFAULT 30,
      audio_url TEXT NOT NULL,
      cover_url TEXT NULL,
      usage_count INTEGER NOT NULL DEFAULT 0,
      is_trending BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS debates (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      author_id UUID NOT NULL,
      topic VARCHAR(240) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category VARCHAR(60) NOT NULL DEFAULT 'general',
      options JSONB NOT NULL DEFAULT '["Agree","Disagree"]'::jsonb,
      closes_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS debate_votes (
      debate_id UUID NOT NULL REFERENCES debates(id) ON DELETE CASCADE,
      user_id UUID NOT NULL,
      option_index INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (debate_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS debate_comments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      debate_id UUID NOT NULL REFERENCES debates(id) ON DELETE CASCADE,
      author_id UUID NOT NULL,
      side VARCHAR(60) NULL,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_debate_comments_debate ON debate_comments (debate_id, created_at DESC);
  `);

  // Seed default trending audio tracks if empty
  const existing = await knex('audio_tracks').count('* as cnt').first();
  if (Number(existing?.cnt || 0) === 0) {
    await knex('audio_tracks').insert([
      { title: 'Midnight Pulse', artist: 'INFLIQ Beats', genre: 'electronic', duration_seconds: 30, audio_url: 'https://d3i9ihlcl2p2ds.cloudfront.net/audio/midnight-pulse.mp3', usage_count: 1420, is_trending: true },
      { title: 'Golden Hour Chill', artist: 'Aanya Sounds', genre: 'lofi', duration_seconds: 45, audio_url: 'https://d3i9ihlcl2p2ds.cloudfront.net/audio/golden-hour.mp3', usage_count: 1180, is_trending: true },
      { title: 'Mumbai Monsoon', artist: 'Kabir Collective', genre: 'indie', duration_seconds: 38, audio_url: 'https://d3i9ihlcl2p2ds.cloudfront.net/audio/mumbai-monsoon.mp3', usage_count: 960, is_trending: true },
      { title: 'Neon Skyline', artist: 'Synthwave Lab', genre: 'synthwave', duration_seconds: 28, audio_url: 'https://d3i9ihlcl2p2ds.cloudfront.net/audio/neon-skyline.mp3', usage_count: 840, is_trending: true },
      { title: 'Acoustic Sunrise', artist: 'Maya Strings', genre: 'acoustic', duration_seconds: 52, audio_url: 'https://d3i9ihlcl2p2ds.cloudfront.net/audio/acoustic-sunrise.mp3', usage_count: 615, is_trending: true },
      { title: 'Urban Hustle', artist: 'Rhythm Craft', genre: 'hiphop', duration_seconds: 34, audio_url: 'https://d3i9ihlcl2p2ds.cloudfront.net/audio/urban-hustle.mp3', usage_count: 540, is_trending: false },
    ]);
  }
};

exports.down = async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS debate_comments;
    DROP TABLE IF EXISTS debate_votes;
    DROP TABLE IF EXISTS debates;
    DROP TABLE IF EXISTS audio_tracks;
    DROP TABLE IF EXISTS hashtag_follows;
    DROP TABLE IF EXISTS event_bookings;
    DROP TABLE IF EXISTS events;
    DROP TABLE IF EXISTS story_highlights;
  `);
};
