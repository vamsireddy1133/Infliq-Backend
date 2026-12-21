exports.up = async function up(knex) {
  // 1. Expand users table for Mobile (phone-first) & Web (email/username) + Personal Info + Security
  await knex.schema.alterTable('users', (t) => {
    t.string('email', 255).nullable().alter();
    t.string('location', 120).notNullable().defaultTo('');
    t.string('account_type', 20).notNullable().defaultTo('personal'); // personal | creator | business
    t.boolean('email_verified').notNullable().defaultTo(false);
    t.boolean('phone_verified').notNullable().defaultTo(false);
    t.boolean('two_factor_enabled').notNullable().defaultTo(false);
    t.boolean('login_alerts_enabled').notNullable().defaultTo(true);
    t.timestamp('deactivated_at').nullable();
  });

  // 2. Add device/session metadata on refresh_tokens for "Where you're logged in" screen
  await knex.schema.alterTable('refresh_tokens', (t) => {
    t.string('device_name', 120).notNullable().defaultTo('Unknown device');
    t.string('device_type', 24).notNullable().defaultTo('web'); // web | ios | android
    t.string('ip_address', 64).notNullable().defaultTo('');
    t.text('user_agent').notNullable().defaultTo('');
    t.timestamp('last_active_at').notNullable().defaultTo(knex.fn.now());
  });

  // 3. Notification, Language, and Accessibility preferences (Mobile & Web settings screens)
  await knex.schema.createTable('user_preferences', (t) => {
    t.uuid('user_id').primary().references('id').inTable('users').onDelete('CASCADE');
    // Notification Preferences
    t.boolean('pause_all_notifications').notNullable().defaultTo(false);
    t.boolean('push_likes_comments').notNullable().defaultTo(true);
    t.boolean('push_messages_calls').notNullable().defaultTo(true);
    t.boolean('push_followers_requests').notNullable().defaultTo(true);
    t.boolean('push_live_video').notNullable().defaultTo(true);
    t.boolean('push_recommendations').notNullable().defaultTo(true);
    t.boolean('email_notifications').notNullable().defaultTo(true);
    // Language
    t.string('app_language', 16).notNullable().defaultTo('en-US');
    // Accessibility
    t.boolean('increase_contrast').notNullable().defaultTo(false);
    t.boolean('reduce_motion').notNullable().defaultTo(false);
    t.boolean('autoplay_videos').notNullable().defaultTo(true);
    t.boolean('show_captions').notNullable().defaultTo(false);
    t.boolean('image_descriptions').notNullable().defaultTo(false);
    t.timestamps(true, true);
  });

  // 4. Verified badge applications (Verified screen)
  await knex.schema.createTable('verification_requests', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.string('full_name', 120).notNullable();
    t.string('category', 60).notNullable(); // creator | public_figure | brand | media
    t.string('document_type', 40).notNullable(); // passport | national_id | drivers_license | business_doc
    t.text('document_url').notNullable();
    t.text('notes').notNullable().defaultTo('');
    t.string('status', 20).notNullable().defaultTo('pending'); // pending | approved | rejected
    t.text('review_note').nullable();
    t.timestamps(true, true);
    t.index(['user_id', 'created_at']);
    t.index(['status']);
  });

  // 5. Data export & account deletion requests (Tools -> Account management)
  await knex.schema.createTable('data_export_requests', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.string('format', 16).notNullable().defaultTo('json'); // json | html
    t.string('status', 20).notNullable().defaultTo('queued'); // queued | processing | ready | failed
    t.text('download_url').nullable();
    t.timestamp('expires_at').nullable();
    t.timestamps(true, true);
    t.index(['user_id', 'created_at']);
  });

  await knex.schema.createTable('account_deletion_requests', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.text('reason').notNullable().defaultTo('');
    t.string('status', 20).notNullable().defaultTo('scheduled'); // scheduled | cancelled | completed
    t.timestamp('scheduled_for').notNullable();
    t.timestamps(true, true);
    t.index(['user_id', 'status']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('account_deletion_requests');
  await knex.schema.dropTableIfExists('data_export_requests');
  await knex.schema.dropTableIfExists('verification_requests');
  await knex.schema.dropTableIfExists('user_preferences');

  await knex.schema.alterTable('refresh_tokens', (t) => {
    t.dropColumns('device_name', 'device_type', 'ip_address', 'user_agent', 'last_active_at');
  });

  await knex.schema.alterTable('users', (t) => {
    t.dropColumns(
      'location',
      'account_type',
      'email_verified',
      'phone_verified',
      'two_factor_enabled',
      'login_alerts_enabled',
      'deactivated_at'
    );
  });
};
