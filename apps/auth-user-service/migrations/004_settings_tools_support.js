exports.up = async function up(knex) {
  await knex.raw(`
    ALTER TABLE user_preferences
      ADD COLUMN IF NOT EXISTS text_size VARCHAR(16) NOT NULL DEFAULT 'medium',
      ADD COLUMN IF NOT EXISTS data_saver BOOLEAN NOT NULL DEFAULT FALSE;

    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS show_verified_badge BOOLEAN NOT NULL DEFAULT TRUE;

    CREATE TABLE IF NOT EXISTS support_tickets (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      category VARCHAR(60) NOT NULL DEFAULT 'general',
      subject VARCHAR(200) NOT NULL,
      description TEXT NOT NULL,
      attachment_url TEXT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'open',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets (user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS user_time_spent (
      user_id UUID NOT NULL,
      day DATE NOT NULL,
      seconds INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, day)
    );

    CREATE TABLE IF NOT EXISTS security_emails (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      event_type VARCHAR(60) NOT NULL,
      subject VARCHAR(200) NOT NULL,
      recipient VARCHAR(255) NOT NULL,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_security_emails_user ON security_emails (user_id, sent_at DESC);

    CREATE TABLE IF NOT EXISTS two_factor_recovery_codes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      code_hash VARCHAR(128) NOT NULL,
      used BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_2fa_recovery_user ON two_factor_recovery_codes (user_id);
  `);
};

exports.down = async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS two_factor_recovery_codes;
    DROP TABLE IF EXISTS security_emails;
    DROP TABLE IF EXISTS user_time_spent;
    DROP TABLE IF EXISTS support_tickets;
  `);
};
