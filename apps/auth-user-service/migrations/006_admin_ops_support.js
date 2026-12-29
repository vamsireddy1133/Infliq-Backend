exports.up = async function up(knex) {
  await knex.raw(`
    ALTER TABLE support_tickets
      ADD COLUMN IF NOT EXISTS admin_reply TEXT NULL,
      ADD COLUMN IF NOT EXISTS replied_at TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS resolved_by VARCHAR(120) NULL;

    ALTER TABLE data_export_requests
      ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ NULL;

    ALTER TABLE account_deletion_requests
      ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS processed_by VARCHAR(120) NULL;

    CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets (status, created_at DESC);
  `);
};

exports.down = async function down(knex) {
  await knex.raw(`
    DROP INDEX IF EXISTS idx_support_tickets_status;
    ALTER TABLE account_deletion_requests DROP COLUMN IF EXISTS processed_by, DROP COLUMN IF EXISTS processed_at;
    ALTER TABLE data_export_requests DROP COLUMN IF EXISTS processed_at;
    ALTER TABLE support_tickets DROP COLUMN IF EXISTS resolved_by, DROP COLUMN IF EXISTS replied_at, DROP COLUMN IF EXISTS admin_reply;
  `);
};
