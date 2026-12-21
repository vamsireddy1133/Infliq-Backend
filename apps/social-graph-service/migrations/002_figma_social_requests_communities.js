exports.up = async function up(knex) {
  await knex.raw('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');

  // 1. Follow / Friend Requests (Web 3:51733 & 3:51473)
  await knex.schema.createTable('follow_requests', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('requester_id').notNullable();
    t.uuid('recipient_id').notNullable();
    t.string('status', 20).notNullable().defaultTo('pending'); // pending | accepted | rejected
    t.timestamps(true, true);
    t.unique(['requester_id', 'recipient_id']);
    t.index(['recipient_id', 'status']);
  });

  // 2. Friends & Social Privacy Preferences (Mobile 4:24858 & Web 150:4248)
  await knex.schema.createTable('social_privacy_settings', (t) => {
    t.uuid('user_id').primary();
    t.boolean('private_account').notNullable().defaultTo(false);
    t.boolean('show_activity_status').notNullable().defaultTo(true);
    t.boolean('connect_contacts').notNullable().defaultTo(false);
    t.string('who_can_message', 20).notNullable().defaultTo('everyone'); // everyone | followers | none
    t.string('who_can_comment', 20).notNullable().defaultTo('everyone');
    t.string('who_can_tag', 20).notNullable().defaultTo('everyone');
    t.timestamps(true, true);
  });

  // 3. Communities / Groups (Web 3:51473 Communities/Home & 3:53782 View All)
  await knex.schema.createTable('communities', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('creator_id').notNullable();
    t.string('name', 120).notNullable();
    t.string('slug', 140).notNullable().unique();
    t.text('description').notNullable().defaultTo('');
    t.string('category', 60).notNullable().defaultTo('General');
    t.text('cover_url').nullable();
    t.boolean('is_nsfw').notNullable().defaultTo(false); // 18+ badge
    t.boolean('is_private').notNullable().defaultTo(false);
    t.integer('members_count').notNullable().defaultTo(1);
    t.timestamps(true, true);
    t.index(['category']);
  });

  await knex.schema.createTable('community_members', (t) => {
    t.uuid('community_id').notNullable().references('id').inTable('communities').onDelete('CASCADE');
    t.uuid('user_id').notNullable();
    t.string('role', 20).notNullable().defaultTo('member'); // owner | moderator | member
    t.timestamp('joined_at').notNullable().defaultTo(knex.fn.now());
    t.primary(['community_id', 'user_id']);
    t.index(['user_id']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('community_members');
  await knex.schema.dropTableIfExists('communities');
  await knex.schema.dropTableIfExists('social_privacy_settings');
  await knex.schema.dropTableIfExists('follow_requests');
};
