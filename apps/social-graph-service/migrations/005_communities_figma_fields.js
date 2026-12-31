exports.up = async function up(knex) {
  await knex.raw(`
    ALTER TABLE communities
      ADD COLUMN IF NOT EXISTS icon_url TEXT NULL,
      ADD COLUMN IF NOT EXISTS icon_color VARCHAR(32) NULL,
      ADD COLUMN IF NOT EXISTS country_code CHAR(2) NULL,
      ADD COLUMN IF NOT EXISTS location VARCHAR(120) NULL;

    CREATE INDEX IF NOT EXISTS idx_communities_country_code ON communities (country_code);
    CREATE INDEX IF NOT EXISTS idx_communities_created_at ON communities (created_at DESC);
  `);
};

exports.down = async function down(knex) {
  await knex.raw(`
    DROP INDEX IF EXISTS idx_communities_created_at;
    DROP INDEX IF EXISTS idx_communities_country_code;

    ALTER TABLE communities
      DROP COLUMN IF EXISTS location,
      DROP COLUMN IF EXISTS country_code,
      DROP COLUMN IF EXISTS icon_color,
      DROP COLUMN IF EXISTS icon_url;
  `);
};
